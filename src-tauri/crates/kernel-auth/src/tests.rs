use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use sha2::{Digest, Sha256};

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
