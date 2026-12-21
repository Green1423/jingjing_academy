use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::Arc;

use tokio::sync::RwLock;
use tokio_util::sync::CancellationToken;

use crate::http::build_http_client;
use crate::types::{AuthStatusView, CustomProviderConfig, PersistedAuthPrefs};

pub struct CredentialManager {
    pub(crate) app_data_dir: PathBuf,
    pub(crate) read_dsh_compat: Arc<RwLock<bool>>,
    pub(crate) deepseek_account_signed_out: Arc<RwLock<bool>>,
    pub(crate) opencode_base_url: Arc<RwLock<String>>,
    pub(crate) custom_providers: Arc<RwLock<Vec<CustomProviderConfig>>>,
    pub(crate) custom_providers_mutation_gate: tokio::sync::Mutex<()>,
    pub(crate) revoked_token: Arc<RwLock<CancellationToken>>,
    pub(crate) active_oauth_cancel: Arc<RwLock<Option<CancellationToken>>>,
    pub(crate) memory_cache: Arc<RwLock<HashMap<String, String>>>,
    pub(crate) cleared_api_key_refs: Arc<RwLock<HashSet<String>>>,
    pub(crate) http: reqwest::Client,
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
            custom_providers_mutation_gate: tokio::sync::Mutex::new(()),
            revoked_token: Arc::new(RwLock::new(CancellationToken::new())),
            active_oauth_cancel: Arc::new(RwLock::new(None)),
            memory_cache: Arc::new(RwLock::new(HashMap::new())),
            cleared_api_key_refs: Arc::new(RwLock::new(prefs.cleared_api_key_refs)),
            http,
        }
    }

    pub(crate) async fn save_prefs(&self) {
        let cleared_api_key_refs = self.cleared_api_key_refs.read().await.clone();
        let prefs = PersistedAuthPrefs {
            read_dsh_compat: *self.read_dsh_compat.read().await,
            opencode_base_url: self.opencode_base_url.read().await.clone(),
            deepseek_account_signed_out: *self.deepseek_account_signed_out.read().await,
            cleared_api_key_refs,
        };
        let _ = std::fs::create_dir_all(&self.app_data_dir);
        if let Ok(json_str) = serde_json::to_string_pretty(&prefs) {
            let _ = std::fs::write(self.app_data_dir.join("auth_prefs.json"), json_str);
        }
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
}
