use std::collections::HashMap;
use std::path::PathBuf;

use crate::manager::CredentialManager;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use crate::types::KEYRING_SERVICE;
use crate::types::{AuthError, DeepSeekAccountGrant, DshCredentialsYaml};

/// Parse the DSH-compatible account record. Invalid or unsupported records are ignored so
/// they cannot masquerade as a signed-in account.
pub(crate) fn parse_dsh_grant(
    record: &crate::types::DshCredentialRecordYaml,
) -> Option<DeepSeekAccountGrant> {
    if record.kind != "grant" {
        return None;
    }
    let grant = serde_json::from_value::<DeepSeekAccountGrant>(record.payload.clone()).ok()?;
    grant.is_supported_dsh_grant().then_some(grant)
}

/// Look up the account grant in the DSH-compatible YAML and ignore unsupported records.
pub(crate) fn dsh_compat_grant(yaml: &DshCredentialsYaml) -> Option<DeepSeekAccountGrant> {
    let record = yaml.records.get("deepseek-account-platform/default")?;
    parse_dsh_grant(record)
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

impl CredentialManager {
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

    pub(crate) async fn read_secret(&self, key: &str) -> Option<String> {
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

    pub(crate) async fn write_secret(&self, key: &str, value: &str) -> Result<(), AuthError> {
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

    pub(crate) async fn delete_secret(&self, key: &str) {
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
                if let Some(grant) = dsh_compat_grant(&yaml) {
                    return Some((grant, "dsh-compat".into()));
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
}
