use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use crate::manager::CredentialManager;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use crate::types::KEYRING_SERVICE;
use crate::types::{AuthError, DeepSeekAccountGrant, DshCredentialsYaml};

/// Serializes fallback secret read-modify-write cycles within the process so
/// concurrent API-key updates cannot drop each other's entries.
static FALLBACK_SECRETS_LOCK: Mutex<()> = Mutex::new(());

fn fallback_secrets_guard() -> std::sync::MutexGuard<'static, ()> {
    FALLBACK_SECRETS_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Replace `.secrets.json` atomically: write a fresh temp file in the same
/// directory, fsync it, then rename over the destination. On Unix the temp file
/// is created with mode 0600. Windows rename replaces the existing file.
fn write_fallback_secrets_atomic(path: &Path, contents: &[u8]) -> std::io::Result<()> {
    use std::io::Write;

    let parent = path.parent().unwrap_or_else(|| Path::new("."));
    std::fs::create_dir_all(parent)?;
    let tmp_path = parent.join(format!(".secrets-{}.tmp", uuid::Uuid::new_v4()));
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let result = (|| -> std::io::Result<()> {
        let mut file = options.open(&tmp_path)?;
        file.write_all(contents)?;
        file.sync_all()?;
        drop(file);
        std::fs::rename(&tmp_path, path)
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(&tmp_path);
    }
    result
}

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

    /// Locked read-modify-write of the plaintext fallback store. `None` removes the
    /// key (and leaves the file untouched when it was not present).
    ///
    /// Only a missing store (`NotFound`) is treated as empty. Any other read
    /// error or JSON corruption is returned as `AuthError::Storage` and leaves
    /// the existing file untouched, so writing one key can never replace a
    /// damaged store containing other secrets.
    pub(crate) fn update_fallback_secret(
        &self,
        key: &str,
        value: Option<&str>,
    ) -> Result<(), AuthError> {
        self.update_fallback_secret_inner(key, value).map(|_| ())
    }

    /// Returns whether the fallback map was actually changed. A missing key on
    /// delete returns `false` without creating or rewriting the file.
    fn update_fallback_secret_inner(
        &self,
        key: &str,
        value: Option<&str>,
    ) -> Result<bool, AuthError> {
        let _guard = fallback_secrets_guard();
        let path = self.fallback_secrets_path();
        let mut map: HashMap<String, String> = match std::fs::read_to_string(&path) {
            Ok(raw) => serde_json::from_str::<HashMap<String, String>>(&raw).map_err(|e| {
                AuthError::Storage(format!("failed to parse fallback secret store: {e}"))
            })?,
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => HashMap::new(),
            Err(err) => {
                return Err(AuthError::Storage(format!(
                    "failed to read fallback secret store: {err}"
                )));
            }
        };
        match value {
            Some(value) => {
                map.insert(key.to_string(), value.to_string());
            }
            None => {
                if map.remove(key).is_none() {
                    return Ok(false);
                }
            }
        }
        let serialized =
            serde_json::to_vec_pretty(&map).map_err(|e| AuthError::Storage(e.to_string()))?;
        write_fallback_secrets_atomic(&path, &serialized)
            .map_err(|e| AuthError::Storage(e.to_string()))?;
        Ok(true)
    }

    pub(crate) async fn write_secret(&self, key: &str, value: &str) -> Result<(), AuthError> {
        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        {
            if let Ok(entry) = keyring::Entry::new(KEYRING_SERVICE, key) {
                if entry.set_password(value).is_ok() {
                    // Never leave an older plaintext copy behind after a successful
                    // keyring write: if the keyring later becomes unavailable, the
                    // stale fallback file would otherwise silently win. Surface a
                    // failed prune instead of silently keeping the old plaintext copy.
                    self.prune_fallback_secret(key)?;
                    self.memory_cache
                        .write()
                        .await
                        .insert(key.to_string(), value.to_string());
                    return Ok(());
                }
            }
        }

        self.update_fallback_secret(key, Some(value))?;
        self.memory_cache
            .write()
            .await
            .insert(key.to_string(), value.to_string());
        Ok(())
    }

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    fn prune_fallback_secret(&self, key: &str) -> Result<(), AuthError> {
        self.update_fallback_secret(key, None)
    }

    /// Remove a secret from persistent storage first, then evict it from the
    /// in-memory cache. A persistence failure leaves the cache intact and is
    /// returned to the caller so a failed delete cannot make the stale secret
    /// silently reappear on the next read.
    pub(crate) async fn try_delete_secret(&self, key: &str) -> Result<(), AuthError> {
        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        let mut keyring_unavailable: Option<keyring::Error> = None;
        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        {
            let deletion = match keyring::Entry::new(KEYRING_SERVICE, key) {
                Ok(entry) => entry.delete_credential(),
                Err(err) => Err(err),
            };
            match deletion {
                Ok(()) | Err(keyring::Error::NoEntry) => {}
                Err(err @ keyring::Error::PlatformFailure(_))
                | Err(err @ keyring::Error::NoStorageAccess(_)) => {
                    keyring_unavailable = Some(err);
                }
                Err(err) => {
                    return Err(AuthError::Storage(format!(
                        "failed to delete keyring credential: {err}"
                    )));
                }
            }
        }

        let removed_from_fallback = self.update_fallback_secret_inner(key, None)?;
        // Mobile builds do not enter the desktop keyring-unavailable branch below.
        #[cfg(any(target_os = "android", target_os = "ios"))]
        let _ = removed_from_fallback;
        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        if let Some(err) = keyring_unavailable {
            if !removed_from_fallback {
                // The secret may live only in the temporarily unavailable OS
                // keyring. Report the failure and keep the cache rather than
                // claiming it was cleared. The fallback store had no copy.
                return Err(AuthError::Storage(format!(
                    "failed to delete keyring credential: {err}"
                )));
            }
            // Headless Unix can legitimately run on the fallback store with no
            // usable keyring daemon. The fallback copy was removed above, so
            // clearing can still succeed for that configuration.
            tracing::warn!(
                key = %key,
                error = %err,
                "OS keyring unavailable while deleting secret; removed fallback copy only"
            );
        }
        self.memory_cache.write().await.remove(key);
        Ok(())
    }

    /// Compatibility wrapper for infallible call sites; failures are logged and
    /// the cache is left untouched by `try_delete_secret`.
    pub(crate) async fn delete_secret(&self, key: &str) {
        if let Err(err) = self.try_delete_secret(key).await {
            tracing::warn!(key = %key, error = %err, "failed to delete stored secret");
        }
    }

    pub async fn set_api_key(&self, ref_name: &str, raw_key: &str) -> Result<(), AuthError> {
        let normalized = normalize_api_key(raw_key)?;
        self.write_secret(ref_name, &normalized).await?;
        // A newly saved key explicitly re-enables this ref, even if a
        // previous read-only source was cleared for it.
        self.cleared_api_key_refs.write().await.remove(ref_name);
        self.save_prefs().await;
        Ok(())
    }

    /// Fallible API-key removal. Returns a storage error and leaves the cached
    /// secret in place when keyring/fallback deletion fails.
    pub async fn try_clear_api_key(&self, ref_name: &str) -> Result<(), AuthError> {
        self.try_delete_secret(ref_name).await?;
        // "Clear" must also stop using read-only external sources for this
        // ref. Do not edit ~/.dsh or the environment; persist a local
        // tombstone instead so the key cannot silently reappear on restart.
        self.cleared_api_key_refs
            .write()
            .await
            .insert(ref_name.to_string());
        self.save_prefs().await;
        Ok(())
    }

    pub async fn clear_api_key(&self, ref_name: &str) {
        if let Err(err) = self.try_clear_api_key(ref_name).await {
            tracing::warn!(key = %ref_name, error = %err, "failed to clear API key");
        }
    }

    pub async fn resolve_api_key(&self, ref_name: &str) -> Option<(String, String)> {
        // 1. OS Keychain / App secret store
        if let Some(val) = self.read_secret(ref_name).await {
            if let Ok(k) = normalize_api_key(&val) {
                return Some((k, "keychain".into()));
            }
        }
        if self.cleared_api_key_refs.read().await.contains(ref_name) {
            return None;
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
