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
