//! Turn transaction and narrative tests, split out of turn.rs.
    use super::*;
    use kernel_auth::{CredentialManager, CustomProviderConfig};
    use kernel_llm::LlmRegistry;
    use kernel_skills::SkillRegistry;
    use kernel_vault::VaultStore;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;
    use tokio::sync::RwLock;

    #[test]
    fn cold_retry_supplies_original_image_question_once_and_resumes_the_complete_prefix() {
        let user = build_user_turn_message("问题", Some(vec![TurnImageInput {
            media_type: "image/png".into(), base64_data: "YWJj".into(),
        }]));
        let retry = TurnRetryRequest {
            has_partial: true, partial_text: Some("已写内容".into()), ..Default::default()
        };
        let mut messages = Vec::new();
        assert_eq!(append_turn_input(&mut messages, user.clone(), None, Some(&retry)), "已写内容");
        assert_eq!(messages.len(), 3);
        assert_eq!(messages[0].role, MessageRole::User);
        assert_eq!(messages[0].content.len(), 2);
        assert_eq!(messages[1].plain_text(), "已写内容");
        assert_eq!(messages[2].role, MessageRole::User);
        assert!(!messages[2].plain_text().contains("中断"));
        let pending = PendingRetryState { partial_text: "已写".into(), ..Default::default() };
        let mut again = Vec::new();
        assert_eq!(append_turn_input(&mut again, user, Some(&pending), Some(&retry)), "已写内容");
        assert_eq!(again.len(), 2);
        assert_eq!(again[0].plain_text(), "内容");
        assert_eq!(again[1].role, MessageRole::User);
        assert!(!again[1].plain_text().contains("中断"));
    }

    #[test]
    fn retry_draft_is_scoped_bounded_and_kept_out_of_durable_history() {
        use serde_json::json;
        let mut rows: Vec<SessionMessage> = serde_json::from_value(json!([
            {"id":"u","role":"user","text":"显示问题","createdAt":Utc::now()},
            {"id":"a","role":"assistant","text":"前文","createdAt":Utc::now(),
             "turnRecovery":{"assistantId":"a","userMessageId":"u","attemptId":"active","preparedPrompt":"问题和资料"},
             "timeline":[{"kind":"text","text":"前文"},
                         {"kind":"reasoning","text":format!("开头{}草稿末尾", "鲸".repeat(9000))},
                         {"kind":"failure","text":"应用退出"},{"kind":"text","text":"  "},
                         {"kind":"failure","text":"网络错误"}]},
            {"id":"t","role":"tool","text":"工具记录","createdAt":Utc::now()},
            {"id":"sys-u-1","role":"user","text":"【系统事件】同步","createdAt":Utc::now()},
            {"id":"sys-a-1","role":"assistant","text":"完成","createdAt":Utc::now()}
        ])).unwrap();
        let retry = TurnRetryRequest {
            interrupted_thinking: true, user_message_id: Some("u".into()), attempt_id: Some("active".into()),
            has_partial: true, partial_text: Some("前文".into()), ..Default::default()
        };
        assert!(retry.recovery_row(&rows, "a", "显示问题").is_none());
        assert!(retry.recovery_row(&rows, "other", "问题和资料").is_none());
        let stale = TurnRetryRequest { attempt_id: Some("other".into()), ..retry.clone() };
        assert!(stale.recovery_row(&rows, "a", "问题和资料").is_none());
        let previous = retry.recovery_row(&rows, "a", "问题和资料").unwrap();
        let cfg = RuntimeConfig::default();
        let user = Message::user_with_image("问题和资料", "image/png", "YWJj");
        let pending = PendingRetryState { partial_text: "前文".into(), ..Default::default() };
        let mut history = vec![user.clone(), Message {
            role: MessageRole::Assistant,
            content: vec![
                ContentBlock::Text { text: "前文".into() },
                ContentBlock::ToolCall {
                    id: "read".into(), name: "stage_read_slides".into(), arguments: "{}".into(),
                },
            ],
            tool_call_id: None, is_error: None, source_kind: None,
        }, Message::tool_result("read", "已读取", false)];
        let prefix = append_turn_input(&mut history, user, Some(&pending), Some(&retry));
        let mut continuation = RetryContinuation::new(&retry, Some(previous), &prefix, true, &mut history, &cfg);
        assert_eq!(history.len(), 4);
        let messages = continuation.request_messages(&history);
        assert!(messages.last().unwrap().plain_text().contains("已有正文末尾"));
        let req = GenerateRequest {
            provider: "test".into(), model: "test".into(), messages, tools: vec![],
            max_tokens: 1024, reasoning_effort: ReasoningEffort::High, session_id: None,
        };
        for wire in [
            kernel_llm::openai::serialize_openai_request(&req),
            kernel_llm::anthropic::serialize_anthropic_request(&req, true),
            kernel_llm::anthropic::serialize_anthropic_request(&req, false),
        ] {
            let payload = wire["messages"].to_string();
            assert_eq!(payload.matches("问题和资料").count(), 1);
            assert_eq!(payload.matches("\"前文\"").count(), 1);
            assert_eq!(payload.matches("已读取").count(), 1);
            assert_eq!(payload.matches("YWJj").count(), 1);
            assert_eq!(payload.matches("鲸").count(), 8192 - 4);
            assert_eq!(payload.matches("草稿末尾").count(), 1);
            for excluded in ["开头", "网络错误", "应用退出", "上次回复", "系统事件", "reasoning_content"] {
                assert!(!payload.contains(excluded));
            }
        }
        assert!(!serde_json::to_string(&history).unwrap().contains("草稿末尾"));
        strip_retry_continuation_reminders(&mut history);
        assert_eq!(continuation.request_messages(&history), history);
        continuation.timeline.push(MessageTimelineEntry::Text { text: "后续".into() });
        assert!(RetryContinuation::working_draft(&continuation.timeline, &cfg).is_none());
        rows.push(rows[0].clone());
        assert!(retry.recovery_row(&rows, "a", "问题和资料").is_none());
    }

    #[tokio::test]
    async fn only_the_first_nonblank_prose_after_thinking_releases_the_retry_reminder() {
        let mut messages = vec![Message::system("教学")];
        append_turn_input(&mut messages, Message::user("问题"), None, None);
        assert_eq!(messages.len(), 2);
        let retry: TurnRetryRequest = serde_json::from_value(serde_json::json!({
            "interruptedThinking": true, "partialText": "不应发送", "hasPartial": false,
        })).unwrap();
        append_turn_input(&mut messages, Message::user("问题"), Some(&PendingRetryState::default()), Some(&retry));
        assert_eq!(messages.len(), 2);
        let (sender, mut receiver) = mpsc::channel(4);
        let cancel = CancellationToken::new();
        let cfg = RuntimeConfig::default();
        let mut continuation = RetryContinuation::new(&retry, None, "", false, &mut messages, &cfg);
        let mut blocks = BlockAssembler::default();
        for chunk in [
            StreamChunk::ReasoningDelta { index: 0, delta: "完整".into() },
            StreamChunk::ReasoningDelta { index: 0, delta: "思考".into() },
            StreamChunk::SignatureDelta { index: 0, signature: "signed".into() },
            StreamChunk::TextDelta { index: 1, delta: " ".into() },
        ] {
            blocks.push(&chunk);
            assert!(!continuation.record_and_pause(&chunk));
            assert!(continuation.missing_output());
            assert!(!continuation.inject(&mut messages, &sender, &cancel).await);
        }
        assert!(receiver.try_recv().is_err());
        let prose = StreamChunk::TextDelta { index: 1, delta: "开头".into() };
        assert!(!RetryContinuation::default().record_and_pause(&prose));
        assert!(continuation.record_and_pause(&prose));
        assert!(!continuation.missing_output());
        blocks.push(&prose);
        messages.push(blocks.into_message());
        assert!(continuation.inject(&mut messages, &sender, &cancel).await);
        assert!(!continuation.record_and_pause(&prose));
        assert!(!continuation.inject(&mut messages, &sender, &cancel).await);
        assert_eq!(messages.len(), 4);
        assert_eq!(messages[3].role, MessageRole::System);
        assert!(messages[3].plain_text().contains("思考时中断"));
        assert!(matches!(receiver.try_recv(), Ok(RuntimeEvent::RetryReminder { text }) if text == messages[3].plain_text()));
        assert!(receiver.try_recv().is_err());
        let mut stopped = RetryContinuation::new(&retry, None, "", false, &mut messages, &cfg);
        assert!(stopped.record_and_pause(&prose));
        cancel.cancel();
        assert!(!stopped.inject(&mut messages, &sender, &cancel).await);
        assert!(receiver.try_recv().is_err());
        let req = GenerateRequest {
            provider: "test".into(), model: "test".into(), messages, tools: vec![],
            max_tokens: 1024, reasoning_effort: ReasoningEffort::High, session_id: None,
        };
        let openai = kernel_llm::openai::serialize_openai_request(&req);
        assert_eq!(openai["messages"][2]["reasoning_content"], "完整思考");
        assert_eq!(openai["messages"][2]["content"], " 开头");
        assert_eq!(openai["messages"][3]["role"], "system");
        assert!(!openai.to_string().contains("不应发送"));
        let deepseek = kernel_llm::anthropic::serialize_anthropic_request(&req, true);
        assert_eq!(deepseek["messages"][2]["role"], "system");
        let anthropic = kernel_llm::anthropic::serialize_anthropic_request(&req, false);
        assert_eq!(anthropic["messages"][0]["content"][0]["text"], "问题");
        assert_eq!(anthropic["messages"][1]["content"][0]["signature"], "signed");
        assert_eq!(anthropic["messages"][2]["content"][0]["text"],
            format!("<system-reminder>\n{}\n</system-reminder>", req.messages[3].plain_text()));
    }

    #[tokio::test]
    async fn retry_wire_and_saved_timeline_agree_after_text_or_a_complete_tool_batch() {
        for concierge in [false, true] {
            for tools_first in [false, true] {
                tokio::time::timeout(std::time::Duration::from_secs(15),
                    run_retry_stream(concierge, tools_first)).await.unwrap();
            }
        }
    }

    async fn run_retry_stream(concierge: bool, tools_first: bool) {
        use serde_json::json;
        use tokio::io::{AsyncBufReadExt, BufReader};
        let dir = std::env::temp_dir().join(format!("jj_retry_wire_{}", Uuid::new_v4()));
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let server = tokio::spawn(async move {
            let mut requests = Vec::new();
            for round in 0..2 {
                let (mut socket, _) = listener.accept().await.unwrap();
                let mut reader = BufReader::new(&mut socket);
                let mut size = 0;
                loop {
                    let mut line = String::new();
                    assert_ne!(reader.read_line(&mut line).await.unwrap(), 0);
                    if line == "\r\n" { break; }
                    if let Some(value) = line.to_ascii_lowercase().strip_prefix("content-length:") {
                        size = value.trim().parse().unwrap();
                    }
                }
                let mut body = vec![0; size];
                reader.read_exact(&mut body).await.unwrap();
                let request: serde_json::Value = serde_json::from_slice(&body).unwrap();
                requests.push(request["messages"].as_array().unwrap().clone());
                let chunks = if round == 1 {
                    vec![json!({"content":"后续"})]
                } else if tools_first {
                    vec![
                        json!({"reasoning_content":"思考完成"}),
                        json!({"tool_calls":[
                            {"index":0,"id":"first","function":{"name":"mock_read","arguments":"{"}},
                            {"index":1,"id":"second","function":{"name":"mock_read","arguments":"{}"}}
                        ]}),
                        json!({"tool_calls":[{"index":0,"function":{"arguments":"}"}}]}),
                    ]
                } else {
                    vec![json!({"reasoning_content":"思考"}), json!({"reasoning_content":"完成"}),
                         json!({"content":"开头"}), json!({"content":"旧流尾部"})]
                };
                let mut response = String::from("HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\n");
                for delta in chunks {
                    let data = json!({"choices":[{"index":0,"delta":delta}]});
                    response.push_str(&format!("data: {data}\n\n"));
                }
                response.push_str("data: [DONE]\n\n");
                socket.write_all(response.as_bytes()).await.unwrap();
            }
            requests
        });
        let vault = Arc::new(VaultStore::new(dir.join("vault")).unwrap());
        let mut doc = vault.create_notebook("重试验证").unwrap();
        let messages = json!([
            {"id":"user","role":"user","text":"问题","createdAt":Utc::now()},
            {"id":"reply","role":"assistant","text":"","createdAt":Utc::now(),
             "turnRecovery":{"assistantId":"reply","userMessageId":"user","attemptId":"new","preparedPrompt":"问题"},
             "timeline":[{"kind":"reasoning","text":"旧方案"},{"kind":"failure","text":"旧错误"},
                         {"kind":"reasoning","text":"f1-formula y=440 h=200"},
                         {"kind":"failure","text":"本地错误"}]}
        ]);
        doc.active_session_id = Some("lesson".into());
        doc.sessions = vec![serde_json::from_value(json!({
            "id":"lesson", "title":"课", "messages":messages, "updatedAt":Utc::now()
        })).unwrap()];
        doc.concierge_sessions = vec![serde_json::from_value(json!({
            "id":"concierge-academic","title":"教务处","messages":messages,"updatedAt":Utc::now()
        })).unwrap()];
        vault.save_notebook(&doc).unwrap();
        let doc = vault.load_notebook(&doc.id).unwrap();
        let auth = Arc::new(CredentialManager::new(dir.clone()));
        auth.upsert_custom_provider(CustomProviderConfig {
            id:"custom-retry-wire".into(), name:"Retry mock".into(),
            protocol:"open-ai-completions".into(), base_url:format!("http://{address}/v1"),
            models:vec!["mock".into()], api_key_configured:false,
        }, None).await.unwrap();
        let runtime = Arc::new(AcademyRuntime::new(
            dir.clone(), auth.clone(), Arc::new(LlmRegistry::new(auth)), vault,
            Arc::new(RwLock::new(SkillRegistry::new(None, vec![], None))), doc.clone(),
        ));
        {
            let mut config = runtime.config.write().await;
            config.provider = "custom-retry-wire".into();
            config.model = "mock".into();
        }
        let run = async |attempt: &str| {
            let retry = Some(TurnRetryRequest {
                interrupted_thinking: true, user_message_id: Some("user".into()),
                attempt_id: Some(attempt.into()), ..Default::default()
            });
            let (sender, receiver) = mpsc::channel(64);
            if concierge {
                runtime.run_concierge_turn("问题".into(), Some(doc.id.clone()), None, false,
                    Some("reply".into()), None, retry, sender).await;
            } else {
                runtime.run_turn("问题".into(), false, false, None, Some(doc.id.clone()),
                    doc.active_session_id.clone(), Some("reply".into()), None, retry, sender).await;
            }
            receiver
        };
        let mut stale = run("expired").await;
        assert!(matches!(stale.try_recv(), Ok(RuntimeEvent::Error { message }) if message.contains("恢复记录")));
        assert!(matches!(stale.try_recv(), Ok(RuntimeEvent::TurnFinished { .. })));
        let mut receiver = run("new").await;
        let mut events = Vec::new();
        let mut reminder = String::new();
        while let Ok(event) = receiver.try_recv() {
            match event {
                RuntimeEvent::ReasoningDelta { delta } | RuntimeEvent::TextDelta { delta } => events.push(delta),
                RuntimeEvent::ToolFinished { outcome } => events.push(outcome.tool_call_id),
                RuntimeEvent::RetryReminder { text } => {
                    reminder = text;
                    events.push("提醒".into());
                }
                RuntimeEvent::Error { message } => panic!("{message}"),
                _ => {}
            }
        }
        if tools_first {
            assert_eq!(events, ["思考完成", "first", "second", "提醒", "后续"]);
        } else {
            assert_eq!(events, ["思考", "完成", "开头", "提醒", "后续"]);
        }
        let requests = server.await.unwrap();
        assert!(reminder.contains("思考时中断"));
        assert!(!json!(requests[0]).to_string().contains(&reminder));
        assert!(!json!(requests).to_string().contains("本地错误"));
        assert!(!json!(requests).to_string().contains("旧方案"));
        assert!(!json!(requests).to_string().contains("旧错误"));
        let draft = requests[0].last().unwrap();
        assert_eq!(draft["role"], "user");
        assert!(draft["content"].as_str().unwrap().contains("f1-formula y=440 h=200"));
        assert!(!draft["content"].as_str().unwrap().contains("中断"));
        assert_eq!(json!(requests[0]).to_string().matches("f1-formula").count(), 1);
        assert_eq!(requests[0], requests[1][..requests[0].len()]);
        let appended = &requests[1][requests[0].len()..];
        assert_eq!(appended[0]["reasoning_content"], "思考完成");
        if tools_first {
            assert_eq!(appended.len(), 4);
            assert_eq!(appended[0]["tool_calls"][0]["function"]["arguments"], "{}");
            assert_eq!(appended[1]["tool_call_id"], "first");
            assert_eq!(appended[2]["tool_call_id"], "second");
        } else {
            assert_eq!(appended.len(), 2);
            assert_eq!(appended[0]["content"], "开头");
        }
        assert_eq!(appended.last().unwrap(), &json!({"role":"system","content":reminder}));
        let saved = runtime.vault.load_notebook(&doc.id).unwrap();
        let row = if concierge { &saved.concierge_sessions[0].messages[1] } else { &saved.sessions[0].messages[1] };
        assert_eq!(row.reasoning.as_deref(), Some("旧方案\n\nf1-formula y=440 h=200\n\n思考完成"));
        assert_eq!(row.text, if tools_first { "后续" } else { "开头后续" });
        assert!(matches!(&row.timeline[row.timeline.len()-2], MessageTimelineEntry::System { text } if text == &reminder));
        assert!(row.turn_recovery.is_none());
        if !concierge {
            let key = session_turn_key(&doc.id, Some("lesson"));
            let state = runtime.load_or_hydrate_session_state(
                &key, &saved, Some("lesson"), TeachingMode::GeneralChat,
            ).await;
            assert!(!serde_json::to_string(&state.history).unwrap().contains("f1-formula"));
        }
        let _ = std::fs::remove_dir_all(dir);
    }

    /// A persistently retryable HTTP failure must consume the provider's
    /// three-attempt budget exactly once. Reintroducing a runtime-level retry
    /// wrapper around the provider would turn this into nine requests.
    #[tokio::test]
    async fn provider_retry_budget_is_not_multiplied_by_runtime() {
        let tmp = std::env::temp_dir().join(format!("jj_rt_stream_retry_{}", Uuid::new_v4()));
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let attempts = Arc::new(AtomicUsize::new(0));
        let server_attempts = Arc::clone(&attempts);
        let server = tokio::spawn(async move {
            loop {
                let Ok((mut socket, _)) = listener.accept().await else {
                    return;
                };
                let mut received = Vec::with_capacity(2048);
                let mut chunk = [0u8; 2048];
                while !received.windows(4).any(|window| window == b"\r\n\r\n") {
                    let Ok(read) = socket.read(&mut chunk).await else {
                        break;
                    };
                    if read == 0 {
                        break;
                    }
                    received.extend_from_slice(&chunk[..read]);
                }
                server_attempts.fetch_add(1, Ordering::SeqCst);
                let _ = socket
                    .write_all(
                        b"HTTP/1.1 500 Internal Server Error\r\nContent-Type: text/plain\r\nContent-Length: 4\r\nConnection: close\r\n\r\nfail",
                    )
                    .await;
                let _ = socket.shutdown().await;
            }
        });

        let auth = Arc::new(CredentialManager::new(tmp.clone()));
        auth.upsert_custom_provider(
            CustomProviderConfig {
                id: "custom-local-retry-test".into(),
                name: "Local Retry Test".into(),
                protocol: "open-ai-completions".into(),
                base_url: format!("http://{address}/v1"),
                models: vec!["mock-model".into()],
                api_key_configured: false,
            },
            None,
        )
        .await
        .unwrap();
        let runtime = AcademyRuntime::new(
            tmp.clone(),
            Arc::clone(&auth),
            Arc::new(LlmRegistry::new(auth)),
            Arc::new(VaultStore::new(tmp.join("vault")).unwrap()),
            Arc::new(RwLock::new(SkillRegistry::new(None, vec![], None))),
            VaultStore::empty_placeholder_document(),
        );
        let request = GenerateRequest {
            provider: "custom-local-retry-test".into(),
            model: "mock-model".into(),
            messages: vec![Message::user("ping")],
            tools: vec![],
            max_tokens: 32,
            reasoning_effort: ReasoningEffort::Off,
            session_id: None,
        };

        let error = runtime
            .request_provider_stream(request, CancellationToken::new())
            .await
            .err()
            .expect("the mock provider always returns HTTP 500");
        assert_eq!(error.code, LlmFailureCode::Server, "{error}");
        assert_eq!(
            attempts.load(Ordering::SeqCst),
            3,
            "one runtime stream request must use the provider's three-attempt budget, not multiply it"
        );

        server.abort();
        let _ = server.await;
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[test]
    fn automatic_generation_is_blocked_in_followup_but_manual_teaching_branch_next_is_allowed() {
        assert!(automatic_branch_turn_blocked(true, false, true, false));
        assert!(automatic_branch_turn_blocked(true, false, false, true));
        assert!(!automatic_branch_turn_blocked(true, false, false, false), "ordinary branch Q&A stays available");
        assert!(!automatic_branch_turn_blocked(true, true, true, true), "teaching branch manual Next continues one Step");
        assert!(!automatic_branch_turn_blocked(false, false, true, true), "mainline Next is allowed");
    }

    #[test]
    fn tool_loop_breaker_opens_on_error_streaks_but_resets_on_progress_or_different_calls() {
        let mut breaker = ToolLoopBreaker::default();
        for round in 1..=6 {
            let reason = breaker.observe(7, true, false, false);
            if round < 6 { assert!(reason.is_none()); }
            else { assert!(reason.unwrap().contains("全部报错")); }
        }
        let mut legitimate = ToolLoopBreaker::default();
        for round in 0..100u64 {
            // Different calls, successful progress: never a fixed 24-round stop.
            assert!(legitimate.observe(round, false, true, false).is_none());
        }
        let mut repeated = ToolLoopBreaker::default();
        assert!(repeated.observe(42, false, false, false).is_none());
        assert!(repeated.observe(43, false, false, false).is_none());
        // A different call breaks the identical streak, then six identical calls open it.
        for _ in 0..4 { assert!(repeated.observe(43, false, false, false).is_none()); }
        assert!(repeated.observe(43, false, false, false).unwrap().contains("重复发送"));
        let mut staged = ToolLoopBreaker::default();
        for round in 1..=8 {
            let result = staged.observe(round, false, false, true);
            if round < 8 { assert!(result.is_none()); }
            else { assert!(result.unwrap().contains("没有产生任何有效进展")); }
        }
    }

    #[tokio::test]
    async fn slide_authoring_publishes_one_complete_deck_before_finishing_the_turn() {
        use serde_json::json;
        use tokio::io::{AsyncBufReadExt, BufReader};
        let dir = std::env::temp_dir().join(format!("jj_slide_turn_{}", Uuid::new_v4()));
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let server = tokio::spawn(async move {
            for round in 0..2 {
                let (mut socket, _) = listener.accept().await.unwrap();
                let mut reader = BufReader::new(&mut socket);
                let mut size = 0;
                loop {
                    let mut line = String::new();
                    assert_ne!(reader.read_line(&mut line).await.unwrap(), 0);
                    if line == "\r\n" { break; }
                    if let Some(n) = line.to_ascii_lowercase().strip_prefix("content-length:") {
                        size = n.trim().parse().unwrap();
                    }
                }
                let mut body = vec![0; size];
                reader.read_exact(&mut body).await.unwrap();
                let req: serde_json::Value = serde_json::from_slice(&body).unwrap();
                let tools: Vec<_> = req["tools"].as_array().unwrap().iter()
                    .filter_map(|t| t["function"]["name"].as_str()).collect();
                assert!(tools.contains(&"slide_create_deck") && tools.contains(&"slide_prepare_steps"));
                assert!(!tools.contains(&"commit_step") && !tools.contains(&"handover_control"));
                assert!(!tools.contains(&"slide_set_frame_notes"));
                let deck = json!({"title":"合力","frames":[
                    {"id":"a","title":"分力","stepNarration":"先观察两个分力的方向和大小。","blocks":[{"id":"aa","markdown":"分力"}]},
                    {"id":"b","title":"合力","stepNarration":"把两个分力依次相加就得到合力。","blocks":[{"id":"bb","markdown":"合力"}]}
                ]});
                let delta = if round == 0 {
                    json!({"tool_calls":[{"index":0,"id":"call-deck","type":"function",
                        "function":{"name":"slide_create_deck","arguments":deck.to_string()}}]})
                } else {
                    json!({"content":"课件已备齐。"})
                };
                let data = json!({"choices":[{"index":0,"delta":delta}]});
                let stop = json!({"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]});
                socket.write_all(format!("HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\ndata: {data}\n\ndata: {stop}\n\ndata: [DONE]\n\n").as_bytes()).await.unwrap();
                socket.shutdown().await.unwrap();
            }
        });
        let vault = Arc::new(VaultStore::new(dir.join("vault")).unwrap());
        let mut doc = vault.create_notebook("整套课件").unwrap();
        doc.active_session_id = Some("lesson".into());
        doc.sessions.push(serde_json::from_value(json!({
            "id":"lesson","title":"合力","activeStage":"slide","teachingMode":"slide-step",
            "messages":[],"updatedAt":Utc::now()
        })).unwrap());
        vault.save_notebook(&doc).unwrap();
        let auth = Arc::new(CredentialManager::new(dir.clone()));
        auth.upsert_custom_provider(CustomProviderConfig {
            id:"custom-slide-mock".into(), name:"Slide Mock".into(),
            protocol:"open-ai-completions".into(), base_url:format!("http://{addr}/v1"),
            models:vec!["mock".into()], api_key_configured:false,
        }, Some("test-key".into())).await.unwrap();
        let runtime = Arc::new(AcademyRuntime::new(
            dir.clone(), auth.clone(), Arc::new(LlmRegistry::new(auth)), vault,
            Arc::new(RwLock::new(SkillRegistry::new(None, vec![], None))), doc.clone(),
        ));
        {
            let mut config = runtime.config.write().await;
            config.provider = "custom-slide-mock".into();
            config.model = "mock".into();
        }
        let (tx, mut rx) = mpsc::channel(32);
        let turn = runtime.run_turn("请生成合力课件".into(), true, true, None, Some(doc.id.clone()),
            doc.active_session_id.clone(), None, None, None, tx);
        let events = async {
            let (mut published, mut checked, mut finished) = (0, 0, false);
            while let Some(event) = rx.recv().await {
                match event {
                    RuntimeEvent::UiEffect { effect: StudyUiEffect::CanvasMutated { document, .. } } => {
                        assert_eq!((document.slide_deck.frames.len(),document.steps.len()), (2,2));
                        assert!(!document.steps[0].is_final && document.steps[1].is_final);
                        published += 1;
                    }
                    RuntimeEvent::VisualInspectRequired { request } => {
                        assert_eq!(published, 1);
                        checked += 1;
                        runtime.visual_inspect_gate.resolve(&request.request_id, kernel_tools::VisualInspectResult {
                            media_type:"image/png".into(), image_base64:String::new(), diagnostics:"OK".into(),
                        }).await.unwrap();
                    }
                    RuntimeEvent::ToolFinished { outcome } => assert!(!outcome.is_error, "{}", outcome.content),
                    RuntimeEvent::UiEffect { effect: StudyUiEffect::StepCommitted { .. } }
                        | RuntimeEvent::StepDraftDiscarded { .. } => panic!("unexpected individual Step"),
                    RuntimeEvent::Error { message } => panic!("{message}"),
                    RuntimeEvent::TurnFinished { step_committed, handover, lesson_completed } => {
                        assert!(step_committed && !handover && !lesson_completed);
                        assert_eq!((published,checked), (1,2));
                        finished = true;
                    }
                    _ => {}
                }
            }
            assert!(finished);
        };
        tokio::time::timeout(std::time::Duration::from_secs(15), async {
            tokio::join!(turn, events);
            server.await.unwrap();
        }).await.unwrap();
        let saved = runtime.vault.load_notebook(&doc.id).unwrap();
        assert_eq!(saved.steps.len(),2);
        for (frame, step) in saved.slide_deck.frames.iter().zip(&saved.steps) {
            assert_eq!(step.slide_frame_id.as_ref(),Some(&frame.id));
            assert!(frame.notes.is_none());
            assert_eq!(step.focus.bubble.as_deref(),Some(if frame.id == "a" {
                "先观察两个分力的方向和大小。"
            } else {
                "把两个分力依次相加就得到合力。"
            }));
        }
        let _ = std::fs::remove_dir_all(dir);
    }
