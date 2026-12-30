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
    fn model_meter_retains_the_last_measured_step_and_merges_partial_reports() {
        let cfg = RuntimeConfig::default();
        let mut stats = TelemetryStats {
            turn_count: 1, step_count: 0, usage_step: None, total_tokens: 0,
            tokens_per_sec: 0.0, cache_hit_pct: 0.0, context_usage_pct: 0.0,
            provider: cfg.provider.clone(), model: cfg.model.clone(), reasoning_effort: cfg.reasoning_effort,
            notebook_id: None, session_id: None,
        };
        let mut blocks = BlockAssembler::default();
        for usage in [
            TokenUsage { input_tokens: 20, cache_read_tokens: 80, ..Default::default() },
            TokenUsage { output_tokens: 24, ..Default::default() },
            TokenUsage::default(),
        ] {
            blocks.push(&StreamChunk::Usage { usage });
        }
        let used = stats.finish_model_step(&blocks.usage, 2.0, &cfg).unwrap();
        assert_eq!(used.total_tokens(), 124);
        assert_eq!((stats.step_count, stats.usage_step), (1, Some(1)));
        assert!(stats.finish_model_step(&TokenUsage::default(), 1.0, &cfg).is_none());
        assert_eq!((stats.step_count, stats.usage_step), (2, Some(1)));
        assert_eq!((stats.total_tokens, stats.tokens_per_sec, stats.cache_hit_pct), (124, 12.0, 80.0));
        assert!(stats.context_usage_pct > 0.0);
    }

    #[test]
    fn prefill_context_only_quotes_the_visible_last_prepared_reply() {
        let rows: Vec<SessionMessage> = serde_json::from_value(serde_json::json!([
            {"id":"prefill-3-x-user","role":"user","text":"继续下一步。","createdAt":Utc::now()},
            {"id":"prefill-3-x-assistant","role":"assistant","text":"逆序数示例","reasoning":"不要带入",
             "createdAt":Utc::now(), "timeline":[{"kind":"tool","toolCallId":"x","toolName":"commit_step","text":"工具输出"}]},
            {"id":"u","role":"user","text":"这里为什么是奇数？","createdAt":Utc::now()},
            {"id":"a","role":"assistant","text":"","createdAt":Utc::now(),
             "turnRecovery":{"assistantId":"a","userMessageId":"u"}}
        ])).unwrap();
        let message = prefill_context(&rows).unwrap();
        assert_eq!(message.role, MessageRole::Assistant);
        assert!(message.plain_text().contains("逆序数示例"));
        assert!(!message.plain_text().contains("工具输出"));
        assert!(!message.plain_text().contains("不要带入"));
        assert!(prefill_context(&rows[..3]).is_none());
        assert!(prefill_context(&rows[1..]).is_none());
        let mut interrupted = rows.clone();
        interrupted[1].is_error = Some(true);
        assert!(prefill_context(&interrupted).is_none());
    }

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
    fn retry_preserves_real_prose_images_and_tool_results_without_sending_old_thinking() {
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
            user_message_id: Some("u".into()), attempt_id: Some("active".into()),
            has_partial: true, partial_text: Some("前文".into()), ..Default::default()
        };
        assert!(retry.recovery_row(&rows, "a", "显示问题").is_none());
        assert!(retry.recovery_row(&rows, "other", "问题和资料").is_none());
        let stale = TurnRetryRequest { attempt_id: Some("other".into()), ..retry.clone() };
        assert!(stale.recovery_row(&rows, "a", "问题和资料").is_none());
        let previous = retry.recovery_row(&rows, "a", "问题和资料").unwrap();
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
        let progress = RetryTimeline::new(Some(previous), &prefix);
        assert!(progress.missing_output());
        assert_eq!(history.len(), 4);
        let messages = history.clone();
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
            for excluded in ["鲸", "草稿末尾", "开头", "网络错误", "应用退出", "上次回复", "系统事件", "reasoning_content"] {
                assert!(!payload.contains(excluded));
            }
        }
        assert!(!serde_json::to_string(&history).unwrap().contains("草稿末尾"));
        strip_retry_continuation_reminders(&mut history);
        assert_eq!(history.len(), 3);
        rows.push(rows[0].clone());
        assert!(retry.recovery_row(&rows, "a", "问题和资料").is_none());
    }

    #[test]
    fn retry_requires_new_prose_or_tool_calls_and_preserves_the_whole_response() {
        let mut messages = vec![Message::system("教学"), Message::user("问题")];
        // Legacy clients may still send the removed flag.
        let retry: TurnRetryRequest = serde_json::from_value(serde_json::json!({
            "interruptedThinking": true, "partialText": "不应发送", "hasPartial": false,
        })).unwrap();
        append_turn_input(&mut messages, Message::user("问题"), Some(&PendingRetryState::default()), Some(&retry));
        assert_eq!(messages.len(), 2);
        assert!(!RetryTimeline::default().missing_output());
        let mut timeline = RetryTimeline::new(None, "");
        let mut blocks = BlockAssembler::default();
        for chunk in [
            StreamChunk::ReasoningDelta { index: 0, delta: "完整".into() },
            StreamChunk::ReasoningDelta { index: 0, delta: "思考".into() },
            StreamChunk::SignatureDelta { index: 0, signature: "signed".into() },
            StreamChunk::TextDelta { index: 1, delta: " ".into() },
        ] {
            blocks.push(&chunk);
            timeline.record(&chunk);
            assert!(timeline.missing_output());
        }
        for delta in ["开头", "结尾"] {
            let chunk = StreamChunk::TextDelta { index: 1, delta: delta.into() };
            blocks.push(&chunk);
            timeline.record(&chunk);
            assert!(!timeline.missing_output());
        }
        messages.push(blocks.into_message());
        let req = GenerateRequest {
            provider: "test".into(), model: "test".into(), messages, tools: vec![],
            max_tokens: 1024, reasoning_effort: ReasoningEffort::High, session_id: None,
        };
        let openai = kernel_llm::openai::serialize_openai_request(&req);
        assert_eq!(openai["messages"][2]["reasoning_content"], "完整思考");
        assert_eq!(openai["messages"][2]["content"], " 开头结尾");
        assert_eq!(openai["messages"].as_array().unwrap().len(), 3);
        assert!(!openai.to_string().contains("不应发送"));
        let anthropic = kernel_llm::anthropic::serialize_anthropic_request(&req, false);
        assert_eq!(anthropic["messages"][0]["content"][0]["text"], "问题");
        assert_eq!(anthropic["messages"][1]["content"][0]["signature"], "signed");
        assert_eq!(anthropic["messages"].as_array().unwrap().len(), 2);
    }

    #[tokio::test]
    async fn retry_streams_to_completion_and_only_resumes_linked_thinking_on_the_first_request() {
        for concierge in [false, true] {
            for tools_first in [false, true] {
                for resume in [false, true] {
                    tokio::time::timeout(std::time::Duration::from_secs(15),
                        run_retry_stream(concierge, tools_first, resume, false)).await.unwrap();
                }
            }
        }
    }

    #[tokio::test]
    async fn length_stop_extends_the_current_attempt_once_and_keeps_tools_and_usage_in_order() {
        for concierge in [false, true] {
            for resume in [false, true] {
                tokio::time::timeout(std::time::Duration::from_secs(15),
                    run_retry_stream(concierge, true, resume, true)).await.unwrap();
            }
        }
    }

    async fn run_retry_stream(concierge: bool, tools_first: bool, resume: bool, extend: bool) {
        use serde_json::json;
        use tokio::io::{AsyncBufReadExt, BufReader};
        let dir = std::env::temp_dir().join(format!("jj_retry_wire_{}", Uuid::new_v4()));
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let server = tokio::spawn(async move {
            let mut requests = Vec::new();
            for index in 0..1 + usize::from(tools_first) + usize::from(extend) {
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
                assert_eq!(request["reasoning_effort"], "high");
                assert_eq!(request["max_tokens"], if extend && index == 1 { 48_000 } else { 32_768 });
                requests.push(request["messages"].as_array().unwrap().clone());
                if extend && index == 0 {
                    let data = json!({"choices":[{"index":0,"delta":{"reasoning_content":"推导一"},"finish_reason":"length"}],
                        "usage":{"prompt_tokens":500,"completion_tokens":250}});
                    socket.write_all(format!("HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\ndata: {data}\n\ndata: [DONE]\n\n").as_bytes()).await.unwrap();
                    continue;
                }
                let round = index - usize::from(extend);
                let chunks = if round == 1 {
                    vec![json!({"content":"后续"})]
                } else if tools_first {
                    vec![
                        json!({"reasoning_content":"思考完成"}),
                        json!({"tool_calls":[
                            {"index":0,"id":"first","function":{"name":"stage_read_exam","arguments":"{\"paperId\":"}},
                            {"index":1,"id":"second","function":{"name":"stage_read_exam","arguments":"{\"paperId\":\"B\"}"}}
                        ]}),
                        json!({"tool_calls":[{"index":0,"id":"first","function":{"name":"stage_read_exam","arguments":"\"A\"}"}}]}),
                    ]
                } else {
                    vec![json!({"reasoning_content":"思考"}), json!({"reasoning_content":"完成"}),
                         json!({"content":"开头"}), json!({"content":"原流尾部"})]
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
        let mut messages = json!([
            {"id":"user","role":"user","text":"问题","createdAt":Utc::now()},
            {"id":"reply","role":"assistant","text":"","createdAt":Utc::now(),
             "turnRecovery":{"assistantId":"reply","userMessageId":"user","attemptId":"new","preparedPrompt":"问题"},
             "timeline":[{"kind":"reasoning","text":"旧方案"},{"kind":"failure","text":"旧错误"},
                         {"kind":"reasoning","text":"f1-formula y=440 h=200"},
                         {"kind":"failure","text":"本地错误"}]}
        ]);
        if resume {
            messages[1]["turnRecovery"]["thinkingCheckpoint"] = json!({
                "provider":"custom-retry-wire", "model":"mock", "start":2
            });
        }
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
            config.reasoning_effort = ReasoningEffort::High;
            config.max_output_tokens = Some(48_000);
        }
        let run = async |attempt: &str| {
            let retry = Some(TurnRetryRequest {
                user_message_id: Some("user".into()),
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
        let mut starts = Vec::new();
        let mut thinking_starts = 0;
        let mut metered = false;
        while let Ok(event) = receiver.try_recv() {
            assert_ne!(json!(event)["type"], "retry-reminder");
            match event {
                RuntimeEvent::ThinkingStarted => thinking_starts += 1,
                RuntimeEvent::Telemetry { stats } if stats.total_tokens == 750 => metered = true,
                RuntimeEvent::ReasoningDelta { delta } | RuntimeEvent::TextDelta { delta } => events.push(delta),
                RuntimeEvent::ToolStarted { id, arguments, .. } => starts.push((id, arguments)),
                RuntimeEvent::ToolFinished { outcome } => events.push(outcome.tool_call_id),
                RuntimeEvent::Error { message } => panic!("{message}"),
                _ => {}
            }
        }
        assert_eq!(thinking_starts, 1);
        if extend {
            assert_eq!(events.remove(0), "推导一");
            if !concierge { assert!(metered); }
        }
        if tools_first {
            assert_eq!(starts, [
                ("first".into(), r#"{"paperId":"A"}"#.into()),
                ("second".into(), r#"{"paperId":"B"}"#.into()),
            ]);
            events[1..3].sort();
            assert_eq!(events, ["思考完成", "first", "second", "后续"]);
        } else {
            assert_eq!(events, ["思考", "完成", "开头", "原流尾部"]);
        }
        let mut requests = server.await.unwrap();
        if extend {
            let continued = requests.remove(1);
            let base = &requests[0][..requests[0].len() - usize::from(resume)];
            assert_eq!(continued.len(), base.len() + 1);
            assert_eq!(&continued[..base.len()], base);
            let note = continued.last().unwrap()["content"].as_str().unwrap();
            assert!(note.contains("推导一") && note.contains("不要重新规划"));
            assert_eq!(note.contains("f1-formula y=440 h=200推导一"), resume);
            assert!(!note.contains("旧错误"));
            assert!(!json!(requests).to_string().contains("推导一"));
        }
        assert_eq!(requests.len(), if tools_first { 2 } else { 1 });
        let wire = json!(requests).to_string();
        for excluded in ["本地错误", "旧方案", "旧错误", "上次回复", "工作草稿"] {
            assert!(!wire.contains(excluded), "unexpected retry content: {excluded}");
        }
        assert_eq!(wire.matches("f1-formula").count(), usize::from(resume));
        let base_len = requests[0].len() - usize::from(resume);
        assert_eq!(requests[0][base_len-1], json!({"role":"user", "content":"问题"}));
        if resume {
            let note = &requests[0][base_len];
            assert_eq!(note["role"], "user");
            assert!(note["content"].as_str().unwrap().contains("f1-formula y=440 h=200"));
            assert!(note["content"].as_str().unwrap().contains("从断点"));
            assert!(note.get("reasoning_content").is_none());
        }
        if tools_first {
            assert_eq!(requests[0][..base_len], requests[1][..base_len]);
            let appended = &requests[1][base_len..];
            assert_eq!(appended.len(), 3);
            assert_eq!(appended[0]["reasoning_content"], "思考完成");
            assert_eq!(appended[0]["tool_calls"][0]["function"]["arguments"], starts[0].1);
            assert_eq!(appended[1]["tool_call_id"], "first");
            assert_eq!(appended[2]["tool_call_id"], "second");
        }
        let saved = runtime.vault.load_notebook(&doc.id).unwrap();
        let row = if concierge { &saved.concierge_sessions[0].messages[1] } else { &saved.sessions[0].messages[1] };
        let extra = if extend { "推导一" } else { "" };
        assert_eq!(row.reasoning.as_ref().unwrap(), &format!("旧方案\n\nf1-formula y=440 h=200\n\n{extra}思考完成"));
        assert_eq!(row.text, if tools_first { "后续" } else { "开头原流尾部" });
        let saved_calls: Vec<_> = row.timeline.iter().filter_map(|entry| match entry {
            MessageTimelineEntry::Tool { tool_call_id, arguments: Some(args), pending: Some(false), .. }
                => Some((tool_call_id.clone(), args.clone())),
            _ => None,
        }).collect();
        assert_eq!(saved_calls, starts);
        assert!(!row.timeline.iter().any(|entry| matches!(entry, MessageTimelineEntry::System { .. })));
        assert!(matches!(row.timeline.last(), Some(MessageTimelineEntry::Text { text }) if text == &row.text));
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

    async fn read_turn_request(socket: &mut tokio::net::TcpStream) -> serde_json::Value {
        use tokio::io::{AsyncBufReadExt, BufReader};
        let mut reader = BufReader::new(socket);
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
        serde_json::from_slice(&body).unwrap()
    }

    #[tokio::test]
    async fn mainline_rejects_skill_then_open_mindmap_even_after_first_delegation() {
        use serde_json::json;
        for (has_child, delegate) in [(true, false), (false, true), (true, true)] {
            let dir = std::env::temp_dir().join(format!("jj_mainline_turn_{}", Uuid::new_v4()));
            let vault = Arc::new(VaultStore::new(dir.join("vault")).unwrap());
            let mut doc = vault.create_notebook("行列式").unwrap();
            doc.active_session_id = Some("main".into());
            doc.sessions = serde_json::from_value(json!([
                {"id":"main","title":"主线","activeStage":"none","teachingMode":"general-chat",
                 "messages":[],"updatedAt":Utc::now()},
                {"id":"child","title":"行列式","activeStage":"canvas","teachingMode":"canvas-step",
                 "viewState":{"branchParentSessionId":"main","branchKind":"teaching-task"},
                 "messages":[],"updatedAt":Utc::now()}
            ])).unwrap();
            if !has_child { doc.sessions.pop(); }
            vault.save_notebook(&doc).unwrap();
            for skill in ["teach-general-chat", "teach-mindmap-step"] {
                let folder = dir.join("skills").join(skill);
                std::fs::create_dir_all(&folder).unwrap();
                std::fs::write(folder.join("SKILL.md"),
                    format!("---\nname: {skill}\ndescription: test-skill-catalog\n---\n# test-skill-body\n")).unwrap();
            }
            let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
            let addr = listener.local_addr().unwrap();
            let server = tokio::spawn(async move {
                let mut requests = vec![];
                for round in 0..3 {
                    let (mut socket, _) = listener.accept().await.unwrap();
                    requests.push(read_turn_request(&mut socket).await);
                    let delta = match round {
                        0 => {
                            let mut calls = vec![];
                            if delegate {
                                calls.push(json!({"index":0,"id":"task","type":"function","function":{
                                    "name":"delegate_teaching_task","arguments":json!({
                                        "title":"行列式","courseArrangement":"第一章","task":"讲解行列式",
                                        "targetStage":"mindmap","skills":["mindmap"]
                                    }).to_string()
                                }}));
                            }
                            calls.push(json!({"index":calls.len(),"id":"skill","type":"function","function":{
                                "name":"skill","arguments":json!({"name":"teach-mindmap-step"}).to_string()
                            }}));
                            json!({"tool_calls":calls})
                        }
                        1 => json!({"tool_calls":[{"index":0,"id":"open","type":"function","function":{
                            "name":"open_teaching_stage","arguments":json!({"stage":"mindmap","reason":"第一章"}).to_string()
                        }}]}),
                        _ => json!({"content":"请在对应支线中制作导图。"}),
                    };
                    let data = json!({"choices":[{"index":0,"delta":delta}]});
                    socket.write_all(format!("HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\ndata: {data}\n\ndata: [DONE]\n\n").as_bytes()).await.unwrap();
                }
                requests
            });
            let auth = Arc::new(CredentialManager::new(dir.clone()));
            auth.upsert_custom_provider(CustomProviderConfig {
                id:"custom-mainline-mock".into(), name:"Mainline".into(),
                protocol:"open-ai-completions".into(), base_url:format!("http://{addr}/v1"),
                models:vec!["mock".into()], api_key_configured:false,
            }, Some("test-key".into())).await.unwrap();
            let runtime = Arc::new(AcademyRuntime::new(
                dir.clone(), auth.clone(), Arc::new(LlmRegistry::new(auth)), vault,
                Arc::new(RwLock::new(SkillRegistry::new(None, vec![dir.join("skills")], None))), doc.clone(),
            ));
            {
                let mut cfg = runtime.config.write().await;
                cfg.provider = "custom-mainline-mock".into();
                cfg.model = "mock".into();
                cfg.selective_skills = vec!["teach-mindmap-step".into()];
            }
            let (tx, mut rx) = mpsc::channel(64);
            let requests = tokio::time::timeout(std::time::Duration::from_secs(20), async {
                runtime.run_turn("做一张mindmap，梳理本章所有知识点。 /teach-mindmap-step".into(),
                    false, false, None, Some(doc.id.clone()), doc.active_session_id.clone(), None, None, None, tx).await;
                server.await.unwrap()
            }).await.unwrap();
            for (index, req) in requests.iter().enumerate() {
                let tools: Vec<_> = req["tools"].as_array().unwrap().iter()
                    .filter_map(|t| t["function"]["name"].as_str()).collect();
                let ordinary = !has_child && index == 0;
                assert!(tools.contains(&"delegate_teaching_task") && tools.contains(&"exam_create_paper"));
                let schema = req["tools"].as_array().unwrap().iter()
                    .find(|t| t["function"]["name"] == "delegate_teaching_task").unwrap();
                let params = &schema["function"]["parameters"]["properties"];
                assert!(params.get("targetStage").is_none() && params.get("skills").is_none());
                for name in ["skill", "open_teaching_stage", "study_file_create", "markdown_note_upsert"] {
                    assert_eq!(tools.contains(&name), ordinary, "{name} in round {index}");
                }
                let messages = req["messages"].to_string();
                assert_eq!(messages.contains("test-skill-body"), ordinary);
                assert_eq!(messages.contains("test-skill-catalog"), ordinary);
                if index > 0 { assert!(messages.contains("MAINLINE_TEACHING_STAGE_READ_ONLY")); }
            }
            let mut denied = vec![];
            let mut delegated = false;
            while let Ok(event) = rx.try_recv() {
                match event {
                    RuntimeEvent::ToolFinished { outcome } if outcome.tool_name != "delegate_teaching_task" => {
                        assert!(outcome.is_error && outcome.ui_effect.is_none());
                        denied.push(outcome.tool_name);
                    }
                    RuntimeEvent::UiEffect { effect: StudyUiEffect::TeachingBranchCreated {
                        initial_prompt, ..
                    } } => {
                        assert!(!delegated);
                        assert!(initial_prompt.contains("讲解行列式") && !initial_prompt.contains("建议形态"));
                        delegated = true;
                    }
                    RuntimeEvent::UiEffect { .. } | RuntimeEvent::Error { .. } => panic!("unexpected stage change or error"),
                    _ => {}
                }
            }
            assert_eq!(delegated, delegate);
            assert_eq!(denied, ["skill", "open_teaching_stage"]);
            let saved = runtime.vault.load_notebook(&doc.id).unwrap();
            assert_eq!(saved.sessions[0].active_stage, StageKind::None);
            assert_eq!(saved.sessions[0].teaching_mode, TeachingMode::GeneralChat);
            assert!(saved.sessions[0].messages.iter().all(|m| m.launched_stage.is_none()));
            assert!(saved.steps.is_empty());
            assert_eq!(saved.stage_file_active_ids, doc.stage_file_active_ids);
            std::fs::remove_dir_all(dir).unwrap();
        }
    }

    #[tokio::test]
    async fn lab_turn_sends_saved_snapshot_and_receives_report_without_a_step() {
        for branch in [false, true] {
            check_lab_turn(branch).await;
        }
    }

    async fn check_lab_turn(branch: bool) {
        use serde_json::json;
        const STYLE: &str = "/*layout*/";
        const UPDATED: &str = "output{font-weight:600}";
        const CHECK: &str = "t.click('button');t.textIncludes('output','1 m/s')";
        let dir = std::env::temp_dir().join(format!("jj_lab_turn_{}", Uuid::new_v4()));
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let server = tokio::spawn(async move {
            let mut lab_id = String::new();
            for round in 0..5 {
                let (mut socket, _) = listener.accept().await.unwrap();
                let req = read_turn_request(&mut socket).await;
                let tools = req["tools"].as_array().unwrap();
                for name in ["lab_upsert","lab_read","lab_patch","lab_run_tests"] {
                    assert!(tools.iter().any(|t| t["function"]["name"] == name));
                }
                if round == 0 {
                    let prompt = req["messages"].to_string();
                    assert!(prompt.contains("lab_upsert 先交可操作首版"));
                    assert!(prompt.contains("lab_patch 分段补齐"));
                    let create = &tools.iter().find(|t| t["function"]["name"] == "lab_upsert").unwrap()["function"];
                    assert!(create["description"].as_str().unwrap().contains("避免长时间推演"));
                    let script = &create["parameters"]["properties"]["script"]["description"];
                    assert!(script.as_str().unwrap().contains("窄屏单列"));
                }
                if round == 0 && branch {
                    assert!(tools.iter().any(|t| t["function"]["name"] == "open_teaching_stage"));
                    assert!(!tools.iter().any(|t| t["function"]["name"] == "delegate_teaching_task"));
                    assert!(req["messages"].to_string().contains("页面内步骤不提交教学 Step"));
                }
                let call = |name: &str, args: serde_json::Value| json!({"tool_calls":[{
                    "index":0,"id":format!("lab-{round}"),"type":"function",
                    "function":{"name":name,"arguments":args.to_string()}
                }]});
                let delta = match round {
                    0 => call("lab_upsert", json!({
                        "title":"速度","style":STYLE,"tests":CHECK,
                        "script":"function mount(root,{ui}){const v=ui.readout('0 m/s');root.append(v,ui.button('启动',()=>v.value='1 m/s'))}"
                    })),
                    1 => {
                        let saved = req["messages"].as_array().unwrap().iter()
                            .find(|m| m["tool_call_id"] == "lab-0").unwrap();
                        let manifest: serde_json::Value = serde_json::from_str(saved["content"].as_str().unwrap()).unwrap();
                        lab_id = manifest["labId"].as_str().unwrap().to_owned();
                        call("lab_run_tests", json!({"labId":lab_id}))
                    }
                    2 => {
                        assert!(req["messages"].to_string().contains("lab-assertion-ok"));
                        call("lab_patch", json!({"labId":lab_id,"file":"style","oldText":STYLE,"newText":UPDATED}))
                    }
                    3 => call("lab_run_tests", json!({"labId":lab_id})),
                    _ => {
                        assert_eq!(req["messages"].to_string().matches("lab-assertion-ok").count(), 2);
                        json!({"content":"实验完成"})
                    }
                };
                let data = json!({"choices":[{"index":0,"delta":delta}]});
                socket.write_all(format!("HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\ndata: {data}\n\ndata: [DONE]\n\n").as_bytes()).await.unwrap();
            }
        });
        let vault = Arc::new(VaultStore::new(dir.join("vault")).unwrap());
        let mut doc = vault.create_notebook("实验").unwrap();
        doc.active_session_id = Some("lesson".into());
        doc.sessions.push(serde_json::from_value(json!({
            "id":"lesson","title":"速度","activeStage":"none","teachingMode":"general-chat",
            "viewState":if branch { json!({"branchParentSessionId":"main","branchKind":"teaching-task"}) } else { json!(null) },
            "messages":[],"updatedAt":Utc::now()
        })).unwrap());
        vault.save_notebook(&doc).unwrap();
        let auth = Arc::new(CredentialManager::new(dir.clone()));
        auth.upsert_custom_provider(CustomProviderConfig {
            id:"custom-lab-mock".into(), name:"Lab Mock".into(),
            protocol:"open-ai-completions".into(), base_url:format!("http://{addr}/v1"),
            models:vec!["mock".into()], api_key_configured:false,
        }, Some("test-key".into())).await.unwrap();
        let runtime = Arc::new(AcademyRuntime::new(
            dir.clone(), auth.clone(), Arc::new(LlmRegistry::new(auth)), vault,
            Arc::new(RwLock::new(SkillRegistry::new(None, vec![], None))), doc.clone(),
        ));
        {
            let mut config = runtime.config.write().await;
            config.provider = "custom-lab-mock".into();
            config.model = "mock".into();
        }
        let (tx, mut rx) = mpsc::channel(32);
        let turn = runtime.run_turn("请生成实验".into(), false, false, None, Some(doc.id.clone()),
            doc.active_session_id.clone(), None, None, None, tx);
        let events = async {
            let mut actual = Vec::new();
            let mut opened = None;
            while let Some(event) = rx.recv().await {
                match event {
                    RuntimeEvent::UiEffect { effect: StudyUiEffect::OpenLab {lab_id,..} } => {
                        opened = Some(lab_id);
                        actual.push("open");
                    }
                    RuntimeEvent::UiEffect { effect: StudyUiEffect::LabUpdated { lab_id } } => {
                        assert_eq!(opened.as_ref(), Some(&lab_id));
                        actual.push("patch");
                    }
                    RuntimeEvent::LabTestRequired {request} => {
                        assert_eq!(request.notebook_id,doc.id);
                        assert_eq!(opened.as_ref(), Some(&request.lab.manifest.lab_id));
                        assert_eq!(request.lab.tests, CHECK);
                        assert_eq!(request.lab.style, if actual.contains(&"patch") { UPDATED } else { STYLE });
                        actual.push("test");
                        let result = serde_json::from_value(json!({
                            "ok":true,"passed":1,"failed":0,"durationMs":3,"assertions":[{"ok":true,"message":"lab-assertion-ok"}],
                            "runtimeErrors":[],"consoleLogs":[],"layoutIssues":[],"canvasChecks":[]
                        })).unwrap();
                        runtime.resolve_lab_test(&request.request_id,result).unwrap();
                    }
                    RuntimeEvent::ToolFinished { outcome } => assert!(!outcome.is_error, "{}", outcome.content),
                    RuntimeEvent::UiEffect { .. } | RuntimeEvent::StepDraftDiscarded {..} => panic!("unexpected stage mutation"),
                    RuntimeEvent::Error { message } => panic!("{message}"),
                    RuntimeEvent::TurnFinished { step_committed, .. } => {
                        assert!(!step_committed);
                        actual.push("finish");
                    }
                    _ => {}
                }
            }
            assert_eq!(actual,["open","test","patch","test","finish"]);
        };
        tokio::time::timeout(std::time::Duration::from_secs(20), async {
            tokio::join!(turn, events);
            server.await.unwrap();
        }).await.unwrap();
        let saved = runtime.vault.load_notebook(&doc.id).unwrap();
        assert!(saved.steps.is_empty());
        assert_eq!(saved.sessions[0].active_stage, StageKind::None);
        std::fs::remove_dir_all(dir).unwrap();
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

    #[tokio::test]
    async fn background_mainline_delegation_persists_branches_and_links_without_frontend_listener() {
        use kernel_auth::{CredentialManager, CustomProviderConfig};
        use kernel_llm::LlmRegistry;
        use kernel_skills::SkillRegistry;
        use kernel_vault::{StageKind, StudySession, TeachingMode, VaultStore};
        use serde_json::json;

        let dir = std::env::temp_dir().join(format!("jj_bg_delegate_{}", Uuid::new_v4()));
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let server = tokio::spawn(async move {
            // Round 0: delegate two branches in parallel tool calls.
            let (mut s0, _) = listener.accept().await.unwrap();
            let _ = read_turn_request(&mut s0).await;
            let data0 = json!({"choices":[{"index":0,"delta":{"tool_calls":[
                {"index":0,"id":"c1","type":"function","function":{"name":"delegate_teaching_task","arguments":"{\"title\":\"第1章 什么是 GPT 语\",\"courseArrangement\":\"第1-2章系统学习\",\"task\":\"讲解核心定义与四维层面\"}"}},
                {"index":1,"id":"c2","type":"function","function":{"name":"delegate_teaching_task","arguments":"{\"title\":\"第2章 五类基本句式\",\"courseArrangement\":\"第1-2章系统学习\",\"task\":\"梳理五类句式与仿写训练\"}"}}
            ]},"finish_reason":"tool_calls"}]});
            s0.write_all(
                format!("HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\ndata: {data0}\n\ndata: [DONE]\n\n").as_bytes(),
            )
            .await
            .unwrap();

            // Round 1: final mainline summary.
            let (mut s1, _) = listener.accept().await.unwrap();
            let _ = read_turn_request(&mut s1).await;
            let data1 = json!({"choices":[{"index":0,"delta":{"content":"已分成两条支线安排学习。"},"finish_reason":"stop"}]});
            s1.write_all(
                format!("HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\ndata: {data1}\n\ndata: [DONE]\n\n").as_bytes(),
            )
            .await
            .unwrap();
        });

        let vault = Arc::new(VaultStore::new(dir.join("vault")).unwrap());
        let mut doc_a = vault.create_notebook("GPT 语入门").unwrap();
        doc_a.sessions.push(StudySession {
            id: "main-a".into(),
            title: "第一阶段主线".into(),
            teaching_mode: TeachingMode::GeneralChat,
            active_stage: StageKind::None,
            messages: vec![],
            stage_data: None,
            view_state: None,
            updated_at: Utc::now(),
        });
        doc_a.active_session_id = Some("main-a".into());
        vault.save_notebook(&doc_a).unwrap();

        let doc_b = vault.create_notebook("另一本前台笔记本").unwrap();
        let auth = Arc::new(CredentialManager::new(dir.clone()));
        auth.upsert_custom_provider(
            CustomProviderConfig {
                id: "custom-bg-delegate".into(),
                name: "Mock".into(),
                protocol: "open-ai-completions".into(),
                base_url: format!("http://{addr}/v1"),
                models: vec!["mock".into()],
                api_key_configured: false,
            },
            Some("test-key".into()),
        )
        .await
        .unwrap();
        let runtime = Arc::new(AcademyRuntime::new(
            dir.clone(),
            auth.clone(),
            Arc::new(LlmRegistry::new(auth)),
            vault,
            Arc::new(RwLock::new(SkillRegistry::new(None, vec![], None))),
            doc_b.clone(),
        ));
        {
            let mut cfg = runtime.config.write().await;
            cfg.provider = "custom-bg-delegate".into();
            cfg.model = "mock".into();
        }

        // Active runtime is viewing Notebook B while Notebook A's mainline delegates in background!
        let (tx, mut rx) = mpsc::channel(32);
        let asst_id = "a-bg-main-1".to_string();
        tokio::time::timeout(std::time::Duration::from_secs(15), async {
            runtime
                .run_turn(
                    "安排第1-2章学习".into(),
                    false,
                    false,
                    None,
                    Some(doc_a.id.clone()),
                    Some("main-a".into()),
                    Some(asst_id.clone()),
                    None,
                    None,
                    tx,
                )
                .await;
            server.await.unwrap();
        })
        .await
        .unwrap();

        let mut emitted_ids = Vec::new();
        while let Ok(ev) = rx.try_recv() {
            if let RuntimeEvent::UiEffect {
                effect: StudyUiEffect::TeachingBranchCreated { session_id, .. },
            } = ev
            {
                emitted_ids.push(session_id);
            }
        }
        assert_eq!(emitted_ids.len(), 2);

        // Foreground Notebook B must stay untouched.
        assert_eq!(runtime.get_document().await.id, doc_b.id);
        assert!(runtime.get_document().await.sessions.is_empty());

        // Reloading Notebook A from disk must contain BOTH materialized branch sessions
        // AND the parent session's `teachingBranchLinks[asst_id]` entries!
        let reloaded = runtime.vault.load_notebook(&doc_a.id).unwrap();
        assert_eq!(reloaded.sessions.len(), 3);
        let parent = reloaded.sessions.iter().find(|s| s.id == "main-a").unwrap();
        let links = parent
            .view_state
            .as_ref()
            .and_then(|v| v.get("teachingBranchLinks"))
            .and_then(|v| v.get(&asst_id))
            .and_then(|v| v.as_array())
            .expect("persisted teachingBranchLinks on mainline");
        assert_eq!(links.len(), 2);
        for (idx, expected_id) in emitted_ids.iter().enumerate() {
            assert_eq!(links[idx]["sessionId"].as_str(), Some(expected_id.as_str()));
            let branch = reloaded
                .sessions
                .iter()
                .find(|s| s.id == *expected_id)
                .expect("persisted child teaching branch session");
            let view = branch.view_state.as_ref().unwrap();
            assert_eq!(view["branchKind"], "teaching-task");
            assert_eq!(view["branchParentSessionId"], "main-a");
            assert_eq!(view["branchParentMessageId"], asst_id);
            assert_eq!(view["branchProduction"], "queued");
            assert!(view["branchInitialPrompt"].as_str().unwrap().contains("第1-2章系统学习"));
        }

        let _ = std::fs::remove_dir_all(dir);
    }
