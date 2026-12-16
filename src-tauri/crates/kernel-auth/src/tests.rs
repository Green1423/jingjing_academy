use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use reqwest::StatusCode;
use sha2::{Digest, Sha256};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

use super::*;
use crate::retry::{is_retryable_status, retry_delay, send_with_retry, MAX_ATTEMPTS};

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

#[test]
fn provider_origin_gate_parses_host_instead_of_prefix_matching() {
    use url::Url;
    let trusted = INFERENCE_ORIGIN_DEFAULT;

    for bad in [
        "http://127.0.0.1.evil.example/v1",
        "http://127.0.0.1@evil.example/v1",
        "http://localhost.evil.example/v1",
        "http://localhost@evil.example/v1",
        "https://api.deepseek.com.evil.example/v1",
        "https://api.deepseek.com@evil.example/v1",
        "http://api.deepseek.com/v1",
        "https://api.deepseek.com:8443/v1",
        "http://evil.example/?next=http://127.0.0.1/v1",
        "ftp://127.0.0.1/v1",
        "http://user:pass@127.0.0.1:8080/v1",
    ] {
        let parsed = Url::parse(bad).unwrap();
        assert!(
            !crate::providers::endpoint_matches_trusted_origin(&parsed, trusted),
            "origin must be rejected: {bad}"
        );
    }

    for good in [
        "http://127.0.0.1/v1",
        "http://127.0.0.1:8080/v1",
        "http://127.0.0.2:11434/v1",
        "http://localhost:8880/v1",
        "http://LOCALHOST:8080/v1",
        "http://[::1]:8080/v1",
        "https://api.deepseek.com/anthropic",
        "https://api.deepseek.com/models",
    ] {
        let parsed = Url::parse(good).unwrap();
        assert!(
            crate::providers::endpoint_matches_trusted_origin(&parsed, trusted),
            "origin must be accepted: {good}"
        );
    }

    assert!(same_endpoint_origin(
        "https://api.deepseek.com/v1/models",
        "https://api.deepseek.com/anthropic"
    ));
    assert!(same_endpoint_origin(
        "http://127.0.0.1:8080/a",
        "http://127.0.0.1:8080/b"
    ));
    assert!(!same_endpoint_origin(
        "http://127.0.0.1:8080/a",
        "http://127.0.0.1:8081/a"
    ));
    assert!(!same_endpoint_origin(
        "https://api.deepseek.com/v1",
        "http://api.deepseek.com/v1"
    ));
    assert!(!same_endpoint_origin(
        "https://api.deepseek.com.evil.example/v1",
        "https://api.deepseek.com/v1"
    ));
    assert!(!same_endpoint_origin("not a url", "https://api.deepseek.com/v1"));
}

#[tokio::test]
async fn stored_credentials_never_go_to_loopback_prefix_lookalikes_or_untrusted_tool_urls() {
    let tmp = std::env::temp_dir().join(format!("jj_auth_origin_bypass_{}", uuid::Uuid::new_v4()));
    let manager = CredentialManager::new(tmp.clone());
    let grant = DeepSeekAccountGrant {
        version: 1,
        token: "test-account-token".into(),
        issuer: PLATFORM_ORIGIN_DEFAULT.into(),
        email: None,
        display_name: None,
    };
    {
        let mut cache = manager.memory_cache.write().await;
        cache.insert(
            "deepseek_account_grant".into(),
            serde_json::to_string(&grant).unwrap(),
        );
        cache.insert("DEEPSEEK_API_KEY".into(), "test-api-key".into());
    }

    for bad in [
        "http://127.0.0.1.evil.example/v1",
        "http://127.0.0.1@evil.example/v1",
        "http://localhost.evil.example/v1",
    ] {
        let provider_err = manager
            .authorize_provider("deepseek-account", bad)
            .await
            .expect_err("lookalike origin must be rejected for the account provider");
        assert!(matches!(provider_err, AuthError::OriginMismatch(_)), "{bad}");

        let official_err = manager
            .authorize_provider("deepseek-official", bad)
            .await
            .expect_err("lookalike origin must be rejected for the official provider");
        assert!(matches!(official_err, AuthError::OriginMismatch(_)), "{bad}");

        let tools_err = manager
            .authorize_deepseek_tools(bad)
            .await
            .expect_err("lookalike origin must be rejected for DeepSeek tools");
        assert!(matches!(tools_err, AuthError::OriginMismatch(_)), "{bad}");
    }

    // Legitimate local proxy endpoints over plain loopback HTTP still work.
    for good in [
        "http://127.0.0.1:8080/v1",
        "http://[::1]:8080/v1",
        "http://localhost:11434/v1",
    ] {
        let resolved = manager
            .authorize_provider("deepseek-account", good)
            .await
            .unwrap_or_else(|e| panic!("loopback endpoint {good} should be authorized: {e}"));
        assert!(resolved
            .headers
            .iter()
            .any(|(k, v)| k == ACCOUNT_TOKEN_HEADER && v == "test-account-token"));
    }
    let tools = manager
        .authorize_deepseek_tools("http://127.0.0.1:8880/v1/tools/tts")
        .await
        .unwrap();
    assert!(tools
        .iter()
        .any(|(k, v)| k == ACCOUNT_TOKEN_HEADER && v == "test-account-token"));

    let _ = std::fs::remove_dir_all(tmp);
}

#[test]
fn fallback_secret_store_updates_are_atomic_and_preserve_other_keys() {
    let tmp = std::env::temp_dir().join(format!("jj_auth_fallback_{}", uuid::Uuid::new_v4()));
    let manager = CredentialManager::new(tmp.clone());

    // Exercise the fallback writer directly so the test is deterministic even when
    // an OS keyring is available.
    manager
        .update_fallback_secret("KEY_ONE", Some("value-one"))
        .unwrap();
    manager
        .update_fallback_secret("KEY_TWO", Some("value-two"))
        .unwrap();
    manager.update_fallback_secret("KEY_ONE", None).unwrap();
    manager.update_fallback_secret("MISSING_KEY", None).unwrap();

    let raw = std::fs::read_to_string(tmp.join(".secrets.json")).unwrap();
    let map: std::collections::HashMap<String, String> = serde_json::from_str(&raw).unwrap();
    assert!(!map.contains_key("KEY_ONE"));
    assert_eq!(map.get("KEY_TWO").map(String::as_str), Some("value-two"));

    let leftovers: Vec<_> = std::fs::read_dir(&tmp)
        .unwrap()
        .filter_map(|entry| entry.ok())
        .filter(|entry| {
            entry
                .file_name()
                .to_string_lossy()
                .starts_with(".secrets-")
        })
        .collect();
    assert!(
        leftovers.is_empty(),
        "atomic writer must not leave temp files behind"
    );
    let _ = std::fs::remove_dir_all(tmp);
}

#[test]
fn harness_version_uses_package_version_and_keeps_header_name() {
    assert_eq!(HARNESS_VERSION, env!("CARGO_PKG_VERSION"));
    let request = crate::http::with_harness_headers(
        reqwest::Client::new().get("https://platform.deepseek.com/auth-api/v0/dsh/auth_init"),
    )
    .build()
    .unwrap();
    assert_eq!(
        request
            .headers()
            .get("x-client-version")
            .and_then(|value| value.to_str().ok()),
        Some(env!("CARGO_PKG_VERSION"))
    );
    assert_eq!(
        request
            .headers()
            .get("x-client-platform")
            .and_then(|value| value.to_str().ok()),
        Some(client_platform_header())
    );
}

#[tokio::test]
async fn account_provider_header_carries_package_version() {
    let tmp = std::env::temp_dir().join(format!("jj_auth_headers_{}", uuid::Uuid::new_v4()));
    let manager = CredentialManager::new(tmp.clone());
    let grant = DeepSeekAccountGrant {
        version: 1,
        token: "test-account-token".into(),
        issuer: PLATFORM_ORIGIN_DEFAULT.into(),
        email: None,
        display_name: None,
    };
    manager.memory_cache.write().await.insert(
        "deepseek_account_grant".into(),
        serde_json::to_string(&grant).unwrap(),
    );

    let resolved = manager
        .authorize_provider("deepseek-account", "https://api.deepseek.com/models")
        .await
        .unwrap();
    let header = |name: &str| {
        resolved
            .headers
            .iter()
            .find(|(key, _)| key == name)
            .map(|(_, value)| value.as_str())
    };
    assert_eq!(header("x-client-version"), Some(HARNESS_VERSION));
    assert_eq!(header("x-client-version"), Some(env!("CARGO_PKG_VERSION")));
    assert_eq!(header(ACCOUNT_TOKEN_HEADER), Some("test-account-token"));

    let _ = std::fs::remove_dir_all(tmp);
}

#[test]
fn dsh_compat_grant_requires_version_one_and_non_empty_issuer() {
    let valid: crate::types::DshCredentialsYaml = serde_yaml::from_str(
        "version: 1\nrefs: {}\nrecords:\n  deepseek-account-platform/default:\n    kind: grant\n    payload:\n      version: 1\n      token: dsh-token\n      issuer: https://platform.deepseek.com\n",
    )
    .expect("DSH-compatible YAML shape should parse");
    let grant = crate::secrets::dsh_compat_grant(&valid).expect("valid v1 grant should load");
    assert_eq!(grant.version, 1);
    assert_eq!(grant.token, "dsh-token");
    assert_eq!(grant.issuer, "https://platform.deepseek.com");
    assert!(grant.email.is_none());
    assert!(grant.display_name.is_none());

    let compat_with = |kind: &str, payload: serde_json::Value| {
        let mut records = std::collections::HashMap::new();
        records.insert(
            "deepseek-account-platform/default".to_string(),
            crate::types::DshCredentialRecordYaml {
                kind: kind.to_string(),
                payload,
            },
        );
        let yaml = crate::types::DshCredentialsYaml {
            refs: std::collections::HashMap::new(),
            records,
        };
        crate::secrets::dsh_compat_grant(&yaml)
    };

    let invalid_payloads = [
        serde_json::json!({"version": 1, "token": "t", "issuer": ""}),
        serde_json::json!({"version": 1, "token": "t", "issuer": "   "}),
        serde_json::json!({"version": 1, "token": "t"}),
        serde_json::json!({"version": 2, "token": "t", "issuer": "https://platform.deepseek.com"}),
        serde_json::json!({"version": 0, "token": "t", "issuer": "https://platform.deepseek.com"}),
        serde_json::json!({"token": "t", "issuer": "https://platform.deepseek.com"}),
        serde_json::json!({"version": "1", "token": "t", "issuer": "https://platform.deepseek.com"}),
    ];
    for payload in invalid_payloads {
        assert!(
            compat_with("grant", payload.clone()).is_none(),
            "invalid DSH grant should be ignored: {payload}"
        );
    }
    assert!(compat_with(
        "ref",
        serde_json::json!({"version": 1, "token": "t", "issuer": "https://platform.deepseek.com"})
    )
    .is_none());
}

#[test]
fn retry_predicates_cover_only_transient_failures() {
    for status in [408u16, 425, 429, 500, 502, 503, 504] {
        assert!(is_retryable_status(StatusCode::from_u16(status).unwrap()));
    }
    for status in [200u16, 301, 400, 401, 403, 404, 409, 422, 501] {
        assert!(!is_retryable_status(StatusCode::from_u16(status).unwrap()));
    }
    assert_eq!(MAX_ATTEMPTS, 3);
    for (retry_number, base_ms) in [(1u32, 300u64), (2, 800)] {
        let delay = retry_delay(retry_number);
        assert!(delay >= Duration::from_millis(base_ms));
        assert!(delay <= Duration::from_millis(base_ms + base_ms / 10));
    }
}

#[derive(Clone, Copy, Debug)]
enum TestReply {
    Status(u16),
    Reset,
    Hold(Duration),
}

async fn read_http_request(stream: &mut tokio::net::TcpStream) -> std::io::Result<()> {
    const MAX_REQUEST_BYTES: usize = 64 * 1024;
    let mut buf = Vec::new();
    let mut chunk = [0u8; 1024];
    loop {
        if buf.len() > MAX_REQUEST_BYTES {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                "request too large",
            ));
        }
        let n = stream.read(&mut chunk).await?;
        if n == 0 {
            return Err(std::io::Error::new(
                std::io::ErrorKind::UnexpectedEof,
                "eof before headers",
            ));
        }
        buf.extend_from_slice(&chunk[..n]);
        if let Some(header_end) = buf.windows(4).position(|window| window == b"\r\n\r\n") {
            let body_start = header_end + 4;
            let headers = String::from_utf8_lossy(&buf[..header_end]).to_ascii_lowercase();
            let content_length = headers
                .lines()
                .find_map(|line| {
                    line.strip_prefix("content-length:")
                        .and_then(|value| value.trim().parse::<usize>().ok())
                })
                .unwrap_or(0);
            while buf.len() < body_start + content_length {
                let n = stream.read(&mut chunk).await?;
                if n == 0 {
                    break;
                }
                buf.extend_from_slice(&chunk[..n]);
            }
            return Ok(());
        }
    }
}

async fn handle_test_reply(mut stream: tokio::net::TcpStream, reply: TestReply) {
    if read_http_request(&mut stream).await.is_err() {
        return;
    }
    match reply {
        TestReply::Reset => drop(stream),
        TestReply::Hold(duration) => {
            tokio::time::sleep(duration).await;
        }
        TestReply::Status(status) => {
            let body = "{}";
            let wire = format!(
                "HTTP/1.1 {status} {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                StatusCode::from_u16(status)
                    .ok()
                    .and_then(|code| code.canonical_reason())
                    .unwrap_or("Status"),
                body.len(),
                body
            );
            let _ = stream.write_all(wire.as_bytes()).await;
            let _ = stream.shutdown().await;
        }
    }
}

async fn spawn_test_server(replies: Vec<TestReply>) -> (String, Arc<AtomicUsize>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let attempts = Arc::new(AtomicUsize::new(0));
    let server_attempts = Arc::clone(&attempts);
    tokio::spawn(async move {
        for reply in replies {
            let Ok((stream, _)) = listener.accept().await else {
                break;
            };
            server_attempts.fetch_add(1, Ordering::SeqCst);
            tokio::spawn(handle_test_reply(stream, reply));
        }
    });
    (
        format!("http://127.0.0.1:{}/retry-test", addr.port()),
        attempts,
    )
}

#[tokio::test]
async fn retry_helper_retries_transient_statuses_then_succeeds() {
    let (url, attempts) = spawn_test_server(vec![
        TestReply::Status(503),
        TestReply::Status(429),
        TestReply::Status(200),
    ])
    .await;
    let client = build_http_client(false, Some(Duration::from_secs(5)));
    let body = serde_json::json!({"probe": true});
    let response = send_with_retry(|| client.post(&url).json(&body), None)
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(attempts.load(Ordering::SeqCst), 3);
}

#[tokio::test]
async fn retry_helper_does_not_retry_permanent_client_errors() {
    let (url, attempts) = spawn_test_server(vec![
        TestReply::Status(400),
        TestReply::Status(401),
        TestReply::Status(403),
        TestReply::Status(200),
    ])
    .await;
    let client = build_http_client(false, Some(Duration::from_secs(5)));
    for expected in [400u16, 401, 403] {
        let response = send_with_retry(|| client.get(&url), None).await.unwrap();
        assert_eq!(response.status().as_u16(), expected);
    }
    assert_eq!(attempts.load(Ordering::SeqCst), 3);
}

#[tokio::test]
async fn retry_helper_stops_after_three_transient_attempts() {
    let (url, attempts) =
        spawn_test_server(vec![TestReply::Status(502); MAX_ATTEMPTS as usize + 1]).await;
    let client = build_http_client(false, Some(Duration::from_secs(5)));
    let response = send_with_retry(|| client.get(&url), None).await.unwrap();
    assert_eq!(response.status(), StatusCode::BAD_GATEWAY);
    assert_eq!(attempts.load(Ordering::SeqCst), MAX_ATTEMPTS as usize);
}

#[tokio::test]
async fn retry_helper_retries_connection_resets() {
    let (url, attempts) =
        spawn_test_server(vec![TestReply::Reset, TestReply::Status(200)]).await;
    let client = build_http_client(false, Some(Duration::from_secs(5)));
    let body = serde_json::json!({"probe": true});
    let response = send_with_retry(|| client.post(&url).json(&body), None)
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(attempts.load(Ordering::SeqCst), 2);
}

#[tokio::test]
async fn retry_helper_honors_cancellation_before_and_during_backoff() {
    let canceled = tokio_util::sync::CancellationToken::new();
    canceled.cancel();
    let client = reqwest::Client::new();
    let result = send_with_retry(
        || client.get("http://127.0.0.1:1/never-sent"),
        Some(&canceled),
    )
    .await;
    assert!(matches!(result, Err(AuthError::OAuthCancelled)));

    let (url, attempts) =
        spawn_test_server(vec![TestReply::Status(503), TestReply::Status(200)]).await;
    let client = build_http_client(false, Some(Duration::from_secs(5)));
    let cancel = tokio_util::sync::CancellationToken::new();
    let task = {
        let cancel = cancel.clone();
        let client = client.clone();
        let url = url.clone();
        tokio::spawn(async move { send_with_retry(|| client.get(&url), Some(&cancel)).await })
    };
    while attempts.load(Ordering::SeqCst) == 0 {
        tokio::task::yield_now().await;
    }
    cancel.cancel();
    let outcome = tokio::time::timeout(Duration::from_secs(1), task)
        .await
        .expect("cancellation should interrupt retry backoff")
        .unwrap();
    assert!(matches!(outcome, Err(AuthError::OAuthCancelled)));
    assert_eq!(attempts.load(Ordering::SeqCst), 1);
}

#[tokio::test]
async fn retry_helper_retries_request_timeouts_up_to_limit() {
    let (url, attempts) =
        spawn_test_server(vec![TestReply::Hold(Duration::from_secs(5)); MAX_ATTEMPTS as usize + 1])
            .await;
    let client = build_http_client(false, Some(Duration::from_millis(80)));
    let started = Instant::now();
    let result = send_with_retry(|| client.get(&url), None).await;
    assert!(matches!(result, Err(AuthError::Network(_))));
    assert_eq!(attempts.load(Ordering::SeqCst), MAX_ATTEMPTS as usize);
    assert!(started.elapsed() < Duration::from_secs(5));
}
