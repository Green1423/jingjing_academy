use crate::{strip_html_tags, StudyToolContext, ToolError};
use futures_util::StreamExt;
use kernel_auth::{CredentialManager, INFERENCE_ORIGIN_DEFAULT};
use kernel_net::is_retryable_status;
use serde_json::{json, Value};
use std::future::Future;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::time::Duration;

/// Hard cap for the direct-GET fallback body (2 MiB) so a hostile/huge page cannot
/// exhaust memory before the text reaches the model.
const MAX_DIRECT_FETCH_BYTES: usize = 2 * 1024 * 1024;

/// Maximum number of attempts (initial request included) for transient failures.
const MAX_HTTP_ATTEMPTS: usize = 3;
/// Delay before attempt 2 and attempt 3 respectively (~400ms / ~900ms).
const HTTP_RETRY_BACKOFF: [Duration; MAX_HTTP_ATTEMPTS - 1] = [
    Duration::from_millis(400),
    Duration::from_millis(900),
];

#[derive(Clone, Copy)]
struct RetryPolicy {
    max_attempts: usize,
    backoff: &'static [Duration],
}

const HTTP_RETRY_POLICY: RetryPolicy = RetryPolicy {
    max_attempts: MAX_HTTP_ATTEMPTS,
    backoff: &HTTP_RETRY_BACKOFF,
};

impl RetryPolicy {
    /// `attempts_made` is 1-based. `None` means "do not retry": the failure is
    /// permanent or the attempt budget is spent.
    fn delay_after(&self, attempts_made: usize, retryable: bool) -> Option<Duration> {
        if !retryable || attempts_made == 0 || attempts_made >= self.max_attempts {
            return None;
        }
        self.backoff.get(attempts_made - 1).copied()
    }
}

/// Transport failures safe to retry on a fresh connection: timeouts, connect
/// failures, request errors and mid-body failures. Deterministic builder/decode/
/// redirect errors are not retried.
fn is_transient_reqwest_error(err: &reqwest::Error) -> bool {
    kernel_net::is_transient_reqwest_error(err, true)
}

/// Error of one HTTP attempt plus whether a fresh attempt could succeed.
struct AttemptFailure<E> {
    error: E,
    retryable: bool,
}

impl<E> AttemptFailure<E> {
    fn new(error: E, retryable: bool) -> Self {
        Self { error, retryable }
    }

    fn transient(error: E) -> Self {
        Self::new(error, true)
    }

    fn permanent(error: E) -> Self {
        Self::new(error, false)
    }
}

/// Runs `attempt` at most `policy.max_attempts` times, sleeping the policy backoff
/// only after a transient failure. `total_timeout` is the hard wall-clock budget
/// for all attempts plus their backoff sleeps; each attempt receives a share of
/// the remaining budget (so a hung attempt cannot starve its retries, and fast
/// 429/5xx failures leave most of the budget to later attempts). Dropping this
/// future (caller cancellation) immediately cancels the in-flight attempt/sleep.
async fn run_with_retry<T, E, F, Fut>(
    policy: RetryPolicy,
    total_timeout: Duration,
    mut attempt: F,
) -> Result<T, E>
where
    F: FnMut(Duration) -> Fut,
    Fut: Future<Output = Result<T, AttemptFailure<E>>>,
{
    let deadline = tokio::time::Instant::now() + total_timeout;
    let mut last_error: Option<E> = None;
    let mut attempts_made = 0usize;
    while attempts_made < policy.max_attempts {
        let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
        if remaining.is_zero() {
            break;
        }
        let attempts_left = (policy.max_attempts - attempts_made) as u32;
        let attempt_timeout = remaining / attempts_left;
        attempts_made += 1;
        match attempt(attempt_timeout).await {
            Ok(value) => return Ok(value),
            Err(failure) => {
                match policy.delay_after(attempts_made, failure.retryable) {
                    // Never start a backoff sleep that would leave no time for
                    // the next attempt inside the original timeout budget.
                    Some(delay) if tokio::time::Instant::now() + delay < deadline => {
                        last_error = Some(failure.error);
                        tokio::time::sleep(delay).await;
                    }
                    _ => return Err(failure.error),
                }
            }
        }
    }
    Err(last_error.expect("retry loop must make at least one attempt"))
}

/// Sends one prepared request and reads its body as text, tagging transport
/// failures and transient HTTP statuses. Error wording keeps the endpoint's
/// existing "<label> network error: …" / "<label> HTTP <status>: <body>" text.
async fn send_and_read_text(
    req: reqwest::RequestBuilder,
    network_label: &str,
    http_label: &str,
) -> Result<String, AttemptFailure<String>> {
    let resp = match req.send().await {
        Ok(resp) => resp,
        Err(e) => {
            let retryable = is_transient_reqwest_error(&e);
            return Err(AttemptFailure::new(
                format!("{network_label} network error: {e}"),
                retryable,
            ));
        }
    };
    let status = resp.status();
    let mut bytes: Vec<u8> = Vec::new();
    let mut stream = resp.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = match chunk {
            Ok(chunk) => chunk,
            Err(e) => {
                let retryable = is_retryable_status(status) || is_transient_reqwest_error(&e);
                let message = if status.is_success() {
                    format!("{network_label} network error: {e}")
                } else {
                    format!("{http_label} HTTP {status}: {e}")
                };
                return Err(AttemptFailure::new(message, retryable));
            }
        };
        if bytes.len() + chunk.len() > MAX_DIRECT_FETCH_BYTES {
            return Err(AttemptFailure::permanent(format!(
                "{http_label} response exceeds {} MiB safety limit",
                MAX_DIRECT_FETCH_BYTES / (1024 * 1024)
            )));
        }
        bytes.extend_from_slice(&chunk);
    }
    let body_text = String::from_utf8_lossy(&bytes).into_owned();
    if !status.is_success() {
        return Err(AttemptFailure::new(
            format!("{http_label} HTTP {status}: {body_text}"),
            is_retryable_status(status),
        ));
    }
    Ok(body_text)
}

fn is_blocked_fetch_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            let octets = v4.octets();
            v4.is_private()
                || v4.is_loopback()
                || v4.is_link_local()
                || v4.is_unspecified()
                || v4.is_broadcast()
                || v4.is_multicast()
                || v4.is_documentation()
                // Non-global ranges missing from std helpers: "this network",
                // carrier-grade NAT, protocol assignments, benchmarking and
                // reserved class E. Also rejects 0.x addresses other than 0.0.0.0.
                || octets[0] == 0
                || (octets[0] == 100 && (64..=127).contains(&octets[1]))
                || (octets[0] == 192 && octets[1] == 0 && octets[2] == 0)
                || (octets[0] == 198 && (18..=19).contains(&octets[1]))
                || octets[0] >= 240
        }
        IpAddr::V6(v6) => {
            // IPv4-mapped/compatible and the well-known NAT64 prefix embed an
            // IPv4 destination in IPv6. Check the embedded address too.
            if let Some(v4) = v6.to_ipv4_mapped().or_else(|| v6.to_ipv4()) {
                if is_blocked_fetch_ip(IpAddr::V4(v4)) { return true; }
            }
            let s = v6.segments();
            if s[0] == 0x0064 && s[1] == 0xff9b && s[2..6].iter().all(|part| *part == 0) {
                let embedded = Ipv4Addr::new((s[6] >> 8) as u8, s[6] as u8, (s[7] >> 8) as u8, s[7] as u8);
                if is_blocked_fetch_ip(IpAddr::V4(embedded)) { return true; }
            }
            if s[0] == 0x2002 { // 6to4 embedded IPv4
                let embedded = Ipv4Addr::new((s[1] >> 8) as u8, s[1] as u8, (s[2] >> 8) as u8, s[2] as u8);
                if is_blocked_fetch_ip(IpAddr::V4(embedded)) { return true; }
            }
            v6.is_loopback()
                || v6.is_unspecified()
                || v6.is_unique_local()
                || v6.is_unicast_link_local()
                || v6.is_multicast()
                || (s[0] == 0x2001 && s[1] == 0x0db8) // documentation
                || (s[0] == 0x2001 && s[1] == 0x0002 && s[2] == 0) // benchmarking
                || (s[0] == 0x0100 && s[1] == 0 && s[2] == 0 && s[3] == 0) // discard-only
        }
    }
}

struct ValidatedFetchTarget {
    url: reqwest::Url,
    host: String,
    addresses: Vec<SocketAddr>,
}

/// Rejects non-HTTP(S), credentialed, local/private and link-local fetch targets.
/// DNS failures are fail-closed and all returned addresses are checked; direct
/// HTTP requests additionally pin these exact addresses into reqwest so a second
/// DNS lookup cannot rebind to loopback/private space.
async fn validate_fetch_target(raw: &str) -> Result<ValidatedFetchTarget, ToolError> {
    let parsed = reqwest::Url::parse(raw)
        .map_err(|e| ToolError::InvalidArgs(format!("无效的 URL：{e}")))?;
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return Err(ToolError::InvalidArgs(
            "只允许抓取 http/https 网页".into(),
        ));
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err(ToolError::InvalidArgs(
            "不允许在 URL 中携带用户名/密码".into(),
        ));
    }
    let (host_lower, literal_ip) = match parsed.host() {
        Some(url::Host::Domain(domain)) => (
            domain.trim_end_matches('.').to_ascii_lowercase(),
            None,
        ),
        // `Url::host_str()` keeps IPv6 brackets, so parsing it as IpAddr always
        // failed and lookup_host rejected every legal numeric IPv6 URL. Match
        // the typed URL host instead and keep its canonical unbracketed form
        // for the pinned DNS override.
        Some(url::Host::Ipv4(ip)) => (ip.to_string(), Some(IpAddr::V4(ip))),
        Some(url::Host::Ipv6(ip)) => (ip.to_string(), Some(IpAddr::V6(ip))),
        None => return Err(ToolError::InvalidArgs("URL 缺少主机名".into())),
    };
    if host_lower == "localhost"
        || host_lower.ends_with(".localhost")
        || host_lower.ends_with(".local")
        || host_lower.ends_with(".internal")
    {
        return Err(ToolError::ExecutionFailed(
            "BLOCKED_URL: 拒绝抓取本机或内网地址。".into(),
        ));
    }
    let port = parsed.port_or_known_default().unwrap_or(if parsed.scheme() == "https" { 443 } else { 80 });
    if let Some(ip) = literal_ip {
        if is_blocked_fetch_ip(ip) {
            return Err(ToolError::ExecutionFailed(
                "BLOCKED_URL: 拒绝抓取本机或内网地址。".into(),
            ));
        }
        return Ok(ValidatedFetchTarget { url: parsed, host: host_lower, addresses: vec![SocketAddr::new(ip, port)] });
    }

    let addrs: Vec<SocketAddr> = tokio::net::lookup_host((host_lower.as_str(), port)).await
        .map_err(|_| ToolError::ExecutionFailed("BLOCKED_URL: 域名解析失败，已拒绝抓取。".into()))?
        .collect();
    if addrs.is_empty() {
        return Err(ToolError::ExecutionFailed("BLOCKED_URL: 域名没有可用地址，已拒绝抓取。".into()));
    }
    for addr in &addrs {
        if is_blocked_fetch_ip(addr.ip()) {
            return Err(ToolError::ExecutionFailed(
                "BLOCKED_URL: 目标域名解析到本机或内网地址，已拒绝抓取。".into(),
            ));
        }
    }
    Ok(ValidatedFetchTarget { url: parsed, host: host_lower, addresses: addrs })
}

async fn validate_fetch_url(raw: &str) -> Result<reqwest::Url, ToolError> {
    Ok(validate_fetch_target(raw).await?.url)
}

pub const ANYSEARCH_SEARCH_URL: &str = "https://api.anysearch.com/v1/search";
pub const ANYSEARCH_EXTRACT_URL: &str = "https://api.anysearch.com/v1/extract";

pub fn format_anysearch_results(body_text: &str, max_results: usize) -> Result<String, String> {
    let val: Value =
        serde_json::from_str(body_text).map_err(|e| format!("Bad AnySearch JSON: {e}"))?;
    if let Some(code) = val.get("code").and_then(Value::as_i64) {
        if code != 0 {
            let msg = val
                .get("message")
                .and_then(Value::as_str)
                .unwrap_or("unknown error");
            return Err(format!("AnySearch error (code {code}): {msg}"));
        }
    }
    let results = val
        .pointer("/data/results")
        .or_else(|| val.get("results"))
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();

    if results.is_empty() {
        return Ok("未检索到相关网页结果（AnySearch）。".into());
    }

    let mut lines = Vec::new();
    for (i, item) in results.iter().take(max_results).enumerate() {
        let title = item
            .get("title")
            .and_then(Value::as_str)
            .filter(|s| !s.trim().is_empty())
            .unwrap_or("无标题");
        let url = item.get("url").and_then(Value::as_str).unwrap_or("");
        let snippet = item
            .get("snippet")
            .or_else(|| item.get("summary"))
            .or_else(|| item.get("content"))
            .and_then(Value::as_str)
            .unwrap_or("")
            .trim();
        let date = item
            .get("published_at")
            .or_else(|| item.get("date"))
            .and_then(Value::as_str)
            .unwrap_or("")
            .trim();
        // Remote dates may contain multi-byte CJK text; never slice UTF-8 by
        // byte offset (a date like "2026年12月21日" used to panic the process).
        let date_short: String = if date.is_ascii() && date.len() > 10 {
            date[..10].to_string()
        } else {
            date.chars().take(24).collect()
        };
        let excerpt: String = snippet.chars().take(420).collect();
        lines.push(format!(
            "{}. **{}** {}\n   URL: {}\n   {}",
            i + 1,
            title,
            if date_short.is_empty() {
                String::new()
            } else {
                format!("({date_short})")
            },
            url,
            excerpt
        ));
    }
    Ok(format!("[via AnySearch]\n\n{}", lines.join("\n\n")))
}

pub fn parse_anysearch_extract(body_text: &str) -> Result<String, String> {
    let val: Value =
        serde_json::from_str(body_text).map_err(|e| format!("Bad AnySearch extract JSON: {e}"))?;
    if let Some(code) = val.get("code").and_then(Value::as_i64) {
        if code != 0 {
            let msg = val
                .get("message")
                .and_then(Value::as_str)
                .unwrap_or("unknown error");
            return Err(format!("AnySearch extract error (code {code}): {msg}"));
        }
    }
    let title = val
        .pointer("/data/title")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim();
    let content = val
        .pointer("/data/content")
        .or_else(|| val.get("content"))
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim();
    if content.is_empty() {
        return Err("AnySearch extract returned empty content".into());
    }
    if title.is_empty() {
        Ok(content.to_string())
    } else {
        Ok(format!("# {title}\n\n{content}"))
    }
}

pub async fn call_anysearch_search(
    http: &reqwest::Client,
    auth: &CredentialManager,
    query: &str,
    count: u64,
    tag: Option<&str>,
) -> Result<String, String> {
    let mut payload = json!({
        "query": query,
        "max_results": count,
    });
    if let Some(t) = tag.map(str::trim).filter(|s| !s.is_empty()) {
        payload["tag"] = json!(t);
    }
    // Completely anonymous by default; optionally upgrades quota if user configured ANYSEARCH_API_KEY
    let api_key = auth
        .resolve_api_key("ANYSEARCH_API_KEY")
        .await
        .map(|(key, _)| key);
    let http = http.clone();

    run_with_retry(
        HTTP_RETRY_POLICY,
        Duration::from_secs(25),
        |attempt_timeout| {
            let http = http.clone();
            let payload = payload.clone();
            let api_key = api_key.clone();
            async move {
                let mut req = http
                    .post(ANYSEARCH_SEARCH_URL)
                    .header("content-type", "application/json")
                    .header("accept", "application/json")
                    .header("user-agent", "JingJingAcademy/0.1")
                    .json(&payload)
                    .timeout(attempt_timeout);
                if let Some(key) = api_key {
                    req = req.header("authorization", format!("Bearer {key}"));
                }
                let body_text = send_and_read_text(req, "AnySearch", "AnySearch").await?;
                format_anysearch_results(&body_text, count as usize)
                    .map_err(AttemptFailure::permanent)
            }
        },
    )
    .await
}

pub async fn call_anysearch_extract(
    http: &reqwest::Client,
    auth: &CredentialManager,
    target_url: &str,
) -> Result<String, String> {
    let api_key = auth
        .resolve_api_key("ANYSEARCH_API_KEY")
        .await
        .map(|(key, _)| key);
    let http = http.clone();
    let target_url = target_url.to_string();

    run_with_retry(
        HTTP_RETRY_POLICY,
        Duration::from_secs(25),
        |attempt_timeout| {
            let http = http.clone();
            let api_key = api_key.clone();
            let target_url = target_url.clone();
            async move {
                let mut req = http
                    .post(ANYSEARCH_EXTRACT_URL)
                    .header("content-type", "application/json")
                    .header("accept", "application/json")
                    .header("user-agent", "JingJingAcademy/0.1")
                    .json(&json!({ "url": target_url }))
                    .timeout(attempt_timeout);
                if let Some(key) = api_key {
                    req = req.header("authorization", format!("Bearer {key}"));
                }
                let body_text =
                    send_and_read_text(req, "AnySearch extract", "AnySearch extract").await?;
                parse_anysearch_extract(&body_text).map_err(AttemptFailure::permanent)
            }
        },
    )
    .await
}

async fn call_deepseek_search(
    http: &reqwest::Client,
    auth: &CredentialManager,
    query: &str,
    count: u64,
) -> Result<String, String> {
    let endpoint = format!("{INFERENCE_ORIGIN_DEFAULT}/v1/tools/search");
    let headers = auth
        .authorize_deepseek_tools(&endpoint)
        .await
        .map_err(|e| e.to_string())?;
    let http = http.clone();

    run_with_retry(
        HTTP_RETRY_POLICY,
        Duration::from_secs(30),
        |attempt_timeout| {
            let http = http.clone();
            let endpoint = endpoint.clone();
            let headers = headers.clone();
            async move {
                let mut req = http
                    .post(&endpoint)
                    .json(&json!({
                        "query": query,
                        "count": count,
                        "need_content": false
                    }))
                    .timeout(attempt_timeout);
                for (k, v) in headers {
                    req = req.header(k, v);
                }
                let body_text = send_and_read_text(req, "Search", "DeepSeek Search").await?;
                let val: Value = serde_json::from_str(&body_text)
                    .map_err(|e| AttemptFailure::permanent(format!("Bad Search JSON: {e}")))?;
                let results = val
                    .get("results")
                    .and_then(Value::as_array)
                    .cloned()
                    .unwrap_or_default();
                if results.is_empty() {
                    return Ok("未检索到相关网页结果。".into());
                }
                let mut lines = Vec::new();
                for (i, item) in results.iter().enumerate() {
                    let title = item.get("title").and_then(Value::as_str).unwrap_or("无标题");
                    let url = item.get("url").and_then(Value::as_str).unwrap_or("");
                    let snippet = item
                        .get("summary")
                        .or_else(|| item.get("snippet"))
                        .and_then(Value::as_str)
                        .unwrap_or("");
                    let date = item.get("date").and_then(Value::as_str).unwrap_or("");
                    lines.push(format!(
                        "{}. **{}** {}\n   URL: {}\n   {}",
                        i + 1,
                        title,
                        if date.is_empty() {
                            String::new()
                        } else {
                            format!("({date})")
                        },
                        url,
                        snippet
                    ));
                }
                Ok(lines.join("\n\n"))
            }
        },
    )
    .await
}

pub async fn execute_web_search(
    ctx: &StudyToolContext,
    query: &str,
    count: u64,
    tag: Option<&str>,
) -> Result<String, ToolError> {
    let mode = ctx.web_search_provider.trim().to_ascii_lowercase();
    match mode.as_str() {
        "anysearch" => call_anysearch_search(&ctx.http, &ctx.auth, query, count, tag)
            .await
            .map_err(ToolError::ExecutionFailed),
        "deepseek-official" => call_deepseek_search(&ctx.http, &ctx.auth, query, count)
            .await
            .map_err(ToolError::ExecutionFailed),
        _ => {
            // "auto": Prefer DeepSeek Official Search only when actively using DeepSeek + creds present;
            // automatically use / fall back to AnySearch anonymous search (works out of the box with zero API key!).
            if ctx.active_provider.starts_with("deepseek") && tag.is_none() {
                if let Ok(res) = call_deepseek_search(&ctx.http, &ctx.auth, query, count).await {
                    return Ok(res);
                }
            }
            call_anysearch_search(&ctx.http, &ctx.auth, query, count, tag)
                .await
                .map_err(ToolError::ExecutionFailed)
        }
    }
}

pub async fn execute_web_fetch(
    ctx: &StudyToolContext,
    target_url: &str,
) -> Result<String, ToolError> {
    // Validate before handing the URL to any provider (DeepSeek / AnySearch / direct GET).
    // The direct-GET retry loop validates again from scratch before every attempt.
    validate_fetch_url(target_url).await?;
    let mode = ctx.web_search_provider.trim().to_ascii_lowercase();
    let endpoint = format!("{INFERENCE_ORIGIN_DEFAULT}/v1/tools/fetch");

    if mode != "anysearch" && (mode == "deepseek-official" || ctx.active_provider.starts_with("deepseek")) {
        if let Ok(headers) = ctx.auth.authorize_deepseek_tools(&endpoint).await {
            let http = ctx.http.clone();
            let target_url_owned = target_url.to_string();
            let fetched = run_with_retry(
                HTTP_RETRY_POLICY,
                Duration::from_secs(25),
                |attempt_timeout| {
                    let http = http.clone();
                    let endpoint = endpoint.clone();
                    let headers = headers.clone();
                    let target_url = target_url_owned.clone();
                    async move {
                        let mut req = http
                            .post(&endpoint)
                            .json(&json!({ "url": target_url }))
                            .timeout(attempt_timeout);
                        for (k, v) in headers {
                            req = req.header(k, v);
                        }
                        let body_text =
                            send_and_read_text(req, "DeepSeek fetch", "DeepSeek fetch").await?;
                        let val: Value = serde_json::from_str(&body_text)
                            .map_err(|_| AttemptFailure::permanent(String::new()))?;
                        match val
                            .get("content")
                            .and_then(Value::as_str)
                            .filter(|content| !content.trim().is_empty())
                        {
                            Some(content) => Ok(content.to_string()),
                            None => Err(AttemptFailure::permanent(String::new())),
                        }
                    }
                },
            )
            .await;
            if let Ok(content) = fetched {
                return Ok(content);
            }
        }
    }

    if mode != "deepseek-official" {
        if let Ok(extracted) = call_anysearch_extract(&ctx.http, &ctx.auth, target_url).await {
            return Ok(extracted);
        }
    }

    // Direct HTTP GET fallback. No redirects are followed (so a 3xx cannot bounce the
    // request to an internal address after validation), and the body is size-capped.
    let target_url_owned = target_url.to_string();
    run_with_retry(
        HTTP_RETRY_POLICY,
        Duration::from_secs(20),
        |attempt_timeout| {
            let target_url = target_url_owned.clone();
            async move {
                let attempt = async {
                    // SSRF guard: re-run the complete URL + DNS check on *every* attempt;
                    // never reuse an earlier attempt's or the pre-provider validation.
                    let validated = match validate_fetch_target(&target_url).await {
                        Ok(url) => url,
                        Err(err) => return Err(AttemptFailure::permanent(err)),
                    };
                    // Pin the already-checked addresses into the client. The URL
                    // retains its original hostname, so TLS SNI/Host stay intact.
                    let pinned_client = reqwest::Client::builder()
                        .no_proxy()
                        .redirect(reqwest::redirect::Policy::none())
                        .connect_timeout(Duration::from_secs(20))
                        .timeout(Duration::from_secs(20))
                        .resolve_to_addrs(&validated.host, &validated.addresses)
                        .build()
                        .map_err(|error| AttemptFailure::permanent(ToolError::ExecutionFailed(format!("Fetch failed: {error}"))))?;
                    let resp = pinned_client
                        .get(validated.url)
                        .header("user-agent", "JingJingAcademy/0.1.0")
                        .timeout(attempt_timeout)
                        .send()
                        .await
                        .map_err(|e| {
                            let retryable = is_transient_reqwest_error(&e);
                            AttemptFailure::new(
                                ToolError::ExecutionFailed(format!("Fetch failed: {e}")),
                                retryable,
                            )
                        })?;
                    let status = resp.status();
                    if !status.is_success() {
                        return Err(AttemptFailure::new(
                            ToolError::ExecutionFailed(format!("Fetch failed: HTTP {status}")),
                            is_retryable_status(status),
                        ));
                    }
                    let mut body: Vec<u8> = Vec::new();
                    let mut stream = resp.bytes_stream();
                    while let Some(chunk) = stream.next().await {
                        let chunk = chunk.map_err(|e| {
                            let retryable = is_transient_reqwest_error(&e);
                            AttemptFailure::new(
                                ToolError::ExecutionFailed(format!("Fetch failed: {e}")),
                                retryable,
                            )
                        })?;
                        if body.len() + chunk.len() > MAX_DIRECT_FETCH_BYTES {
                            return Err(AttemptFailure::permanent(ToolError::ExecutionFailed(
                                format!(
                                    "抓取内容超过 {} MB 上限，已中止。",
                                    MAX_DIRECT_FETCH_BYTES / (1024 * 1024)
                                ),
                            )));
                        }
                        body.extend_from_slice(&chunk);
                    }
                    let raw = String::from_utf8_lossy(&body);
                    Ok(strip_html_tags(&raw))
                };
                // Also bound DNS re-validation itself so a slow resolver cannot push
                // wall time past the call's original 20s timeout budget.
                match tokio::time::timeout(attempt_timeout, attempt).await {
                    Ok(result) => result,
                    Err(_) => Err(AttemptFailure::transient(ToolError::ExecutionFailed(
                        "Fetch failed: 请求超时".into(),
                    ))),
                }
            }
        },
    )
    .await
}

pub async fn test_web_search_provider(
    http: &reqwest::Client,
    auth: &CredentialManager,
    mode: &str,
) -> Result<String, String> {
    let normalized = mode.trim().to_ascii_lowercase();
    let query = "DeepSeek";
    match normalized.as_str() {
        "deepseek-official" => {
            let out = call_deepseek_search(http, auth, query, 3).await?;
            let count = out.matches("URL:").count();
            Ok(format!("DeepSeek 官方搜索正常 · 返回 {count} 条结果"))
        }
        "anysearch" => {
            let has_key = auth.resolve_api_key("ANYSEARCH_API_KEY").await.is_some();
            let out = call_anysearch_search(http, auth, query, 3, None).await?;
            let count = out.matches("URL:").count();
            Ok(format!(
                "AnySearch {}正常 · 返回 {count} 条结果",
                if has_key { "API Key 模式" } else { "匿名模式" }
            ))
        }
        _ => {
            if let Ok(out) = call_deepseek_search(http, auth, query, 3).await {
                let count = out.matches("URL:").count();
                return Ok(format!("自动模式（DeepSeek 官方）正常 · 返回 {count} 条结果"));
            }
            let out = call_anysearch_search(http, auth, query, 3, None).await?;
            let count = out.matches("URL:").count();
            Ok(format!("自动模式（AnySearch 匿名兜底）正常 · 返回 {count} 条结果"))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_anysearch_anonymous_search_response() {
        let sample = r#"{
            "code": 0,
            "message": "success",
            "data": {
                "results": [
                    {
                        "title": "Tauri v2 Docs",
                        "url": "https://v2.tauri.app",
                        "snippet": "Build cross-platform apps with Rust.",
                        "published_at": "2026-05-01T00:00:00Z"
                    },
                    {
                        "title": "Second Result",
                        "url": "https://example.org",
                        "snippet": "Extra snippet."
                    }
                ]
            }
        }"#;
        let out = format_anysearch_results(sample, 1).unwrap();
        assert!(out.contains("[via AnySearch]"));
        assert!(out.contains("Tauri v2 Docs"));
        assert!(out.contains("(2026-05-01)"));
        assert!(!out.contains("Second Result"));
    }

    #[test]
    fn parses_anysearch_extract_response() {
        let sample = r#"{
            "code": 0,
            "message": "success",
            "data": {
                "url": "https://example.com",
                "title": "Example Domain",
                "content": "Clean markdown body."
            }
        }"#;
        let out = parse_anysearch_extract(sample).unwrap();
        assert_eq!(out, "# Example Domain\n\nClean markdown body.");
    }

    #[tokio::test]
    async fn validate_fetch_url_rejects_local_private_and_non_http_targets() {
        assert!(validate_fetch_url("file:///etc/passwd").await.is_err());
        assert!(validate_fetch_url("http://localhost:1420").await.is_err());
        assert!(validate_fetch_url("http://127.0.0.1:1420").await.is_err());
        assert!(validate_fetch_url("http://10.0.0.1/").await.is_err());
        assert!(validate_fetch_url("http://192.168.1.1/").await.is_err());
        assert!(validate_fetch_url("http://169.254.169.254/latest/meta-data/").await.is_err());
        assert!(validate_fetch_url("https://example.com/article").await.is_ok());
        assert!(validate_fetch_url("http://[::1]/").await.is_err());
        assert!(validate_fetch_url("http://[fe80::1]/").await.is_err());
        assert!(validate_fetch_url("http://[fd00::1234]/").await.is_err());
        let public_v6 = validate_fetch_target("https://[2606:4700:4700::1111]:443/article")
            .await
            .expect("a legal public IPv6 literal must pass without DNS lookup");
        assert_eq!(public_v6.host, "2606:4700:4700::1111");
        assert_eq!(public_v6.addresses, vec![SocketAddr::new("2606:4700:4700::1111".parse::<IpAddr>().unwrap(), 443)]);
    }

    #[test]
    fn retry_status_classification_only_accepts_transient_failures() {
        for code in [408u16, 425, 429, 500, 502, 503, 504] {
            let status = reqwest::StatusCode::from_u16(code).unwrap();
            assert!(is_retryable_status(status), "{code} should be retryable");
        }
        for code in [
            200u16, 201, 204, 301, 302, 303, 304, 307, 308, 400, 401, 402, 403, 404, 405, 409,
            410, 413, 415, 418, 422, 426, 428, 431, 451, 501, 505, 507, 599,
        ] {
            let status = reqwest::StatusCode::from_u16(code).unwrap();
            assert!(!is_retryable_status(status), "{code} must not be retried");
        }
    }

    #[test]
    fn retry_backoff_is_400ms_then_900ms_with_at_most_three_attempts() {
        assert_eq!(HTTP_RETRY_POLICY.max_attempts, 3);
        assert_eq!(
            HTTP_RETRY_POLICY.delay_after(1, true),
            Some(Duration::from_millis(400))
        );
        assert_eq!(
            HTTP_RETRY_POLICY.delay_after(2, true),
            Some(Duration::from_millis(900))
        );
        assert_eq!(HTTP_RETRY_POLICY.delay_after(3, true), None);
        for attempts_made in 0..=4 {
            assert_eq!(HTTP_RETRY_POLICY.delay_after(attempts_made, false), None);
        }
    }

    const FAST_RETRY_POLICY: RetryPolicy = RetryPolicy {
        max_attempts: 3,
        backoff: &[Duration::ZERO, Duration::ZERO],
    };

    #[tokio::test]
    async fn retry_loop_retries_transient_failures_and_caps_attempts_at_three() {
        use std::cell::Cell;

        let attempts = Cell::new(0usize);
        let result: Result<&str, &str> = run_with_retry(
            FAST_RETRY_POLICY,
            Duration::from_secs(5),
            |_| {
                let attempt = attempts.get() + 1;
                attempts.set(attempt);
                async move {
                    if attempt < 3 {
                        Err(AttemptFailure::transient("503"))
                    } else {
                        Ok("ok")
                    }
                }
            },
        )
        .await;
        assert_eq!(result, Ok("ok"));
        assert_eq!(attempts.get(), 3);

        let attempts = Cell::new(0usize);
        let result: Result<&str, &str> = run_with_retry(
            FAST_RETRY_POLICY,
            Duration::from_secs(5),
            |_| {
                attempts.set(attempts.get() + 1);
                async { Err(AttemptFailure::transient("503")) }
            },
        )
        .await;
        assert_eq!(result, Err("503"));
        assert_eq!(attempts.get(), 3);
    }

    #[tokio::test]
    async fn retry_loop_never_retries_permanent_failures() {
        use std::cell::Cell;

        let attempts = Cell::new(0usize);
        let result: Result<(), &str> = run_with_retry(
            FAST_RETRY_POLICY,
            Duration::from_secs(5),
            |_| {
                attempts.set(attempts.get() + 1);
                async { Err(AttemptFailure::permanent("400")) }
            },
        )
        .await;
        assert_eq!(result, Err("400"));
        assert_eq!(attempts.get(), 1);
    }

    #[tokio::test]
    async fn retry_loop_does_not_sleep_past_the_total_timeout_budget() {
        use std::cell::Cell;

        const SLOW_BACKOFF: [Duration; 2] =
            [Duration::from_secs(10), Duration::from_secs(10)];
        let policy = RetryPolicy {
            max_attempts: 3,
            backoff: &SLOW_BACKOFF,
        };
        let attempts = Cell::new(0usize);
        let result: Result<(), &str> = run_with_retry(
            policy,
            Duration::from_secs(2),
            |_| {
                attempts.set(attempts.get() + 1);
                async { Err(AttemptFailure::transient("503")) }
            },
        )
        .await;
        assert_eq!(result, Err("503"));
        assert_eq!(attempts.get(), 1);
    }

    #[tokio::test]
    async fn send_helper_marks_builder_errors_as_non_retryable_transport_failures() {
        let client = reqwest::Client::new();
        let failure = send_and_read_text(client.get(":// not a url"), "Test", "Test")
            .await
            .expect_err("an invalid URL must fail before any I/O");
        assert!(!failure.retryable);
        assert!(failure.error.contains("Test network error:"));
    }

    #[test]
    fn audit_beta2_blocks_mapped_nat64_cgnat_and_reserved_ip_ranges() {
        for raw in [
            "127.0.0.1", "10.1.2.3", "169.254.169.254", "100.64.0.1", "100.127.255.254",
            "0.1.2.3", "198.18.0.1", "240.0.0.1", "::1", "::ffff:127.0.0.1",
            "::ffff:169.254.169.254", "::ffff:100.64.0.1", "64:ff9b::7f00:1", "64:ff9b::a9fe:a9fe",
            "2002:7f00:1::", "2001:db8::1", "fc00::1", "fe80::1",
        ] {
            assert!(is_blocked_fetch_ip(raw.parse().unwrap()), "{raw} must be blocked");
        }
        for raw in ["8.8.8.8", "1.1.1.1", "2606:4700:4700::1111"] {
            assert!(!is_blocked_fetch_ip(raw.parse().unwrap()), "{raw} should remain global");
        }
    }

    #[test]
    fn audit_beta2_remote_multibyte_date_does_not_panic() {
        let body = r#"{"data":{"results":[{"title":"测试","url":"https://example.com","snippet":"摘要","date":"2026年12月21日"}]}}"#;
        let out = format_anysearch_results(body, 3).expect("valid response");
        assert!(out.contains("测试") && out.contains("2026年12月21日"), "{out}");
    }
}
