pub mod anthropic;
pub mod discovery;
mod http_body;
pub mod openai;
mod retry;
pub mod types;

use crate::types::*;
use futures_util::future::join_all;
use futures_util::Stream;
use kernel_auth::CredentialManager;
use std::collections::HashMap;
use std::pin::Pin;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::RwLock;
use tokio_util::sync::CancellationToken;

pub type ChunkStream = Pin<Box<dyn Stream<Item = Result<StreamChunk, LlmError>> + Send>>;

const MODEL_CACHE_TTL: Duration = Duration::from_secs(300);

pub struct LlmRegistry {
    auth: Arc<CredentialManager>,
    http: reqwest::Client,
    models_cache: RwLock<Option<(Instant, Vec<ModelDescriptor>)>>,
    discovered_protocols: RwLock<HashMap<(String, String), WireProtocol>>,
}

impl LlmRegistry {
    pub fn new(auth: Arc<CredentialManager>) -> Self {
        let http = kernel_auth::build_http_client(false, None);
        Self {
            auth,
            http,
            models_cache: RwLock::new(None),
            discovered_protocols: RwLock::new(HashMap::new()),
        }
    }

    pub async fn invalidate_models_cache(&self) {
        *self.models_cache.write().await = None;
        // Discovered wire protocols are keyed by (provider, model) and were
        // learned from the previous `/models` discovery. They must be dropped
        // together with the model list, otherwise a changed or deleted custom
        // provider could keep using its stale protocol until the next refresh.
        self.discovered_protocols.write().await.clear();
    }

    /// Minimal offline fallback catalog used ONLY for providers whose `/models` API
    /// is unconfigured or unreachable at the moment.
    fn fallback_deepseek_models(&self) -> Vec<ModelDescriptor> {
        let ds_efforts = vec![
            ReasoningEffort::Off,
            ReasoningEffort::Low,
            ReasoningEffort::High,
            ReasoningEffort::Max,
        ];
        vec![
            ModelDescriptor {
                provider: "deepseek-official".into(),
                id: "deepseek-flash".into(),
                name: "DeepSeek-V4.1-Flash".into(),
                context_window: 1_048_576,
                supports_reasoning: true,
                supported_efforts: ds_efforts.clone(),
                default_effort: Some(ReasoningEffort::High),
                max_output_tokens: Some(65_536),
                input_modalities: vec!["text".into(), "image".into()],
                supports_in_history_system: true,
                protocol: WireProtocol::AnthropicMessages,
                from_api: false,
            },
            ModelDescriptor {
                provider: "deepseek-official".into(),
                id: "deepseek-v4-pro".into(),
                name: "DeepSeek-V4-Pro".into(),
                context_window: 1_048_576,
                supports_reasoning: true,
                supported_efforts: ds_efforts,
                default_effort: Some(ReasoningEffort::High),
                max_output_tokens: Some(65_536),
                input_modalities: vec!["text".into()],
                supports_in_history_system: true,
                protocol: WireProtocol::AnthropicMessages,
                from_api: false,
            },
        ]
    }

    fn fallback_opencode_models(&self) -> Vec<ModelDescriptor> {
        let std_efforts = vec![
            ReasoningEffort::Off,
            ReasoningEffort::Low,
            ReasoningEffort::Medium,
            ReasoningEffort::High,
        ];
        let claude_efforts = vec![
            ReasoningEffort::Off,
            ReasoningEffort::Low,
            ReasoningEffort::Medium,
            ReasoningEffort::High,
            ReasoningEffort::Max,
        ];
        vec![
            ModelDescriptor {
                provider: "opencode-go".into(),
                id: "claude-sonnet-4-5".into(),
                name: "Claude Sonnet 4.5 (opencode-go)".into(),
                context_window: 200_000,
                supports_reasoning: true,
                supported_efforts: claude_efforts,
                default_effort: Some(ReasoningEffort::High),
                max_output_tokens: Some(16_384),
                input_modalities: vec!["text".into(), "image".into()],
                supports_in_history_system: false,
                protocol: WireProtocol::AnthropicMessages,
                from_api: false,
            },
            ModelDescriptor {
                provider: "opencode-go".into(),
                id: "kimi-k2.5".into(),
                name: "Kimi K2.5 (opencode-go)".into(),
                context_window: 256_000,
                supports_reasoning: true,
                supported_efforts: std_efforts.clone(),
                default_effort: Some(ReasoningEffort::High),
                max_output_tokens: Some(16_384),
                input_modalities: vec!["text".into()],
                supports_in_history_system: false,
                protocol: WireProtocol::OpenAiCompletions,
                from_api: false,
            },
            ModelDescriptor {
                provider: "opencode-go".into(),
                id: "glm-5".into(),
                name: "GLM-5 (opencode-go)".into(),
                context_window: 200_000,
                supports_reasoning: true,
                supported_efforts: std_efforts.clone(),
                default_effort: Some(ReasoningEffort::High),
                max_output_tokens: Some(16_384),
                input_modalities: vec!["text".into()],
                supports_in_history_system: false,
                protocol: WireProtocol::OpenAiCompletions,
                from_api: false,
            },
            ModelDescriptor {
                provider: "opencode-go".into(),
                id: "minimax-m2.5".into(),
                name: "MiniMax M2.5 (opencode-go)".into(),
                context_window: 200_000,
                supports_reasoning: true,
                supported_efforts: std_efforts,
                default_effort: Some(ReasoningEffort::High),
                max_output_tokens: Some(16_384),
                input_modalities: vec!["text".into()],
                supports_in_history_system: false,
                protocol: WireProtocol::AnthropicMessages,
                from_api: false,
            },
        ]
    }

    pub fn builtin_models(&self) -> Vec<ModelDescriptor> {
        let mut all = self.fallback_deepseek_models();
        all.extend(self.fallback_opencode_models());
        all
    }

    /// Queries every configured provider's live `/models` API concurrently (with TTL cache)
    /// to obtain authoritative models AND per-model supported reasoning effort levels.
    pub async fn list_all_models(&self, force_refresh: bool) -> Vec<ModelDescriptor> {
        if !force_refresh {
            let cache = self.models_cache.read().await;
            if let Some((fetched_at, ref list)) = *cache {
                if fetched_at.elapsed() < MODEL_CACHE_TTL && !list.is_empty() {
                    return list.clone();
                }
            }
        }

        let ds_base = self.resolve_endpoint("deepseek-official").await;
        let oc_base = self.resolve_endpoint("opencode-go").await;
        let custom_providers = self.auth.list_custom_providers().await;

        let ds_fut = async {
            if let Ok(auth) = self
                .auth
                .authorize_provider("deepseek-official", &ds_base)
                .await
            {
                if let Ok(live) = discovery::fetch_provider_models(
                    &self.http,
                    "deepseek-official",
                    None,
                    &ds_base,
                    WireProtocol::AnthropicMessages,
                    &auth.headers,
                )
                .await
                {
                    if !live.is_empty() {
                        return live;
                    }
                }
            }
            self.fallback_deepseek_models()
        };

        let oc_fut = async {
            if let Ok(auth) = self.auth.authorize_provider("opencode-go", &oc_base).await {
                if let Ok(live) = discovery::fetch_provider_models(
                    &self.http,
                    "opencode-go",
                    Some("opencode-go"),
                    &oc_base,
                    WireProtocol::OpenAiCompletions,
                    &auth.headers,
                )
                .await
                {
                    if !live.is_empty() {
                        return live;
                    }
                }
            }
            self.fallback_opencode_models()
        };

        let custom_futs = custom_providers.into_iter().map(|cp| async move {
            let protocol = if cp.protocol == "anthropic-messages" {
                WireProtocol::AnthropicMessages
            } else {
                WireProtocol::OpenAiCompletions
            };
            let auth_headers = self
                .auth
                .authorize_provider(&cp.id, &cp.base_url)
                .await
                .map(|r| r.headers)
                .unwrap_or_default();

            if let Ok(live) = discovery::fetch_provider_models(
                &self.http,
                &cp.id,
                Some(&cp.name),
                &cp.base_url,
                protocol,
                &auth_headers,
            )
            .await
            {
                if !live.is_empty() {
                    return live;
                }
            }

            // Fallback to manually configured model IDs if the endpoint does not expose `/models`
            cp.models
                .into_iter()
                .map(|model_id| {
                    let parsed = discovery::parse_provider_models_json(
                        &cp.id,
                        Some(&cp.name),
                        protocol,
                        &serde_json::json!({ "data": [{ "id": model_id }] }),
                    );
                    if let Some(mut m) = parsed.into_iter().next() {
                        m.from_api = false;
                        m
                    } else {
                        ModelDescriptor {
                            provider: cp.id.clone(),
                            id: model_id.clone(),
                            name: format!("{model_id} ({})", cp.name),
                            context_window: 128_000,
                            supports_reasoning: true,
                            supported_efforts: vec![
                                ReasoningEffort::Off,
                                ReasoningEffort::Low,
                                ReasoningEffort::Medium,
                                ReasoningEffort::High,
                            ],
                            default_effort: Some(ReasoningEffort::High),
                            max_output_tokens: None,
                            input_modalities: vec!["text".into()],
                            supports_in_history_system: false,
                            protocol,
                            from_api: false,
                        }
                    }
                })
                .collect::<Vec<_>>()
        });

        let (ds_models, oc_models, custom_groups) =
            tokio::join!(ds_fut, oc_fut, join_all(custom_futs));

        let mut all = Vec::new();
        all.extend(ds_models);
        all.extend(oc_models);
        for grp in custom_groups {
            all.extend(grp);
        }

        // Remember discovered wire protocols for fast lookup during streaming
        {
            let mut proto_map = self.discovered_protocols.write().await;
            for m in &all {
                proto_map.insert((m.provider.clone(), m.id.clone()), m.protocol);
            }
        }
        *self.models_cache.write().await = Some((Instant::now(), all.clone()));
        all
    }

    /// Probes a draft or existing provider's live `/models` API directly (used by Settings UI).
    pub async fn probe_provider_models(
        &self,
        protocol: &str,
        base_url: &str,
        api_key: Option<&str>,
        provider_id: Option<&str>,
    ) -> Result<Vec<ModelDescriptor>, LlmError> {
        let wire_proto = if protocol == "anthropic-messages" {
            WireProtocol::AnthropicMessages
        } else {
            WireProtocol::OpenAiCompletions
        };
        let pid = provider_id.unwrap_or("probe");
        let headers = if let Some(k) = api_key.map(str::trim).filter(|s| !s.is_empty()) {
            vec![
                ("authorization".into(), format!("Bearer {k}")),
                ("x-api-key".into(), k.to_string()),
            ]
        } else if let Some(existing_id) = provider_id {
            // Stored credentials are only attached when the probe URL has the exact
            // origin of the provider's configured/default endpoint. The general
            // authorization gate also accepts loopback proxies; a renderer-supplied
            // probe must not redirect stored secrets to another host or local port.
            let configured = self.resolve_endpoint(existing_id).await;
            if !kernel_auth::same_endpoint_origin(base_url, &configured) {
                return Err(LlmError::new(
                    LlmFailureCode::Auth,
                    format!(
                        "Refusing to use stored credentials for `{existing_id}`: probe URL origin does not match the provider's configured endpoint"
                    ),
                ));
            }
            self.auth
                .authorize_provider(existing_id, base_url)
                .await
                .map_err(|e| LlmError::new(LlmFailureCode::Auth, e.to_string()))?
                .headers
        } else {
            vec![]
        };

        discovery::fetch_provider_models(&self.http, pid, None, base_url, wire_proto, &headers)
            .await
            .map_err(|msg| LlmError::new(LlmFailureCode::Transport, msg))
    }

    pub fn resolve_protocol(&self, provider: &str, model: &str) -> WireProtocol {
        match provider {
            "deepseek-official" | "deepseek-account" => WireProtocol::AnthropicMessages,
            "opencode-go" => {
                let lower = model.to_lowercase();
                if lower.starts_with("claude") || lower.starts_with("minimax") {
                    WireProtocol::AnthropicMessages
                } else {
                    WireProtocol::OpenAiCompletions
                }
            }
            _ => WireProtocol::OpenAiCompletions,
        }
    }

    pub async fn resolve_protocol_async(&self, provider: &str, model: &str) -> WireProtocol {
        if let Some(proto) = self
            .discovered_protocols
            .read()
            .await
            .get(&(provider.to_string(), model.to_string()))
            .copied()
        {
            return proto;
        }
        if let Some(cp) = self.auth.get_custom_provider(provider).await {
            if cp.protocol == "anthropic-messages" {
                return WireProtocol::AnthropicMessages;
            }
            return WireProtocol::OpenAiCompletions;
        }
        self.resolve_protocol(provider, model)
    }

    pub async fn resolve_endpoint(&self, provider: &str) -> String {
        match provider {
            "deepseek-official" | "deepseek-account" => std::env::var("DEEPSEEK_BASE_URL")
                .ok()
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| "https://api.deepseek.com/anthropic".into()),
            "opencode-go" => self.auth.opencode_base_url().await,
            other => {
                if let Some(cp) = self.auth.get_custom_provider(other).await {
                    cp.base_url
                } else {
                    "https://api.deepseek.com/anthropic".into()
                }
            }
        }
    }

    pub async fn stream(
        &self,
        request: GenerateRequest,
        cancel: CancellationToken,
    ) -> Result<ChunkStream, LlmError> {
        let base_url = self.resolve_endpoint(&request.provider).await;
        let mut auth_headers = self
            .auth
            .authorize_provider(&request.provider, &base_url)
            .await
            .map_err(|e| LlmError::new(LlmFailureCode::Auth, e.to_string()))?;

        let fallback_uid = self.auth.get_or_create_anonymous_user_id();
        attach_provider_session_headers(
            &request.provider,
            &base_url,
            request.session_id.as_deref(),
            &fallback_uid,
            &mut auth_headers.headers,
        );

        let protocol = self
            .resolve_protocol_async(&request.provider, &request.model)
            .await;
        // A provider can be reconfigured between planning and dispatch.
        if request.messages.last().is_some_and(|m| m.source_kind.as_deref() == Some(openai::THINKING_PREFIX))
            && (protocol != WireProtocol::OpenAiCompletions || !openai::supports_thinking_prefix(&base_url))
        {
            return Err(LlmError::new(LlmFailureCode::InvalidRequest, "续写服务已切换，请重新尝试"));
        }
        match protocol {
            WireProtocol::AnthropicMessages => {
                let is_deepseek = request.provider.starts_with("deepseek");
                anthropic::stream_anthropic_messages(
                    self.http.clone(),
                    base_url,
                    auth_headers,
                    request,
                    is_deepseek,
                    cancel,
                )
                .await
            }
            WireProtocol::OpenAiCompletions => {
                openai::stream_openai_completions(
                    self.http.clone(),
                    base_url,
                    auth_headers,
                    request,
                    cancel,
                )
                .await
            }
        }
    }

    pub async fn test_connection(&self, provider: &str) -> Result<String, LlmError> {
        let base_url = self.resolve_endpoint(provider).await;
        let auth = self
            .auth
            .authorize_provider(provider, &base_url)
            .await
            .map_err(|e| LlmError::new(LlmFailureCode::Auth, e.to_string()))?;

        let proto = self.resolve_protocol_async(provider, "").await;
        match discovery::fetch_provider_models(
            &self.http,
            provider,
            None,
            &base_url,
            proto,
            &auth.headers,
        )
        .await
        {
            Ok(models) => {
                self.invalidate_models_cache().await;
                Ok(format!("连接正常 · 已从 API 拉取 {} 个模型", models.len()))
            }
            Err(e) => Err(LlmError::new(LlmFailureCode::Auth, e)),
        }
    }
}

/// Injects provider-mandated session routing headers (e.g. OpenCode Go requires
/// `x-opencode-session` on every inference request or rejects with HTTP 400 `MissingSessionID`).
pub(crate) fn attach_provider_session_headers(
    provider: &str,
    base_url: &str,
    session_id: Option<&str>,
    fallback_uid: &str,
    headers: &mut Vec<(String, String)>,
) {
    let is_opencode =
        provider == "opencode-go" || base_url.to_ascii_lowercase().contains("opencode.ai");
    if is_opencode {
        let has_session = headers
            .iter()
            .any(|(k, _)| k.eq_ignore_ascii_case("x-opencode-session"));
        if !has_session {
            let sid = session_id
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(String::from)
                .unwrap_or_else(|| format!("jj-session-{fallback_uid}"));
            headers.push(("x-opencode-session".into(), sid));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn injects_opencode_session_header_for_opencode_go_and_custom_opencode_urls() {
        let mut h1 = vec![];
        attach_provider_session_headers(
            "opencode-go",
            "https://opencode.ai/zen/go/v1",
            Some("nb1::sess2"),
            "anon-1",
            &mut h1,
        );
        assert_eq!(
            h1,
            vec![("x-opencode-session".to_string(), "nb1::sess2".to_string())]
        );

        let mut h2 = vec![];
        attach_provider_session_headers(
            "custom-oc",
            "https://opencode.ai/inference/go/openai/v1",
            None,
            "anon-42",
            &mut h2,
        );
        assert_eq!(
            h2,
            vec![(
                "x-opencode-session".to_string(),
                "jj-session-anon-42".to_string()
            )]
        );

        let mut h3 = vec![];
        attach_provider_session_headers(
            "deepseek-official",
            "https://api.deepseek.com/anthropic",
            Some("nb1::sess2"),
            "anon-1",
            &mut h3,
        );
        assert!(h3.is_empty());
    }

    #[tokio::test]
    async fn probe_rejects_mismatched_origin_before_attaching_stored_credentials() {
        let tmp = std::env::temp_dir().join(format!("jj_llm_probe_{}", uuid::Uuid::new_v4()));
        let auth = Arc::new(CredentialManager::new(tmp.clone()));
        auth.upsert_custom_provider(
            kernel_auth::CustomProviderConfig {
                id: "custom-probe-test".into(),
                name: "Probe Test".into(),
                protocol: "open-ai-completions".into(),
                base_url: "https://trusted.example.test/v1".into(),
                models: vec![],
                api_key_configured: false,
            },
            None,
        )
        .await
        .unwrap();
        let registry = LlmRegistry::new(Arc::clone(&auth));

        // The listener would observe a connection if the probe proceeded; the saved
        // provider's configured origin is https://trusted.example.test, so a
        // caller-supplied loopback URL must be rejected before any request/headers.
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let probe_url = format!(
            "http://127.0.0.1:{}/v1/models",
            listener.local_addr().unwrap().port()
        );
        let err = registry
            .probe_provider_models(
                "open-ai-completions",
                &probe_url,
                None,
                Some("custom-probe-test"),
            )
            .await
            .expect_err("a probe URL with a mismatched origin must be rejected");
        assert!(err.to_string().contains("configured endpoint"), "{err}");
        assert!(
            tokio::time::timeout(Duration::from_millis(100), listener.accept())
                .await
                .is_err(),
            "rejected probe must not reach the caller-supplied endpoint"
        );

        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn invalidate_models_cache_clears_stale_discovered_protocols() {
        let tmp =
            std::env::temp_dir().join(format!("jj_llm_invalidate_{}", uuid::Uuid::new_v4()));
        let auth = Arc::new(CredentialManager::new(tmp.clone()));
        let provider_id = "custom-proto-test";
        auth.upsert_custom_provider(
            kernel_auth::CustomProviderConfig {
                id: provider_id.into(),
                name: "Proto Test".into(),
                protocol: "anthropic-messages".into(),
                base_url: "https://proto.example.test/v1".into(),
                models: vec!["m1".into()],
                api_key_configured: false,
            },
            None,
        )
        .await
        .unwrap();
        let registry = LlmRegistry::new(Arc::clone(&auth));

        // Simulate a stale protocol learned before the provider was changed to
        // Anthropic Messages. It would win over the current provider config
        // until invalidation clears it.
        registry.discovered_protocols.write().await.insert(
            (provider_id.to_string(), "m1".to_string()),
            WireProtocol::OpenAiCompletions,
        );
        *registry.models_cache.write().await = Some((Instant::now(), registry.builtin_models()));
        assert_eq!(
            registry.resolve_protocol_async(provider_id, "m1").await,
            WireProtocol::OpenAiCompletions
        );

        registry.invalidate_models_cache().await;
        assert!(registry.models_cache.read().await.is_none());
        assert!(registry.discovered_protocols.read().await.is_empty());
        assert_eq!(
            registry.resolve_protocol_async(provider_id, "m1").await,
            WireProtocol::AnthropicMessages,
            "after invalidation the current provider config must win"
        );

        // A deleted provider must not keep resolving with a stale discovered
        // protocol either: with the provider gone it falls back to the default.
        registry.discovered_protocols.write().await.insert(
            (provider_id.to_string(), "m1".to_string()),
            WireProtocol::AnthropicMessages,
        );
        auth.delete_custom_provider(provider_id).await.unwrap();
        registry.invalidate_models_cache().await;
        assert!(registry.discovered_protocols.read().await.is_empty());
        assert_eq!(
            registry.resolve_protocol_async(provider_id, "m1").await,
            WireProtocol::OpenAiCompletions,
            "deleted provider must not keep a stale discovered protocol"
        );

        let _ = std::fs::remove_dir_all(tmp);
    }
}
