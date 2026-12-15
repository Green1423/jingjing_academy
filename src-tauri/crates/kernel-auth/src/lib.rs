use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use thiserror::Error;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::RwLock;
use tokio_util::sync::CancellationToken;
use url::Url;
use uuid::Uuid;

pub const KEYRING_SERVICE: &str = "com.jingjing.academy";
pub const ACCOUNT_TOKEN_HEADER: &str = "x-dsh-auth-token";
pub const PLATFORM_ORIGIN_DEFAULT: &str = "https://platform.deepseek.com";
pub const INFERENCE_ORIGIN_DEFAULT: &str = "https://api.deepseek.com";
pub const HARNESS_VERSION: &str = "0.1.0";

#[derive(Debug, Error)]
pub enum AuthError {
    #[error("missing credential: {0}")]
    MissingCredential(String),
    #[error("invalid credential: {0}")]
    InvalidCredential(String),
    #[error("oauth flow failed: {0}")]
    OAuthFailed(String),
    #[error("oauth cancelled")]
    OAuthCancelled,
    #[error("origin mismatch: {0}")]
    OriginMismatch(String),
    #[error("network error: {0}")]
    Network(String),
    #[error("storage error: {0}")]
    Storage(String),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeepSeekAccountGrant {
    pub version: u32,
    pub token: String,
    pub issuer: String,
    #[serde(default)]
    pub email: Option<String>,
    #[serde(default)]
    pub display_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomProviderConfig {
    pub id: String,
    pub name: String,
    /// "open-ai-completions" | "anthropic-messages"
    pub protocol: String,
    pub base_url: String,
    #[serde(default)]
    pub models: Vec<String>,
    #[serde(default)]
    pub api_key_configured: bool,
}

pub fn custom_provider_key_ref(id: &str) -> String {
    let clean: String = id
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c.to_ascii_uppercase() } else { '_' })
        .collect();
    format!("CUSTOM_PROVIDER_{clean}_API_KEY")
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthStatusView {
    pub deepseek_account_signed_in: bool,
    pub deepseek_account_email: Option<String>,
    pub deepseek_account_name: Option<String>,
    #[serde(default)]
    pub deepseek_account_source: Option<String>,
    #[serde(default)]
    pub oauth_in_progress: bool,
    pub deepseek_api_key_configured: bool,
    pub deepseek_api_key_source: Option<String>,
    pub opencode_go_configured: bool,
    pub opencode_go_source: Option<String>,
    pub opencode_go_base_url: String,
    pub read_dsh_compat: bool,
    pub storage_backend: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PersistedAuthPrefs {
    #[serde(default = "default_true")]
    read_dsh_compat: bool,
    #[serde(default = "default_opencode_url")]
    opencode_base_url: String,
    #[serde(default)]
    deepseek_account_signed_out: bool,
}

fn default_true() -> bool {
    true
}

fn default_opencode_url() -> String {
    "https://opencode.ai/zen/go/v1".into()
}

impl Default for PersistedAuthPrefs {
    fn default() -> Self {
        Self {
            read_dsh_compat: true,
            opencode_base_url: default_opencode_url(),
            deepseek_account_signed_out: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthStartInfo {
    pub attempt_id: String,
    pub authorize_url: String,
    pub redirect_uri: String,
}

#[derive(Debug, Clone)]
pub struct ResolvedHeaders {
    pub kind: String,
    pub headers: Vec<(String, String)>,
    pub revoked: CancellationToken,
}

#[derive(Debug, Deserialize)]
struct DshCredentialsYaml {
    #[serde(default)]
    refs: HashMap<String, String>,
    #[serde(default)]
    records: HashMap<String, DshCredentialRecordYaml>,
}

#[derive(Debug, Deserialize)]
struct DshCredentialRecordYaml {
    kind: String,
    payload: serde_json::Value,
}

pub fn normalize_api_key(raw: &str) -> Result<String, AuthError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(AuthError::InvalidCredential("API key is empty".into()));
    }
    if !trimmed.bytes().all(|b| (0x21..=0x7E).contains(&b)) {
        return Err(AuthError::InvalidCredential(
            "API key contains illegal whitespace or non-ASCII characters".into(),
        ));
    }
    Ok(trimmed.to_string())
}

pub fn generate_pkce_pair() -> (String, String, String) {
    let mut verifier_bytes = [0u8; 32];
    let mut state_bytes = [0u8; 32];
    rand::rng().fill_bytes(&mut verifier_bytes);
    rand::rng().fill_bytes(&mut state_bytes);
    let verifier = URL_SAFE_NO_PAD.encode(verifier_bytes);
    let state = URL_SAFE_NO_PAD.encode(state_bytes);
    let digest = Sha256::digest(verifier.as_bytes());
    let challenge = URL_SAFE_NO_PAD.encode(digest);
    (verifier, challenge, state)
}

pub fn constant_time_eq(a: &str, b: &str) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.bytes().zip(b.bytes()) {
        diff |= x ^ y;
    }
    diff == 0
}

pub fn client_platform_header() -> &'static str {
    #[cfg(target_os = "macos")]
    {
        "desktop-mac"
    }
    #[cfg(target_os = "windows")]
    {
        "desktop-win"
    }
    #[cfg(target_os = "linux")]
    {
        "desktop-linux"
    }
    #[cfg(any(target_os = "ios", target_os = "android"))]
    {
        "web"
    }
}

/// Isolate the app process from OS / shell system proxy interference (Windows Registry `ProxyEnable`,
/// Clash/v2rayN/PAC scripts, and inherited `HTTP_PROXY`/`HTTPS_PROXY`/`ALL_PROXY` env vars) so
/// WebView2, OAuth loopback callbacks, local ASR/TTS endpoints, DeepSeek API, OpenCode Go, and
/// Edge TTS always work cleanly regardless of whether a system proxy is turned on, off, or broken.
pub fn ensure_loopback_no_proxy() {
    static INIT: std::sync::Once = std::sync::Once::new();
    INIT.call_once(|| {
        for key in [
            "HTTP_PROXY",
            "HTTPS_PROXY",
            "ALL_PROXY",
            "http_proxy",
            "https_proxy",
            "all_proxy",
        ] {
            std::env::remove_var(key);
        }

        const REQUIRED: &[&str] = &[
            "localhost",
            "127.0.0.1",
            "::1",
            "tauri.localhost",
            ".localhost",
        ];

        let existing = std::env::var("NO_PROXY")
            .or_else(|_| std::env::var("no_proxy"))
            .unwrap_or_default();

        let mut parts: Vec<String> = existing
            .split([',', ';'])
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from)
            .collect();

        for host in REQUIRED {
            if !parts.iter().any(|p| p.eq_ignore_ascii_case(host)) {
                parts.push((*host).to_string());
            }
        }

        let merged = parts.join(",");
        std::env::set_var("NO_PROXY", &merged);
        std::env::set_var("no_proxy", &merged);

        // Also guarantee WebView2 ignores Windows system proxy / PAC auto-detect at launch.
        let existing_wv2 = std::env::var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").unwrap_or_default();
        if !existing_wv2.contains("--no-proxy-server") {
            let updated = if existing_wv2.trim().is_empty() {
                "--no-proxy-server".to_string()
            } else {
                format!("{existing_wv2} --no-proxy-server")
            };
            std::env::set_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", updated);
        }
    });
}

/// Build a direct-connect `reqwest::Client` that strictly ignores Windows/macOS system proxy
/// settings and inherited proxy env vars (`no_proxy()`). An explicit opt-in `JINGJING_PROXY`
/// env var is still respected if an advanced user intentionally configures one.
pub fn build_http_client(
    follow_redirects: bool,
    timeout: Option<std::time::Duration>,
) -> reqwest::Client {
    ensure_loopback_no_proxy();

    let configure = |mut b: reqwest::ClientBuilder| {
        b = b
            .no_proxy()
            .connect_timeout(std::time::Duration::from_secs(20))
            .tcp_keepalive(std::time::Duration::from_secs(30));
        if !follow_redirects {
            b = b.redirect(reqwest::redirect::Policy::none());
        }
        if let Some(t) = timeout {
            b = b.timeout(t);
        }
        b
    };

    if let Ok(explicit_proxy) = std::env::var("JINGJING_PROXY") {
        let trimmed = explicit_proxy.trim();
        if !trimmed.is_empty() {
            if let Ok(proxy) = reqwest::Proxy::all(trimmed) {
                let proxy = proxy.no_proxy(reqwest::NoProxy::from_string(
                    "localhost,127.0.0.1,::1,tauri.localhost,.localhost",
                ));
                if let Ok(client) = configure(reqwest::Client::builder()).proxy(proxy).build() {
                    return client;
                }
            }
        }
    }

    configure(reqwest::Client::builder())
        .build()
        .unwrap_or_else(|_| reqwest::Client::new())
}

pub struct CredentialManager {
    app_data_dir: PathBuf,
    read_dsh_compat: Arc<RwLock<bool>>,
    deepseek_account_signed_out: Arc<RwLock<bool>>,
    opencode_base_url: Arc<RwLock<String>>,
    custom_providers: Arc<RwLock<Vec<CustomProviderConfig>>>,
    revoked_token: Arc<RwLock<CancellationToken>>,
    active_oauth_cancel: Arc<RwLock<Option<CancellationToken>>>,
    memory_cache: Arc<RwLock<HashMap<String, String>>>,
    http: reqwest::Client,
}

impl CredentialManager {
    pub fn new(app_data_dir: PathBuf) -> Self {
        let http = build_http_client(false, Some(std::time::Duration::from_secs(30)));
        let custom_path = app_data_dir.join("custom_providers.json");
        let loaded_custom: Vec<CustomProviderConfig> = std::fs::read_to_string(&custom_path)
            .ok()
            .and_then(|raw| serde_json::from_str(&raw).ok())
            .unwrap_or_default();
        let prefs_path = app_data_dir.join("auth_prefs.json");
        let prefs: PersistedAuthPrefs = std::fs::read_to_string(&prefs_path)
            .ok()
            .and_then(|raw| serde_json::from_str(&raw).ok())
            .unwrap_or_default();

        Self {
            app_data_dir,
            read_dsh_compat: Arc::new(RwLock::new(prefs.read_dsh_compat)),
            deepseek_account_signed_out: Arc::new(RwLock::new(prefs.deepseek_account_signed_out)),
            opencode_base_url: Arc::new(RwLock::new(prefs.opencode_base_url)),
            custom_providers: Arc::new(RwLock::new(loaded_custom)),
            revoked_token: Arc::new(RwLock::new(CancellationToken::new())),
            active_oauth_cancel: Arc::new(RwLock::new(None)),
            memory_cache: Arc::new(RwLock::new(HashMap::new())),
            http,
        }
    }

    async fn save_prefs(&self) {
        let prefs = PersistedAuthPrefs {
            read_dsh_compat: *self.read_dsh_compat.read().await,
            opencode_base_url: self.opencode_base_url.read().await.clone(),
            deepseek_account_signed_out: *self.deepseek_account_signed_out.read().await,
        };
        let _ = std::fs::create_dir_all(&self.app_data_dir);
        if let Ok(json_str) = serde_json::to_string_pretty(&prefs) {
            let _ = std::fs::write(self.app_data_dir.join("auth_prefs.json"), json_str);
        }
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

    pub async fn set_read_dsh_compat(&self, enabled: bool) {
        *self.read_dsh_compat.write().await = enabled;
        if enabled {
            // Re-enabling ~/.dsh compat explicitly allows re-reading ~/.dsh grant
            *self.deepseek_account_signed_out.write().await = false;
        }
        self.save_prefs().await;
    }

    pub async fn set_opencode_base_url(&self, base_url: String) {
        let trimmed = base_url.trim().trim_end_matches('/').to_string();
        if !trimmed.is_empty() {
            *self.opencode_base_url.write().await = trimmed;
            self.save_prefs().await;
        }
    }

    pub async fn opencode_base_url(&self) -> String {
        self.opencode_base_url.read().await.clone()
    }

    fn fallback_secrets_path(&self) -> PathBuf {
        self.app_data_dir.join(".secrets.json")
    }

    fn dsh_credentials_path() -> Option<PathBuf> {
        if let Ok(home) = std::env::var("DSH_HOME") {
            let trimmed = home.trim();
            if !trimmed.is_empty() {
                return Some(PathBuf::from(trimmed).join(".credentials.yaml"));
            }
        }
        dirs::home_dir().map(|h| h.join(".dsh").join(".credentials.yaml"))
    }

    fn read_dsh_yaml(&self) -> Option<DshCredentialsYaml> {
        let path = Self::dsh_credentials_path()?;
        let raw = std::fs::read_to_string(path).ok()?;
        serde_yaml::from_str::<DshCredentialsYaml>(&raw).ok()
    }

    pub fn get_or_create_anonymous_user_id(&self) -> String {
        let path = self.app_data_dir.join(".anonymous-user-id");
        if let Ok(existing) = std::fs::read_to_string(&path) {
            let trimmed = existing.trim();
            if !trimmed.is_empty() {
                return trimmed.to_string();
            }
        }
        let id = Uuid::new_v4().to_string();
        let _ = std::fs::create_dir_all(&self.app_data_dir);
        let _ = std::fs::write(&path, format!("{id}\n"));
        id
    }

    pub async fn get_or_create_device_id(&self) -> String {
        if let Some(existing) = self.read_secret("deepseek_device_id").await {
            if !existing.trim().is_empty() {
                return existing;
            }
        }
        let id = Uuid::new_v4().to_string();
        let _ = self.write_secret("deepseek_device_id", &id).await;
        id
    }

    async fn read_secret(&self, key: &str) -> Option<String> {
        if let Some(val) = self.memory_cache.read().await.get(key) {
            return Some(val.clone());
        }

        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        {
            if let Ok(entry) = keyring::Entry::new(KEYRING_SERVICE, key) {
                if let Ok(val) = entry.get_password() {
                    if !val.is_empty() {
                        self.memory_cache
                            .write()
                            .await
                            .insert(key.to_string(), val.clone());
                        return Some(val);
                    }
                }
            }
        }

        // Local encrypted-dir fallback when keyring daemon is unavailable (e.g. headless Linux / mobile)
        if let Ok(raw) = std::fs::read_to_string(self.fallback_secrets_path()) {
            if let Ok(map) = serde_json::from_str::<HashMap<String, String>>(&raw) {
                if let Some(val) = map.get(key) {
                    if !val.is_empty() {
                        self.memory_cache
                            .write()
                            .await
                            .insert(key.to_string(), val.clone());
                        return Some(val.clone());
                    }
                }
            }
        }
        None
    }

    async fn write_secret(&self, key: &str, value: &str) -> Result<(), AuthError> {
        self.memory_cache
            .write()
            .await
            .insert(key.to_string(), value.to_string());

        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        {
            if let Ok(entry) = keyring::Entry::new(KEYRING_SERVICE, key) {
                if entry.set_password(value).is_ok() {
                    // Never leave an older plaintext copy behind after a successful
                    // keyring write: if the keyring later becomes unavailable, the
                    // stale fallback file would otherwise silently win.
                    self.prune_fallback_secret(key);
                    return Ok(());
                }
            }
        }

        let path = self.fallback_secrets_path();
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| AuthError::Storage(e.to_string()))?;
        }
        let mut map: HashMap<String, String> = std::fs::read_to_string(&path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();
        map.insert(key.to_string(), value.to_string());
        let serialized =
            serde_json::to_string_pretty(&map).map_err(|e| AuthError::Storage(e.to_string()))?;
        std::fs::write(&path, serialized).map_err(|e| AuthError::Storage(e.to_string()))?;
        Ok(())
    }

    fn prune_fallback_secret(&self, key: &str) {
        let path = self.fallback_secrets_path();
        let Ok(raw) = std::fs::read_to_string(&path) else {
            return;
        };
        let Ok(mut map) = serde_json::from_str::<HashMap<String, String>>(&raw) else {
            return;
        };
        if map.remove(key).is_some() {
            if let Ok(serialized) = serde_json::to_string_pretty(&map) {
                let _ = std::fs::write(&path, serialized);
            }
        }
    }

    async fn delete_secret(&self, key: &str) {
        self.memory_cache.write().await.remove(key);

        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        {
            if let Ok(entry) = keyring::Entry::new(KEYRING_SERVICE, key) {
                let _ = entry.delete_credential();
            }
        }

        let path = self.fallback_secrets_path();
        if let Ok(raw) = std::fs::read_to_string(&path) {
            if let Ok(mut map) = serde_json::from_str::<HashMap<String, String>>(&raw) {
                map.remove(key);
                if let Ok(serialized) = serde_json::to_string_pretty(&map) {
                    let _ = std::fs::write(&path, serialized);
                }
            }
        }
    }

    pub async fn set_api_key(&self, ref_name: &str, raw_key: &str) -> Result<(), AuthError> {
        let normalized = normalize_api_key(raw_key)?;
        self.write_secret(ref_name, &normalized).await
    }

    pub async fn clear_api_key(&self, ref_name: &str) {
        self.delete_secret(ref_name).await;
    }

    pub async fn resolve_api_key(&self, ref_name: &str) -> Option<(String, String)> {
        // 1. OS Keychain / App secret store
        if let Some(val) = self.read_secret(ref_name).await {
            if let Ok(k) = normalize_api_key(&val) {
                return Some((k, "keychain".into()));
            }
        }
        // 2. Optional read-only compatibility with ~/.dsh/.credentials.yaml
        if *self.read_dsh_compat.read().await {
            if let Some(yaml) = self.read_dsh_yaml() {
                if let Some(val) = yaml.refs.get(ref_name) {
                    if let Ok(k) = normalize_api_key(val) {
                        return Some((k, "dsh-compat".into()));
                    }
                }
            }
        }
        // 3. Process environment variable
        if let Ok(val) = std::env::var(ref_name) {
            if let Ok(k) = normalize_api_key(&val) {
                return Some((k, "env".into()));
            }
        }
        None
    }

    pub async fn read_deepseek_account_grant_with_source(
        &self,
    ) -> Option<(DeepSeekAccountGrant, String)> {
        // 1. App Keychain
        if let Some(raw) = self.read_secret("deepseek_account_grant").await {
            if let Ok(grant) = serde_json::from_str::<DeepSeekAccountGrant>(&raw) {
                return Some((grant, "keychain".into()));
            }
        }
        // 2. Optional read-only compatibility with ~/.dsh/.credentials.yaml
        //    Respect explicit sign-out so "退出登录" truly signs out!
        if *self.read_dsh_compat.read().await && !*self.deepseek_account_signed_out.read().await {
            if let Some(yaml) = self.read_dsh_yaml() {
                if let Some(rec) = yaml.records.get("deepseek-account-platform/default") {
                    if rec.kind == "grant" {
                        if let Ok(grant) =
                            serde_json::from_value::<DeepSeekAccountGrant>(rec.payload.clone())
                        {
                            return Some((grant, "dsh-compat".into()));
                        }
                    }
                }
            }
        }
        None
    }

    pub async fn read_deepseek_account_grant(&self) -> Option<DeepSeekAccountGrant> {
        self.read_deepseek_account_grant_with_source()
            .await
            .map(|(g, _)| g)
    }

    pub async fn status(&self) -> AuthStatusView {
        let grant_with_src = self.read_deepseek_account_grant_with_source().await;
        let ds_key = self.resolve_api_key("DEEPSEEK_API_KEY").await;
        let oc_key = self.resolve_api_key("OPENCODE_API_KEY").await;
        let oauth_in_progress = self.active_oauth_cancel.read().await.is_some();

        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        let backend = "OS Keychain".to_string();
        #[cfg(any(target_os = "android", target_os = "ios"))]
        let backend = "Mobile Secure Store".to_string();

        AuthStatusView {
            deepseek_account_signed_in: grant_with_src.is_some(),
            deepseek_account_email: grant_with_src.as_ref().and_then(|(g, _)| g.email.clone()),
            deepseek_account_name: grant_with_src
                .as_ref()
                .and_then(|(g, _)| g.display_name.clone()),
            deepseek_account_source: grant_with_src.map(|(_, s)| s),
            oauth_in_progress,
            deepseek_api_key_configured: ds_key.is_some(),
            deepseek_api_key_source: ds_key.map(|(_, s)| s),
            opencode_go_configured: oc_key.is_some(),
            opencode_go_source: oc_key.map(|(_, s)| s),
            opencode_go_base_url: self.opencode_base_url().await,
            read_dsh_compat: *self.read_dsh_compat.read().await,
            storage_backend: backend,
        }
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

    /// Starts the exact DeepSeek OAuth2 PKCE loopback sign-in flow from `dsh`.
    /// Returns the authorize URL immediately while a background task awaits `/oauth/callback`
    /// and completes `/auth-api/v0/dsh/auth_exchange`.
    pub async fn start_deepseek_oauth(
        self: &Arc<Self>,
    ) -> Result<(AuthStartInfo, tokio::sync::oneshot::Receiver<Result<DeepSeekAccountGrant, AuthError>>), AuthError> {
        // Cancel any previous attempt
        if let Some(prev) = self.active_oauth_cancel.write().await.take() {
            prev.cancel();
        }
        let cancel = CancellationToken::new();
        *self.active_oauth_cancel.write().await = Some(cancel.clone());

        let listener = TcpListener::bind("127.0.0.1:0")
            .await
            .map_err(|e| AuthError::OAuthFailed(format!("Failed to bind loopback port: {e}")))?;
        let port = listener
            .local_addr()
            .map_err(|e| AuthError::OAuthFailed(e.to_string()))?
            .port();
        let redirect_uri = format!("http://127.0.0.1:{port}/oauth/callback");

        let (verifier, challenge, state) = generate_pkce_pair();
        let init_url = format!("{PLATFORM_ORIGIN_DEFAULT}/auth-api/v0/dsh/auth_init");

        let resp = self
            .http
            .post(&init_url)
            .header("x-client-platform", client_platform_header())
            .header("x-client-version", HARNESS_VERSION)
            .header("x-client-locale", "zh_CN")
            .json(&serde_json::json!({
                "code_challenge": challenge,
                "code_challenge_method": "S256",
                "state": state,
                "redirect_uri": redirect_uri,
                "locale": "zh_CN",
                "login_source": "desktop"
            }))
            .send()
            .await
            .map_err(|e| AuthError::Network(e.to_string()))?;

        let body: serde_json::Value = resp
            .json()
            .await
            .map_err(|e| AuthError::OAuthFailed(format!("Invalid auth_init JSON: {e}")))?;

        let biz_data = body
            .get("data")
            .and_then(|d| d.get("biz_data"))
            .ok_or_else(|| AuthError::OAuthFailed(format!("Unexpected auth_init response: {body}")))?;

        let authorize_url = biz_data
            .get("authorize_url")
            .and_then(|v| v.as_str())
            .ok_or_else(|| AuthError::OAuthFailed("Missing authorize_url".into()))?
            .to_string();
        let authorize_id = biz_data
            .get("authorize_id")
            .and_then(|v| v.as_str())
            .unwrap_or_default()
            .to_string();

        // Validate authorize_url strictly points to platform.deepseek.com/dsh/authorize
        let parsed_auth = Url::parse(&authorize_url)
            .map_err(|e| AuthError::OAuthFailed(format!("Invalid authorize_url: {e}")))?;
        if parsed_auth.origin().ascii_serialization() != PLATFORM_ORIGIN_DEFAULT
            || parsed_auth.path() != "/dsh/authorize"
        {
            return Err(AuthError::OriginMismatch(format!(
                "Untrusted authorize_url: {authorize_url}"
            )));
        }

        let attempt_id = Uuid::new_v4().to_string();
        let info = AuthStartInfo {
            attempt_id,
            authorize_url,
            redirect_uri: redirect_uri.clone(),
        };

        let (tx, rx) = tokio::sync::oneshot::channel();
        let manager = Arc::clone(self);

        tokio::spawn(async move {
            let outcome = manager
                .wait_and_exchange_oauth(
                    listener,
                    state,
                    verifier,
                    redirect_uri,
                    authorize_id,
                    cancel,
                )
                .await;
            *manager.active_oauth_cancel.write().await = None;
            let _ = tx.send(outcome);
        });

        Ok((info, rx))
    }

    async fn wait_and_exchange_oauth(
        &self,
        listener: TcpListener,
        expected_state: String,
        verifier: String,
        redirect_uri: String,
        authorize_id: String,
        cancel: CancellationToken,
    ) -> Result<DeepSeekAccountGrant, AuthError> {
        let timeout = tokio::time::sleep(std::time::Duration::from_secs(600));
        tokio::pin!(timeout);

        let (mut socket, _) = tokio::select! {
            _ = cancel.cancelled() => {
                self.fire_auth_cancel(&authorize_id, &verifier).await;
                return Err(AuthError::OAuthCancelled);
            }
            _ = &mut timeout => {
                self.fire_auth_cancel(&authorize_id, &verifier).await;
                return Err(AuthError::OAuthFailed("登录超时（10分钟）".into()));
            }
            accepted = listener.accept() => {
                accepted.map_err(|e| AuthError::OAuthFailed(e.to_string()))?
            }
        };

        let mut buf = vec![0u8; 4096];
        let n = socket
            .read(&mut buf)
            .await
            .map_err(|e| AuthError::OAuthFailed(e.to_string()))?;
        let req_str = String::from_utf8_lossy(&buf[..n]);
        let first_line = req_str.lines().next().unwrap_or_default();
        let path_part = first_line.split_whitespace().nth(1).unwrap_or("/");
        let full_url = Url::parse(&format!("http://127.0.0.1{path_part}"))
            .map_err(|e| AuthError::OAuthFailed(e.to_string()))?;

        if full_url.path() != "/oauth/callback" {
            let _ = socket
                .write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n")
                .await;
            return Err(AuthError::OAuthFailed("Unexpected callback path".into()));
        }

        let mut code = None;
        let mut state = None;
        for (k, v) in full_url.query_pairs() {
            match k.as_ref() {
                "code" => code = Some(v.into_owned()),
                "state" => state = Some(v.into_owned()),
                _ => {}
            }
        }

        let (Some(code), Some(state)) = (code, state) else {
            let _ = socket
                .write_all(b"HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\n\r\n")
                .await;
            return Err(AuthError::OAuthFailed("Missing code or state".into()));
        };

        if !constant_time_eq(&state, &expected_state) {
            let _ = socket
                .write_all(b"HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\n\r\n")
                .await;
            return Err(AuthError::OAuthFailed("OAuth state mismatch".into()));
        }

        // Exchange code for token
        let device_id = self.get_or_create_device_id().await;
        let exchange_url = format!("{PLATFORM_ORIGIN_DEFAULT}/auth-api/v0/dsh/auth_exchange");
        let resp = self
            .http
            .post(&exchange_url)
            .header("x-client-platform", client_platform_header())
            .header("x-client-version", HARNESS_VERSION)
            .json(&serde_json::json!({
                "code": code,
                "code_verifier": verifier,
                "redirect_uri": redirect_uri,
                "device_id": device_id,
                "device_model": format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH),
                "os_version": std::env::consts::OS
            }))
            .send()
            .await
            .map_err(|e| AuthError::Network(e.to_string()))?;

        let body: serde_json::Value = resp
            .json()
            .await
            .map_err(|e| AuthError::OAuthFailed(e.to_string()))?;

        let biz = body
            .get("data")
            .and_then(|d| d.get("biz_data"))
            .ok_or_else(|| AuthError::OAuthFailed(format!("Exchange failed: {body}")))?;

        let token = biz
            .get("token")
            .and_then(|v| v.as_str())
            .ok_or_else(|| AuthError::OAuthFailed("Missing token in exchange response".into()))?
            .to_string();

        let authorized_url = biz
            .get("authorized_url")
            .and_then(|v| v.as_str())
            .map(|u| format!("{u}?login_source=desktop"));

        let email = biz
            .get("user")
            .and_then(|u| u.get("email"))
            .and_then(|v| v.as_str())
            .map(String::from);
        let display_name = biz
            .get("user")
            .and_then(|u| u.get("id_profile"))
            .and_then(|p| p.get("name"))
            .and_then(|v| v.as_str())
            .map(String::from);

        let grant = DeepSeekAccountGrant {
            version: 1,
            token,
            issuer: PLATFORM_ORIGIN_DEFAULT.into(),
            email,
            display_name,
        };

        let serialized = serde_json::to_string(&grant)
            .map_err(|e| AuthError::Storage(e.to_string()))?;
        self.write_secret("deepseek_account_grant", &serialized).await?;
        *self.deepseek_account_signed_out.write().await = false;
        self.save_prefs().await;

        // Redirect browser to DeepSeek authorized confirmation page or show clean success page
        if let Some(redir) = authorized_url {
            let reply = format!(
                "HTTP/1.1 302 Found\r\nLocation: {redir}\r\nContent-Length: 0\r\n\r\n"
            );
            let _ = socket.write_all(reply.as_bytes()).await;
        } else {
            let html = "<!doctype html><html><body style='font-family:sans-serif;text-align:center;padding:48px'><h2>鲸鲸大学堂 · 登录成功</h2><p>可以关闭此页面返回应用。</p></body></html>";
            let reply = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\n\r\n{}",
                html.len(),
                html
            );
            let _ = socket.write_all(reply.as_bytes()).await;
        }

        Ok(grant)
    }

    async fn fire_auth_cancel(&self, authorize_id: &str, verifier: &str) {
        if authorize_id.is_empty() {
            return;
        }
        let url = format!("{PLATFORM_ORIGIN_DEFAULT}/auth-api/v0/dsh/auth_cancel");
        let _ = self
            .http
            .post(&url)
            .json(&serde_json::json!({
                "authorize_id": authorize_id,
                "code_verifier": verifier
            }))
            .send()
            .await;
    }

    pub async fn cancel_active_oauth(&self) {
        if let Some(c) = self.active_oauth_cancel.write().await.take() {
            c.cancel();
        }
    }

    pub async fn sign_out_deepseek_account(&self) {
        self.cancel_active_oauth().await;
        let existing = self.read_deepseek_account_grant_with_source().await;
        self.delete_secret("deepseek_account_grant").await;
        // Persist explicit sign-out so ~/.dsh compat doesn't silently re-authenticate on next status()
        *self.deepseek_account_signed_out.write().await = true;
        self.save_prefs().await;

        // Abort all in-flight account requests immediately
        let mut guard = self.revoked_token.write().await;
        guard.cancel();
        *guard = CancellationToken::new();
        drop(guard);

        // Best-effort remote logout ONLY for app-owned keychain grant (don't invalidate user's CLI ~/.dsh token!)
        if let Some((grant, src)) = existing {
            if src == "keychain" {
                let http = self.http.clone();
                tokio::spawn(async move {
                    let url = format!("{PLATFORM_ORIGIN_DEFAULT}/auth-api/v0/users/logout");
                    let mut delay_ms = 1000u64;
                    for _ in 0..3 {
                        let res = http
                            .post(&url)
                            .header(ACCOUNT_TOKEN_HEADER, &grant.token)
                            .send()
                            .await;
                        if let Ok(r) = res {
                            if r.status().is_success() || r.status().as_u16() == 401 {
                                break;
                            }
                        }
                        tokio::time::sleep(std::time::Duration::from_millis(delay_ms)).await;
                        delay_ms *= 2;
                    }
                });
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pkce_challenge_matches_sha256_base64url() {
        let (v, c, s) = generate_pkce_pair();
        assert_eq!(v.len(), 43);
        assert_eq!(s.len(), 43);
        let expected = URL_SAFE_NO_PAD.encode(Sha256::digest(v.as_bytes()));
        assert_eq!(c, expected);
    }

    #[test]
    fn api_key_validation_rejects_bad_chars() {
        assert_eq!(normalize_api_key("  sk-abc123  ").unwrap(), "sk-abc123");
        assert!(normalize_api_key("").is_err());
        assert!(normalize_api_key("sk-abc 123").is_err());
    }

    #[test]
    fn constant_time_compare_works() {
        assert!(constant_time_eq("abc123", "abc123"));
        assert!(!constant_time_eq("abc123", "abc124"));
        assert!(!constant_time_eq("abc", "abcd"));
    }

    #[test]
    fn loopback_no_proxy_and_client_build_work() {
        ensure_loopback_no_proxy();
        let np = std::env::var("NO_PROXY").unwrap_or_default();
        assert!(np.contains("localhost"));
        assert!(np.contains("127.0.0.1"));
        assert!(np.contains("tauri.localhost"));
        let _client = build_http_client(false, Some(std::time::Duration::from_secs(10)));
    }

    #[tokio::test]
    async fn stored_credentials_are_bound_to_provider_origin() {
        let tmp = std::env::temp_dir().join(format!("jj_auth_origin_{}", uuid::Uuid::new_v4()));
        let manager = CredentialManager::new(tmp.clone());

        // Arbitrary hosts must be refused before any credential lookup/header build.
        let res = manager
            .authorize_provider("deepseek-official", "https://evil.example/v1")
            .await;
        assert!(matches!(res, Err(AuthError::OriginMismatch(_))));

        // The legitimate origin must pass the origin gate. (What happens next depends
        // on whether this machine has a key/DSH credentials, so don't assert a specific
        // error variant here.)
        let res = manager
            .authorize_provider("deepseek-official", "https://api.deepseek.com/anthropic")
            .await;
        assert!(!matches!(res, Err(AuthError::OriginMismatch(_))));

        let _ = std::fs::remove_dir_all(tmp);
    }
}
