use url::Url;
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

impl CredentialManager {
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
        let trimmed_url = cfg.base_url.trim().trim_end_matches('/').to_string();
        if trimmed_url.is_empty() {
            return Err(AuthError::InvalidCredential("Base URL 不能为空".into()));
        }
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

        if let Some(raw_key) = api_key {
            if !raw_key.trim().is_empty() {
                let key_ref = custom_provider_key_ref(&cfg.id);
                self.set_api_key(&key_ref, &raw_key).await?;
            }
        }

        {
            let mut guard = self.custom_providers.write().await;
            if let Some(existing) = guard.iter_mut().find(|p| p.id == cfg.id) {
                *existing = cfg;
            } else {
                guard.push(cfg);
            }
            let path = self.app_data_dir.join("custom_providers.json");
            let _ = std::fs::create_dir_all(&self.app_data_dir);
            if let Ok(json_str) = serde_json::to_string_pretty(&*guard) {
                let _ = std::fs::write(path, json_str);
            }
        }
        Ok(self.list_custom_providers().await)
    }

    pub async fn delete_custom_provider(
        &self,
        id: &str,
    ) -> Result<Vec<CustomProviderConfig>, AuthError> {
        {
            let mut guard = self.custom_providers.write().await;
            guard.retain(|p| p.id != id);
            let path = self.app_data_dir.join("custom_providers.json");
            if let Ok(json_str) = serde_json::to_string_pretty(&*guard) {
                let _ = std::fs::write(path, json_str);
            }
        }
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
                endpoint_origin == INFERENCE_ORIGIN_DEFAULT
                    || endpoint_origin.starts_with("http://127.0.0.1")
            }
            "deepseek-official" => {
                let env_origin = std::env::var("DEEPSEEK_BASE_URL")
                    .ok()
                    .filter(|s| !s.trim().is_empty())
                    .and_then(|base| Url::parse(base.trim()).ok())
                    .map(|u| u.origin().ascii_serialization());
                endpoint_origin == INFERENCE_ORIGIN_DEFAULT
                    || endpoint_origin.starts_with("http://127.0.0.1")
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
                    headers: vec![
                        ("authorization".into(), format!("Bearer {key}")),
                        ("x-api-key".into(), key),
                    ],
                    revoked,
                })
            }
            other => {
                if let Some(custom) = self.get_custom_provider(other).await {
                    let key_ref = custom_provider_key_ref(&custom.id);
                    let headers = if let Some((key, _)) = self.resolve_api_key(&key_ref).await {
                        vec![
                            ("authorization".into(), format!("Bearer {key}")),
                            ("x-api-key".into(), key),
                        ]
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
        if let Some(grant) = self.read_deepseek_account_grant().await {
            let parsed = Url::parse(endpoint_url)
                .map_err(|e| AuthError::OriginMismatch(e.to_string()))?;
            let origin = parsed.origin().ascii_serialization();
            if origin == INFERENCE_ORIGIN_DEFAULT || origin.starts_with("http://127.0.0.1") {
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
