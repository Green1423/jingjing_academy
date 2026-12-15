use crate::{strip_html_tags, StudyToolContext, ToolError};
use futures_util::StreamExt;
use kernel_auth::{CredentialManager, INFERENCE_ORIGIN_DEFAULT};
use serde_json::{json, Value};
use std::net::IpAddr;
use std::time::Duration;

/// Hard cap for the direct-GET fallback body (2 MiB) so a hostile/huge page cannot
/// exhaust memory before the text reaches the model.
const MAX_DIRECT_FETCH_BYTES: usize = 2 * 1024 * 1024;

fn is_blocked_fetch_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            v4.is_private()
                || v4.is_loopback()
                || v4.is_link_local()
                || v4.is_unspecified()
                || v4.is_broadcast()
                || v4.is_multicast()
                || v4.is_documentation()
        }
        IpAddr::V6(v6) => {
            v6.is_loopback()
                || v6.is_unspecified()
                || v6.is_unique_local()
                || v6.is_unicast_link_local()
                || v6.is_multicast()
        }
    }
}

/// Rejects non-HTTP(S), credentialed, local/private and link-local fetch targets.
/// DNS names are resolved and every returned address is checked (best-effort SSRF guard;
/// DNS rebinding between this check and the actual request is still possible).
async fn validate_fetch_url(raw: &str) -> Result<reqwest::Url, ToolError> {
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
    let host = parsed
        .host_str()
        .ok_or_else(|| ToolError::InvalidArgs("URL 缺少主机名".into()))?;
    let host_lower = host.trim_end_matches('.').to_ascii_lowercase();
    if host_lower == "localhost"
        || host_lower.ends_with(".localhost")
        || host_lower.ends_with(".local")
        || host_lower.ends_with(".internal")
    {
        return Err(ToolError::ExecutionFailed(
            "BLOCKED_URL: 拒绝抓取本机或内网地址。".into(),
        ));
    }
    if let Ok(ip) = host_lower.parse::<IpAddr>() {
        if is_blocked_fetch_ip(ip) {
            return Err(ToolError::ExecutionFailed(
                "BLOCKED_URL: 拒绝抓取本机或内网地址。".into(),
            ));
        }
        return Ok(parsed);
    }

    let port = parsed
        .port_or_known_default()
        .unwrap_or(if parsed.scheme() == "https" { 443 } else { 80 });
    if let Ok(addrs) = tokio::net::lookup_host((host, port)).await {
        for addr in addrs {
            if is_blocked_fetch_ip(addr.ip()) {
                return Err(ToolError::ExecutionFailed(
                    "BLOCKED_URL: 目标域名解析到本机或内网地址，已拒绝抓取。".into(),
                ));
            }
        }
    }
    Ok(parsed)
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
        let date_short = if date.len() >= 10 { &date[..10] } else { date };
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

    let mut req = http
        .post(ANYSEARCH_SEARCH_URL)
        .header("content-type", "application/json")
        .header("accept", "application/json")
        .header("user-agent", "JingJingAcademy/0.1")
        .json(&payload)
        .timeout(Duration::from_secs(25));

    // Completely anonymous by default; optionally upgrades quota if user configured ANYSEARCH_API_KEY
    if let Some((key, _)) = auth.resolve_api_key("ANYSEARCH_API_KEY").await {
        req = req.header("authorization", format!("Bearer {key}"));
    }

    let resp = req
        .send()
        .await
        .map_err(|e| format!("AnySearch network error: {e}"))?;
    let status = resp.status();
    let body_text = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(format!("AnySearch HTTP {status}: {body_text}"));
    }
    format_anysearch_results(&body_text, count as usize)
}

pub async fn call_anysearch_extract(
    http: &reqwest::Client,
    auth: &CredentialManager,
    target_url: &str,
) -> Result<String, String> {
    let mut req = http
        .post(ANYSEARCH_EXTRACT_URL)
        .header("content-type", "application/json")
        .header("accept", "application/json")
        .header("user-agent", "JingJingAcademy/0.1")
        .json(&json!({ "url": target_url }))
        .timeout(Duration::from_secs(25));

    if let Some((key, _)) = auth.resolve_api_key("ANYSEARCH_API_KEY").await {
        req = req.header("authorization", format!("Bearer {key}"));
    }

    let resp = req
        .send()
        .await
        .map_err(|e| format!("AnySearch extract network error: {e}"))?;
    let status = resp.status();
    let body_text = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(format!("AnySearch extract HTTP {status}: {body_text}"));
    }
    parse_anysearch_extract(&body_text)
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
    let mut req = http
        .post(&endpoint)
        .json(&json!({
            "query": query,
            "count": count,
            "need_content": false
        }))
        .timeout(Duration::from_secs(30));
    for (k, v) in headers {
        req = req.header(k, v);
    }
    let resp = req
        .send()
        .await
        .map_err(|e| format!("Search network error: {e}"))?;
    let status = resp.status();
    let body_text = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(format!("DeepSeek Search HTTP {status}: {body_text}"));
    }
    let val: Value =
        serde_json::from_str(&body_text).map_err(|e| format!("Bad Search JSON: {e}"))?;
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
    let validated = validate_fetch_url(target_url).await?;
    let mode = ctx.web_search_provider.trim().to_ascii_lowercase();
    let endpoint = format!("{INFERENCE_ORIGIN_DEFAULT}/v1/tools/fetch");

    if mode != "anysearch" && (mode == "deepseek-official" || ctx.active_provider.starts_with("deepseek")) {
        if let Ok(headers) = ctx.auth.authorize_deepseek_tools(&endpoint).await {
            let mut req = ctx.http.post(&endpoint).json(&json!({ "url": target_url }));
            for (k, v) in headers {
                req = req.header(k, v);
            }
            if let Ok(resp) = req.timeout(Duration::from_secs(25)).send().await {
                if resp.status().is_success() {
                    if let Ok(val) = resp.json::<Value>().await {
                        if let Some(content) = val.get("content").and_then(Value::as_str) {
                            if !content.trim().is_empty() {
                                return Ok(content.to_string());
                            }
                        }
                    }
                }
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
    let direct_http = kernel_auth::build_http_client(false, Some(Duration::from_secs(20)));
    let resp = direct_http
        .get(validated)
        .header("user-agent", "JingJingAcademy/0.1.0")
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .map_err(|e| ToolError::ExecutionFailed(format!("Fetch failed: {e}")))?;
    if !resp.status().is_success() {
        return Err(ToolError::ExecutionFailed(format!(
            "Fetch failed: HTTP {}",
            resp.status()
        )));
    }
    let mut body: Vec<u8> = Vec::new();
    let mut stream = resp.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| ToolError::ExecutionFailed(format!("Fetch failed: {e}")))?;
        if body.len() + chunk.len() > MAX_DIRECT_FETCH_BYTES {
            return Err(ToolError::ExecutionFailed(format!(
                "抓取内容超过 {} MB 上限，已中止。",
                MAX_DIRECT_FETCH_BYTES / (1024 * 1024)
            )));
        }
        body.extend_from_slice(&chunk);
    }
    let raw = String::from_utf8_lossy(&body);
    Ok(strip_html_tags(&raw))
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
    }
}
