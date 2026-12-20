use std::sync::Arc;

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use rand::RngCore;
use sha2::{Digest, Sha256};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio_util::sync::CancellationToken;
use url::Url;
use uuid::Uuid;

use crate::http::with_harness_headers;
use crate::manager::CredentialManager;
use crate::retry::send_with_retry;
use crate::types::{
    AuthError, AuthStartInfo, DeepSeekAccountGrant, ACCOUNT_TOKEN_HEADER, PLATFORM_ORIGIN_DEFAULT,
};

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

impl CredentialManager {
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

        let init_body = serde_json::json!({
            "code_challenge": challenge,
            "code_challenge_method": "S256",
            "state": state,
            "redirect_uri": redirect_uri,
            "locale": "zh_CN",
            "login_source": "desktop"
        });
        let resp = send_with_retry(
            || {
                with_harness_headers(self.http.post(&init_url))
                    .header("x-client-locale", "zh_CN")
                    .json(&init_body)
            },
            Some(&cancel),
        )
        .await?;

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
        const MAX_CALLBACK_HEADER_BYTES: usize = 16 * 1024;

        // Browsers often prefetch /favicon.ico (or a local probe connects), and
        // mobile browsers may open the callback with delayed headers. Keep
        // accepting until the real callback arrives or the total deadline ends.
        let (mut socket, full_url) = loop {
            let (mut candidate, _) = tokio::select! {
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
            let request = tokio::time::timeout(std::time::Duration::from_secs(5), async {
                let mut buf = Vec::with_capacity(2048);
                let mut chunk = [0u8; 4096];
                loop {
                    let n = candidate.read(&mut chunk).await?;
                    if n == 0 {
                        return Ok::<_, std::io::Error>(None);
                    }
                    if buf.len() + n > MAX_CALLBACK_HEADER_BYTES {
                        return Ok(Some((buf, true)));
                    }
                    buf.extend_from_slice(&chunk[..n]);
                    if buf.windows(4).any(|w| w == b"\r\n\r\n") {
                        return Ok(Some((buf, false)));
                    }
                }
            })
            .await;
            let Ok(Ok(Some((buf, oversized)))) = request else {
                // Idle/empty/reset connection: drop it and keep waiting.
                continue;
            };
            if oversized {
                let _ = candidate
                    .write_all(b"HTTP/1.1 431 Request Header Fields Too Large\r\nContent-Length: 0\r\n\r\n")
                    .await;
                continue;
            }
            let req_str = String::from_utf8_lossy(&buf);
            let first_line = req_str.lines().next().unwrap_or_default();
            let path_part = first_line.split_whitespace().nth(1).unwrap_or("/");
            let Ok(parsed) = Url::parse(&format!("http://127.0.0.1{path_part}")) else {
                let _ = candidate
                    .write_all(b"HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\n\r\n")
                    .await;
                continue;
            };
            if parsed.path() != "/oauth/callback" {
                let _ = candidate
                    .write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n")
                    .await;
                continue;
            }
            break (candidate, parsed);
        };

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
        let exchange_body = serde_json::json!({
            "code": code,
            "code_verifier": verifier,
            "redirect_uri": redirect_uri,
            "device_id": device_id,
            "device_model": format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH),
            "os_version": std::env::consts::OS
        });
        let resp = send_with_retry(
            || with_harness_headers(self.http.post(&exchange_url)).json(&exchange_body),
            Some(&cancel),
        )
        .await?;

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
        let body = serde_json::json!({
            "authorize_id": authorize_id,
            "code_verifier": verifier
        });
        let _ = send_with_retry(|| self.http.post(&url).json(&body), None).await;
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
                    let _ = send_with_retry(
                        || http.post(&url).header(ACCOUNT_TOKEN_HEADER, &grant.token),
                        None,
                    )
                    .await;
                });
            }
        }
    }
}
