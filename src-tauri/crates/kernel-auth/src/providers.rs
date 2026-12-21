use url::{Host, Url};
use uuid::Uuid;

use crate::http::client_platform_header;
use crate::manager::CredentialManager;
use crate::types::{
    AuthError, CustomProviderConfig, ResolvedHeaders, ACCOUNT_TOKEN_HEADER, HARNESS_VERSION,
    INFERENCE_ORIGIN_DEFAULT,
};

pub fn custom_provider_key_ref(id: &str) -> String {
    let clean: String = id
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c.to_ascii_uppercase() } else { '_' })
        .collect();
    format!("CUSTOM_PROVIDER_{clean}_API_KEY")
}

/// True when `endpoint` is plain HTTP served by an exact loopback host literal
/// (`localhost`, a `127.0.0.0/8` IPv4 literal, or `::1`). This inspects the parsed
/// host, never string prefixes, so `127.0.0.1.evil.example`,
/// `127.0.0.1@evil.example` and `localhost.evil.example` do not qualify. Any port
/// is allowed because local ASR/TTS servers and DeepSeek proxies commonly run on
/// non-default loopback ports. URL userinfo is rejected outright.
pub(crate) fn is_loopback_http_endpoint(endpoint: &Url) -> bool {
    if endpoint.scheme() != "http" {
        return false;
    }
    if !endpoint.username().is_empty() || endpoint.password().is_some() {
        return false;
    }
    match endpoint.host() {
        Some(Host::Domain(host)) => host.eq_ignore_ascii_case("localhost"),
        Some(Host::Ipv4(ip)) => ip.is_loopback(),
        Some(Host::Ipv6(ip)) => ip.is_loopback(),
        None => false,
    }
}

#[cfg(test)]
mod custom_provider_validation_tests {
    use super::CredentialManager;

    #[test]
    fn custom_provider_base_url_requires_real_http_origin_without_embedded_secrets() {
        for valid in ["https://api.example.com/v1/", "http://127.0.0.1:11434/v1/", "https://gateway.example/anthropic"] {
            assert!(CredentialManager::validate_custom_base_url(valid).is_ok(), "{valid}");
        }
        for invalid in [
            "", "api.example.com", "file:///tmp/x", "javascript:alert(1)", "ftp://example.com/v1",
            "https://user:pass@example.com/v1", "https://example.com/v1?key=secret", "https://example.com/v1#frag",
        ] {
            assert!(CredentialManager::validate_custom_base_url(invalid).is_err(), "{invalid}");
        }
        assert_eq!(CredentialManager::validate_custom_base_url(" https://api.example.com/v1/// ").unwrap(), "https://api.example.com/v1");
    }

    #[tokio::test]
    async fn custom_provider_mutation_is_durable_atomic_and_does_not_mutate_memory_on_save_failure() {
        use crate::types::CustomProviderConfig;
        let root = std::env::temp_dir().join(format!("jj_provider_persist_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&root).unwrap();
        // A directory at the destination forces the atomic rename to fail after serialization.
        std::fs::create_dir_all(root.join("custom_providers.json")).unwrap();
        let manager = CredentialManager::new(root.clone());
        let cfg = CustomProviderConfig {
            id: "custom-atomic".into(),
            name: "Atomic test".into(),
            protocol: "open-ai-completions".into(),
            base_url: "https://api.example.com/v1".into(),
            models: vec!["model-a".into()],
            api_key_configured: false,
        };
        let error = manager.upsert_custom_provider(cfg.clone(), None).await.unwrap_err();
        assert!(error.to_string().contains("保存模型提供商配置失败"), "{error}");
        assert!(manager.get_custom_provider("custom-atomic").await.is_none(), "failed save must not publish in-memory provider");

        std::fs::remove_dir(root.join("custom_providers.json")).unwrap();
        manager.upsert_custom_provider(cfg, None).await.unwrap();
        let reloaded = CredentialManager::new(root.clone());
        let saved = reloaded.get_custom_provider("custom-atomic").await.unwrap();
        assert_eq!(saved.base_url, "https://api.example.com/v1");
        let leftovers: Vec<_> = std::fs::read_dir(&root).unwrap()
            .filter_map(Result::ok)
            .filter(|entry| entry.file_name().to_string_lossy().starts_with(".jj-atomic-"))
            .collect();
        assert!(leftovers.is_empty());
        let _ = std::fs::remove_dir_all(root);
    }
}

/// Exact-origin binding for the built-in DeepSeek providers: accept either the
/// trusted HTTPS origin exactly (same scheme, host and port; no suffix matches) or
/// an explicit loopback plain-HTTP proxy endpoint.
pub(crate) fn endpoint_matches_trusted_origin(endpoint: &Url, trusted_https_origin: &str) -> bool {
    endpoint.origin().ascii_serialization() == trusted_https_origin
        || is_loopback_http_endpoint(endpoint)
}

/// Exact scheme/host/port equality for two endpoint URLs. Used by model probing so
/// stored credentials are only ever attached to the provider's configured origin.
pub fn same_endpoint_origin(a: &str, b: &str) -> bool {
    match (Url::parse(a), Url::parse(b)) {
        (Ok(a), Ok(b)) => a.origin() == b.origin(),
        _ => false,
    }
}

impl CredentialManager {
    async fn persist_custom_providers(
        &self,
        providers: &[CustomProviderConfig],
    ) -> Result<(), AuthError> {
        let path = self.app_data_dir.join("custom_providers.json");
        let json = serde_json::to_vec_pretty(providers)
            .map_err(|error| AuthError::Storage(format!("无法序列化模型提供商配置：{error}")))?;
        tokio::task::spawn_blocking(move || crate::secrets::write_file_atomic(&path, &json))
            .await
            .map_err(|error| AuthError::Storage(format!("保存模型提供商配置任务异常：{error}")))?
            .map_err(|error| AuthError::Storage(format!("保存模型提供商配置失败：{error}")))
    }

    fn validate_custom_base_url(raw: &str) -> Result<String, AuthError> {
        let trimmed = raw.trim().trim_end_matches('/');
        let parsed = Url::parse(trimmed)
            .map_err(|e| AuthError::InvalidCredential(format!("Base URL 格式无效：{e}")))?;
        if !matches!(parsed.scheme(), "http" | "https") || parsed.host_str().is_none() {
            return Err(AuthError::InvalidCredential("Base URL 必须是带主机名的 http(s) 地址".into()));
        }
        if !parsed.username().is_empty() || parsed.password().is_some() {
            return Err(AuthError::InvalidCredential("Base URL 不得内嵌用户名或密码；请单独配置 API Key".into()));
        }
        if parsed.query().is_some() || parsed.fragment().is_some() {
            return Err(AuthError::InvalidCredential("Base URL 不得包含查询参数或片段".into()));
        }
        Ok(trimmed.to_string())
    }

    pub async fn list_custom_providers(&self) -> Vec<CustomProviderConfig> {
        let list = self.custom_providers.read().await.clone();
        let mut out = Vec::with_capacity(list.len());
        for mut p in list {
            let key_ref = custom_provider_key_ref(&p.id);
            p.api_key_configured = self.resolve_api_key(&key_ref).await.is_some();
            out.push(p);
        }
        out
    }

    pub async fn get_custom_provider(&self, id: &str) -> Option<CustomProviderConfig> {
        self.custom_providers
            .read()
            .await
            .iter()
            .find(|p| p.id == id)
            .cloned()
    }

    pub async fn upsert_custom_provider(
        &self,
        mut cfg: CustomProviderConfig,
        api_key: Option<String>,
    ) -> Result<Vec<CustomProviderConfig>, AuthError> {
        let trimmed_name = cfg.name.trim().to_string();
        if trimmed_name.is_empty() {
            return Err(AuthError::InvalidCredential("提供商名称不能为空".into()));
        }
        let trimmed_url = Self::validate_custom_base_url(&cfg.base_url)?;
        if cfg.id.trim().is_empty() {
            let slug: String = trimmed_name
                .chars()
                .filter(|c| c.is_ascii_alphanumeric())
                .map(|c| c.to_ascii_lowercase())
                .take(16)
                .collect();
            let suffix = &Uuid::new_v4().to_string()[..6];
            cfg.id = if slug.is_empty() {
                format!("custom-{suffix}")
            } else {
                format!("custom-{slug}-{suffix}")
            };
        }
        cfg.name = trimmed_name;
        cfg.base_url = trimmed_url;
        cfg.protocol = if cfg.protocol == "anthropic-messages" {
            "anthropic-messages".into()
        } else {
            "open-ai-completions".into()
        };
        cfg.models = cfg
            .models
            .into_iter()
            .map(|m| m.trim().to_string())
            .filter(|m| !m.is_empty())
            .collect();

        let _mutation = self.custom_providers_mutation_gate.lock().await;
        if let Some(raw_key) = api_key {
            if !raw_key.trim().is_empty() {
                let key_ref = custom_provider_key_ref(&cfg.id);
                self.set_api_key(&key_ref, &raw_key).await?;
            }
        }

        let next = {
            let mut providers = self.custom_providers.read().await.clone();
            if let Some(existing) = providers.iter_mut().find(|provider| provider.id == cfg.id) {
                *existing = cfg;
            } else {
                providers.push(cfg);
            }
            providers
        };
        self.persist_custom_providers(&next).await?;
        *self.custom_providers.write().await = next;
        Ok(self.list_custom_providers().await)
    }

    pub async fn delete_custom_provider(
        &self,
        id: &str,
    ) -> Result<Vec<CustomProviderConfig>, AuthError> {
        let _mutation = self.custom_providers_mutation_gate.lock().await;
        // Refuse to remove the provider config while its credential deletion
        // fails; otherwise an orphan key remains in keychain with no UI owner.
        self.try_clear_api_key(&custom_provider_key_ref(id)).await?;
        let next: Vec<CustomProviderConfig> = self
            .custom_providers
            .read()
            .await
            .iter()
            .filter(|provider| provider.id != id)
            .cloned()
            .collect();
        self.persist_custom_providers(&next).await?;
        *self.custom_providers.write().await = next;
        Ok(self.list_custom_providers().await)
    }

    /// Clear only this provider's API key while keeping its name, endpoint,
    /// protocol and model list. Never removes a key for an id that is not
    /// currently configured: normalized keychain refs can collide.
    pub async fn clear_custom_provider_key(
        &self,
        id: &str,
    ) -> Result<Vec<CustomProviderConfig>, AuthError> {
        let _mutation = self.custom_providers_mutation_gate.lock().await;
        let ids = self.custom_providers.read().await;
        if !ids.iter().any(|provider| provider.id == id) {
            return Err(AuthError::InvalidCredential(format!(
                "未找到模型提供商：{id}"
            )));
        }
        let key_ref = custom_provider_key_ref(id);
        if ids
            .iter()
            .filter(|provider| custom_provider_key_ref(&provider.id) == key_ref)
            .count()
            > 1
        {
            return Err(AuthError::InvalidCredential(
                "多个模型提供商映射到同一密钥引用，无法只清空其中一个".into(),
            ));
        }
        drop(ids);
        self.try_clear_api_key(&key_ref).await?;
        Ok(self.list_custom_providers().await)
    }

    /// Resolve provider auth headers following `dsh` DeepSeekAuth + OpenCode Go rules.
    pub async fn authorize_provider(
        &self,
        provider: &str,
        endpoint_url: &str,
    ) -> Result<ResolvedHeaders, AuthError> {
        let revoked = self.revoked_token.read().await.clone();
        // Never send stored credentials to an arbitrary host. Every provider's
        // allowed origin is derived from its configured/default endpoint, so the
        // Settings "probe models" command cannot exfiltrate existing keys by
        // passing an attacker-controlled base URL.
        let parsed_endpoint = Url::parse(endpoint_url)
            .map_err(|e| AuthError::OriginMismatch(e.to_string()))?;
        let endpoint_origin = parsed_endpoint.origin().ascii_serialization();
        let origin_allowed = match provider {
            "deepseek-account" => {
                endpoint_matches_trusted_origin(&parsed_endpoint, INFERENCE_ORIGIN_DEFAULT)
            }
            "deepseek-official" => {
                let env_origin = std::env::var("DEEPSEEK_BASE_URL")
                    .ok()
                    .filter(|s| !s.trim().is_empty())
                    .and_then(|base| Url::parse(base.trim()).ok())
                    .map(|u| u.origin().ascii_serialization());
                endpoint_matches_trusted_origin(&parsed_endpoint, INFERENCE_ORIGIN_DEFAULT)
                    || env_origin.as_deref() == Some(endpoint_origin.as_str())
            }
            "opencode-go" => {
                let base = self.opencode_base_url().await;
                Url::parse(&base)
                    .map(|u| u.origin().ascii_serialization() == endpoint_origin)
                    .unwrap_or(false)
            }
            other => match self.get_custom_provider(other).await {
                Some(cp) => Url::parse(&cp.base_url)
                    .map(|u| u.origin().ascii_serialization() == endpoint_origin)
                    .unwrap_or(false),
                // Unknown provider: let the match below return its normal error.
                None => true,
            },
        };
        if !origin_allowed {
            return Err(AuthError::OriginMismatch(format!(
                "Refusing to send stored credentials for `{provider}` to an untrusted origin: {endpoint_origin}"
            )));
        }
        match provider {
            "deepseek-account" => {
                let grant = self
                    .read_deepseek_account_grant()
                    .await
                    .ok_or_else(|| AuthError::MissingCredential("DeepSeek account not signed in".into()))?;
                Ok(ResolvedHeaders {
                    kind: "account".into(),
                    headers: vec![
                        (ACCOUNT_TOKEN_HEADER.into(), grant.token),
                        ("x-client-platform".into(), client_platform_header().into()),
                        ("x-client-version".into(), HARNESS_VERSION.into()),
                        (
                            "x-deepseek-harness-user-id".into(),
                            self.get_or_create_anonymous_user_id(),
                        ),
                    ],
                    revoked,
                })
            }
            "deepseek-official" => {
                // Auto-fallback to account if no API key configured? Keep explicit per dsh!
                if let Some((key, _)) = self.resolve_api_key("DEEPSEEK_API_KEY").await {
                    Ok(ResolvedHeaders {
                        kind: "api-key".into(),
                        headers: vec![
                            ("x-api-key".into(), key),
                            (
                                "x-deepseek-harness-user-id".into(),
                                self.get_or_create_anonymous_user_id(),
                            ),
                        ],
                        revoked,
                    })
                } else if let Some(grant) = self.read_deepseek_account_grant().await {
                    Ok(ResolvedHeaders {
                        kind: "account".into(),
                        headers: vec![
                            (ACCOUNT_TOKEN_HEADER.into(), grant.token),
                            ("x-client-platform".into(), client_platform_header().into()),
                            ("x-client-version".into(), HARNESS_VERSION.into()),
                            (
                                "x-deepseek-harness-user-id".into(),
                                self.get_or_create_anonymous_user_id(),
                            ),
                        ],
                        revoked,
                    })
                } else {
                    Err(AuthError::MissingCredential(
                        "请先登录 DeepSeek 账号或配置 DEEPSEEK_API_KEY".into(),
                    ))
                }
            }
            "opencode-go" => {
                let (key, _) = self
                    .resolve_api_key("OPENCODE_API_KEY")
                    .await
                    .ok_or_else(|| AuthError::MissingCredential("请配置 OPENCODE_API_KEY".into()))?;
                Ok(ResolvedHeaders {
                    kind: "api-key".into(),
                    headers: vec![("authorization".into(), format!("Bearer {key}"))],
                    revoked,
                })
            }
            other => {
                if let Some(custom) = self.get_custom_provider(other).await {
                    let key_ref = custom_provider_key_ref(&custom.id);
                    let headers = if let Some((key, _)) = self.resolve_api_key(&key_ref).await {
                        if custom.protocol == "anthropic-messages" {
                            vec![("x-api-key".into(), key)]
                        } else {
                            vec![("authorization".into(), format!("Bearer {key}"))]
                        }
                    } else {
                        vec![]
                    };
                    Ok(ResolvedHeaders {
                        kind: "custom-api-key".into(),
                        headers,
                        revoked,
                    })
                } else {
                    Err(AuthError::InvalidCredential(format!(
                        "Unknown provider: {other}"
                    )))
                }
            }
        }
    }

    /// Resolves DeepSeek tools endpoints (`/v1/tools/{search,fetch,asr,tts}`):
    /// follows `dsh` precedence — signed-in account (`x-dsh-auth-token`) first, then `DEEPSEEK_API_KEY` (`Authorization: Bearer`).
    pub async fn authorize_deepseek_tools(
        &self,
        endpoint_url: &str,
    ) -> Result<Vec<(String, String)>, AuthError> {
        let parsed_endpoint = Url::parse(endpoint_url)
            .map_err(|e| AuthError::OriginMismatch(e.to_string()))?;
        let endpoint_origin = parsed_endpoint.origin().ascii_serialization();
        // Applies to both the signed-in account grant and DEEPSEEK_API_KEY: a
        // caller-supplied endpoint must never receive stored credentials just
        // because the account branch declined to authorize its origin.
        if !endpoint_matches_trusted_origin(&parsed_endpoint, INFERENCE_ORIGIN_DEFAULT) {
            return Err(AuthError::OriginMismatch(format!(
                "Refusing to send stored DeepSeek tool credentials to an untrusted origin: {endpoint_origin}"
            )));
        }
        if let Some(grant) = self.read_deepseek_account_grant().await {
            return Ok(vec![
                (ACCOUNT_TOKEN_HEADER.into(), grant.token),
                ("x-client-platform".into(), client_platform_header().into()),
                ("x-client-version".into(), HARNESS_VERSION.into()),
                (
                    "x-deepseek-harness-user-id".into(),
                    self.get_or_create_anonymous_user_id(),
                ),
            ]);
        }
        if let Some((key, _)) = self.resolve_api_key("DEEPSEEK_API_KEY").await {
            return Ok(vec![
                ("authorization".into(), format!("Bearer {key}")),
                (
                    "x-deepseek-harness-user-id".into(),
                    self.get_or_create_anonymous_user_id(),
                ),
            ]);
        }
        Err(AuthError::MissingCredential(
            "DeepSeek 工具（联网搜索/语音）需要登录 DeepSeek 账号或配置 DEEPSEEK_API_KEY".into(),
        ))
    }
}
