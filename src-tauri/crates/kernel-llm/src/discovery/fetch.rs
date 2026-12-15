//! Live Provider `/models` HTTP fetching with candidate URL fallback.

use super::parse::parse_provider_models_json;
use super::urls::model_listing_urls;
use crate::retry;
use crate::types::{ModelDescriptor, WireProtocol};
use serde_json::Value;
use std::time::Duration;

/// Calls the Provider's live `/models` HTTP API and parses models + supported reasoning efforts.
pub async fn fetch_provider_models(
    http: &reqwest::Client,
    provider: &str,
    provider_label: Option<&str>,
    base_url: &str,
    default_protocol: WireProtocol,
    auth_headers: &[(String, String)],
) -> Result<Vec<ModelDescriptor>, String> {
    let candidates = model_listing_urls(provider, base_url, default_protocol);
    if candidates.is_empty() {
        return Err("无效的 Provider Base URL".into());
    }

    let mut last_err = String::from("未能从 Provider API 获取模型列表");
    for url in candidates {
        // Each candidate gets up to MAX_DISCOVERY_ATTEMPTS total attempts. A
        // transient failure is retried with backoff; otherwise (or after the
        // last attempt) we fall through to the next candidate URL.
        for attempt in 0..retry::MAX_DISCOVERY_ATTEMPTS {
            let mut req = http
                .get(&url)
                .header("accept", "application/json")
                .timeout(Duration::from_secs(6));
            if default_protocol == WireProtocol::AnthropicMessages
                && !provider.starts_with("deepseek")
            {
                req = req.header("anthropic-version", "2023-06-01");
            }
            for (k, v) in auth_headers {
                req = req.header(k.as_str(), v.as_str());
            }

            let resp = match req.send().await {
                Ok(resp) => resp,
                Err(e) => {
                    last_err = format!("无法连接 {url}: {e}");
                    if retry::is_transient_reqwest_error(&e)
                        && retry::attempts_remain(attempt, retry::MAX_DISCOVERY_ATTEMPTS)
                    {
                        tokio::time::sleep(retry::backoff_delay(attempt)).await;
                        continue;
                    }
                    break;
                }
            };

            let status = resp.status();
            if !status.is_success() {
                let snippet: String = resp
                    .text()
                    .await
                    .unwrap_or_default()
                    .chars()
                    .take(180)
                    .collect();
                last_err = format!("{url} 返回 HTTP {status}: {snippet}");
                if retry::is_retryable_status(status)
                    && retry::attempts_remain(attempt, retry::MAX_DISCOVERY_ATTEMPTS)
                {
                    tokio::time::sleep(retry::backoff_delay(attempt)).await;
                    continue;
                }
                break;
            }

            let text = match resp.text().await {
                Ok(text) => text,
                Err(e) => {
                    last_err = format!("无法连接 {url}: {e}");
                    if retry::is_transient_response_error(&e)
                        && retry::attempts_remain(attempt, retry::MAX_DISCOVERY_ATTEMPTS)
                    {
                        tokio::time::sleep(retry::backoff_delay(attempt)).await;
                        continue;
                    }
                    break;
                }
            };

            match serde_json::from_str::<Value>(&text) {
                Ok(json_body) => {
                    let parsed = parse_provider_models_json(
                        provider,
                        provider_label,
                        default_protocol,
                        &json_body,
                    );
                    if !parsed.is_empty() {
                        return Ok(parsed);
                    }
                    last_err = format!("{url} 返回成功但未解析到可用对话模型");
                }
                Err(e) => {
                    last_err = format!("{url} 返回的不是有效 JSON：{e}");
                }
            }
            break;
        }
    }
    Err(last_err)
}
