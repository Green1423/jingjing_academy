use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use thiserror::Error;
use tokio_util::sync::CancellationToken;

pub const KEYRING_SERVICE: &str = "com.jingjing.academy";
pub const ACCOUNT_TOKEN_HEADER: &str = "x-dsh-auth-token";
pub const PLATFORM_ORIGIN_DEFAULT: &str = "https://platform.deepseek.com";
pub const INFERENCE_ORIGIN_DEFAULT: &str = "https://api.deepseek.com";
pub const HARNESS_VERSION: &str = env!("CARGO_PKG_VERSION");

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

impl DeepSeekAccountGrant {
    /// DSH-compatible grants must be version 1 and carry a non-empty issuer.
    pub(crate) fn is_supported_dsh_grant(&self) -> bool {
        self.version == 1 && !self.issuer.trim().is_empty()
    }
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
pub(crate) struct PersistedAuthPrefs {
    #[serde(default = "default_true")]
    pub(crate) read_dsh_compat: bool,
    #[serde(default = "default_opencode_url")]
    pub(crate) opencode_base_url: String,
    #[serde(default)]
    pub(crate) deepseek_account_signed_out: bool,
    /// API-key refs explicitly cleared by the user. External read-only
    /// sources (~/.dsh and process env) are never edited, but a cleared ref
    /// must stay ignored across restarts until a new key is saved.
    #[serde(default)]
    pub(crate) cleared_api_key_refs: std::collections::HashSet<String>,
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
            cleared_api_key_refs: std::collections::HashSet::new(),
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
pub(crate) struct DshCredentialsYaml {
    #[serde(default)]
    pub(crate) refs: HashMap<String, String>,
    #[serde(default)]
    pub(crate) records: HashMap<String, DshCredentialRecordYaml>,
}

#[derive(Debug, Deserialize)]
pub(crate) struct DshCredentialRecordYaml {
    pub(crate) kind: String,
    pub(crate) payload: serde_json::Value,
}
