use crate::{strip_html_tags, StudyToolContext, ToolError};
use kernel_auth::{CredentialManager, INFERENCE_ORIGIN_DEFAULT};
use serde_json::{json, Value};
use std::time::Duration;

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

    // Clean direct HTTP GET fallback
    let resp = ctx
        .http
        .get(target_url)
        .header("user-agent", "JingJingAcademy/0.1.0")
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .map_err(|e| ToolError::ExecutionFailed(format!("Fetch failed: {e}")))?;
    let raw = resp.text().await.unwrap_or_default();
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
}
