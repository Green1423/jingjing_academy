use crate::types::{ModelDescriptor, ReasoningEffort, WireProtocol};
use serde_json::Value;
use std::collections::HashSet;
use std::time::Duration;

const CANONICAL_EFFORT_ORDER: [ReasoningEffort; 7] = [
    ReasoningEffort::Off,
    ReasoningEffort::Minimal,
    ReasoningEffort::Low,
    ReasoningEffort::Medium,
    ReasoningEffort::High,
    ReasoningEffort::Xhigh,
    ReasoningEffort::Max,
];

/// Builds candidate `GET /models` listing URLs for a provider (aligned with `dsh` `listing.ts` & `discovery.ts`).
pub fn model_listing_urls(provider: &str, base_url: &str, protocol: WireProtocol) -> Vec<String> {
    let trimmed = base_url.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return vec![];
    }
    let mut urls = Vec::new();
    let mut push_unique = |u: String| {
        if !urls.contains(&u) {
            urls.push(u);
        }
    };

    if provider.starts_with("deepseek") {
        // Exact dsh `modelListingURL(baseURL)`: `/models` at the origin of `baseURL`
        if let Ok(parsed) = reqwest::Url::parse(trimmed) {
            let origin = parsed.origin().ascii_serialization();
            if !origin.is_empty() && origin != "null" {
                push_unique(format!("{origin}/models"));
            }
        }
        push_unique(format!("{trimmed}/models"));
        return urls;
    }

    match protocol {
        WireProtocol::AnthropicMessages => {
            let root = trimmed.strip_suffix("/v1").unwrap_or(trimmed);
            push_unique(format!("{root}/v1/models?limit=1000"));
            push_unique(format!("{trimmed}/models"));
        }
        WireProtocol::OpenAiCompletions => {
            push_unique(format!("{trimmed}/models"));
            if !trimmed.ends_with("/v1") {
                push_unique(format!("{trimmed}/v1/models"));
            }
        }
    }
    urls
}

fn parse_effort_token(raw: &str) -> Option<ReasoningEffort> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "off" | "none" | "disabled" | "false" => Some(ReasoningEffort::Off),
        "minimal" | "min" => Some(ReasoningEffort::Minimal),
        "low" => Some(ReasoningEffort::Low),
        "medium" | "med" | "normal" | "default" => Some(ReasoningEffort::Medium),
        "high" => Some(ReasoningEffort::High),
        "xhigh" | "extra_high" | "extra-high" | "very_high" => Some(ReasoningEffort::Xhigh),
        "max" | "maximum" => Some(ReasoningEffort::Max),
        _ => None,
    }
}

fn parse_effort_array(val: &Value) -> Option<Vec<ReasoningEffort>> {
    let arr = val.as_array()?;
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for item in arr {
        let token = item
            .as_str()
            .or_else(|| item.get("id").and_then(Value::as_str))
            .or_else(|| item.get("value").and_then(Value::as_str))
            .or_else(|| item.get("name").and_then(Value::as_str));
        if let Some(t) = token.and_then(parse_effort_token) {
            if seen.insert(t) {
                out.push(t);
            }
        }
    }
    if out.is_empty() {
        None
    } else {
        out.sort_by_key(|e| {
            CANONICAL_EFFORT_ORDER
                .iter()
                .position(|c| c == e)
                .unwrap_or(99)
        });
        Some(out)
    }
}

fn parse_thinking_level_map(val: &Value) -> Option<Vec<ReasoningEffort>> {
    let obj = val.as_object()?;
    let mut out = Vec::new();
    for level in CANONICAL_EFFORT_ORDER {
        let key = match level {
            ReasoningEffort::Off => "off",
            ReasoningEffort::Minimal => "minimal",
            ReasoningEffort::Low => "low",
            ReasoningEffort::Medium => "medium",
            ReasoningEffort::High => "high",
            ReasoningEffort::Xhigh => "xhigh",
            ReasoningEffort::Max => "max",
        };
        if let Some(v) = obj.get(key) {
            if !v.is_null() && v.as_bool() != Some(false) {
                out.push(level);
            }
        }
    }
    if out.is_empty() {
        None
    } else {
        Some(out)
    }
}

fn extract_u64(entry: &Value, pointers: &[&str]) -> Option<u64> {
    for ptr in pointers {
        if let Some(v) = entry.pointer(ptr).and_then(Value::as_u64) {
            if v > 0 {
                return Some(v);
            }
        }
    }
    None
}

fn extract_str<'a>(entry: &'a Value, pointers: &[&str]) -> Option<&'a str> {
    for ptr in pointers {
        if let Some(s) = entry.pointer(ptr).and_then(Value::as_str) {
            let t = s.trim();
            if !t.is_empty() {
                return Some(t);
            }
        }
    }
    None
}

fn is_non_chat_model(id: &str, entry: &Value) -> bool {
    let lower = id.to_ascii_lowercase();
    if lower.contains("embedding")
        || lower.starts_with("text-embedding")
        || lower.starts_with("whisper")
        || lower.starts_with("tts-")
        || lower.starts_with("dall-e")
        || lower.contains("moderation")
        || lower.contains("rerank")
        || lower.starts_with("babbage")
        || lower.starts_with("davinci")
    {
        return true;
    }
    if let Some(model_type) = entry.get("type").and_then(Value::as_str) {
        if matches!(
            model_type.to_ascii_lowercase().as_str(),
            "embedding" | "embeddings" | "audio" | "image" | "video" | "moderation" | "rerank"
        ) {
            return true;
        }
    }
    if let Some(outputs) = entry
        .get("output_modalities")
        .or_else(|| entry.pointer("/modalities/output"))
        .and_then(Value::as_array)
    {
        let has_text = outputs
            .iter()
            .filter_map(Value::as_str)
            .any(|m| m.eq_ignore_ascii_case("text") || m.to_ascii_lowercase().starts_with("text/"));
        if !outputs.is_empty() && !has_text {
            return true;
        }
    }
    if let Some(methods) = entry
        .get("supportedGenerationMethods")
        .and_then(Value::as_array)
    {
        let has_gen = methods
            .iter()
            .filter_map(Value::as_str)
            .any(|m| m == "generateContent");
        if !methods.is_empty() && !has_gen {
            return true;
        }
    }
    false
}

/// Resolves `(supports_reasoning, supported_efforts, default_effort)` dynamically from an API model entry.
fn resolve_model_efforts(
    provider: &str,
    model_id: &str,
    entry: &Value,
) -> (bool, Vec<ReasoningEffort>, Option<ReasoningEffort>) {
    // 1. Explicit effort list declared by the Provider API
    //    Includes OpenCode Go (`capabilities.reasoning.effort`), OpenAI/gateways, and DeepSeek formats.
    let explicit_pointers = [
        "/capabilities/reasoning/effort",
        "/capabilities/reasoning/efforts",
        "/capabilities/reasoning/levels",
        "/capabilities/reasoning/supported_efforts",
        "/capabilities/reasoning/supportedEfforts",
        "/reasoning/effort",
        "/reasoning/efforts",
        "/reasoning/levels",
        "/reasoning/supported_efforts",
        "/reasoning/supportedEfforts",
        "/supported_reasoning_efforts",
        "/supportedReasoningEfforts",
        "/reasoning_efforts",
        "/reasoningEfforts",
        "/thinking_levels",
        "/thinkingLevels",
        "/supported_thinking_levels",
        "/supportedThinkingLevels",
        "/efforts",
        "/api_capabilities/anthropic_messages/reasoning_efforts",
        "/api_capabilities/anthropic_messages/efforts",
        "/api_capabilities/reasoning_efforts",
        "/capabilities/reasoning_efforts",
    ];
    let explicit_default = extract_str(
        entry,
        &[
            "/capabilities/reasoning/default/value",
            "/capabilities/reasoning/default",
            "/capabilities/reasoning/default_effort",
            "/capabilities/reasoning/defaultEffort",
            "/reasoning/default/value",
            "/reasoning/default",
            "/reasoning/default_effort",
            "/reasoning/defaultEffort",
            "/default_reasoning_effort",
            "/defaultReasoningEffort",
            "/default_effort",
            "/defaultEffort",
            "/api_capabilities/anthropic_messages/default_effort",
        ],
    )
    .and_then(parse_effort_token);

    let reasoning_toggle = entry
        .pointer("/capabilities/reasoning/toggle")
        .and_then(Value::as_bool)
        .or_else(|| entry.pointer("/reasoning/toggle").and_then(Value::as_bool))
        .unwrap_or(false);

    for ptr in explicit_pointers {
        if let Some(val) = entry.pointer(ptr) {
            if let Some(mut efforts) = parse_effort_array(val) {
                if reasoning_toggle && !efforts.contains(&ReasoningEffort::Off) {
                    efforts.insert(0, ReasoningEffort::Off);
                }
                let supports = efforts.iter().any(|e| *e != ReasoningEffort::Off);
                let def = explicit_default
                    .filter(|d| efforts.contains(d))
                    .or_else(|| {
                        if efforts.contains(&ReasoningEffort::High) {
                            Some(ReasoningEffort::High)
                        } else if efforts.contains(&ReasoningEffort::Medium) {
                            Some(ReasoningEffort::Medium)
                        } else {
                            efforts.last().copied()
                        }
                    });
                return (supports, efforts, def);
            }
        }
    }

    // 2. `thinking_level_map` / `thinkingLevelMap`
    if let Some(map_val) = entry
        .get("thinking_level_map")
        .or_else(|| entry.get("thinkingLevelMap"))
    {
        if let Some(efforts) = parse_thinking_level_map(map_val) {
            let supports = efforts.iter().any(|e| *e != ReasoningEffort::Off);
            let def = explicit_default
                .filter(|d| efforts.contains(d))
                .or_else(|| efforts.last().copied());
            return (supports, efforts, def);
        }
    }

    // 3. Explicit `api_capabilities.anthropic_messages.thinking`
    if let Some(thinking) = entry
        .pointer("/api_capabilities/anthropic_messages/thinking")
        .and_then(Value::as_str)
    {
        if thinking.eq_ignore_ascii_case("disabled") {
            return (false, vec![ReasoningEffort::Off], Some(ReasoningEffort::Off));
        }
        if thinking.eq_ignore_ascii_case("enabled") {
            let efforts = vec![
                ReasoningEffort::Off,
                ReasoningEffort::Low,
                ReasoningEffort::High,
                ReasoningEffort::Max,
            ];
            let def = explicit_default
                .filter(|d| efforts.contains(d))
                .or(Some(ReasoningEffort::High));
            return (true, efforts, def);
        }
    }

    // 4. OpenRouter / LiteLLM `supported_parameters`
    if let Some(params) = entry.get("supported_parameters").and_then(Value::as_array) {
        let param_strs: Vec<&str> = params.iter().filter_map(Value::as_str).collect();
        if !param_strs.is_empty() {
            let has_reasoning = param_strs.iter().any(|p| {
                matches!(
                    p.to_ascii_lowercase().as_str(),
                    "reasoning" | "reasoning_effort" | "include_reasoning" | "thinking"
                )
            });
            if !has_reasoning {
                return (false, vec![ReasoningEffort::Off], Some(ReasoningEffort::Off));
            }
            let efforts = if provider.starts_with("deepseek") {
                vec![
                    ReasoningEffort::Off,
                    ReasoningEffort::Low,
                    ReasoningEffort::High,
                    ReasoningEffort::Max,
                ]
            } else {
                vec![
                    ReasoningEffort::Off,
                    ReasoningEffort::Low,
                    ReasoningEffort::Medium,
                    ReasoningEffort::High,
                ]
            };
            return (
                true,
                efforts,
                explicit_default.or(Some(ReasoningEffort::High)),
            );
        }
    }

    // 5. Explicit boolean / object reasoning capability flag
    //    Handles both `{ "reasoning": true }` and OpenCode Go `{ "capabilities": { "reasoning": { "supported": true, "toggle": true, "budget": {...} } } }`
    let bool_flag = entry
        .pointer("/capabilities/reasoning/supported")
        .and_then(Value::as_bool)
        .or_else(|| entry.pointer("/reasoning/supported").and_then(Value::as_bool))
        .or_else(|| entry.get("reasoning").and_then(Value::as_bool))
        .or_else(|| entry.get("supports_reasoning").and_then(Value::as_bool))
        .or_else(|| entry.get("supportsReasoning").and_then(Value::as_bool))
        .or_else(|| entry.pointer("/capabilities/reasoning").and_then(Value::as_bool))
        .or_else(|| entry.pointer("/capabilities/thinking").and_then(Value::as_bool));

    if let Some(flag) = bool_flag {
        if !flag {
            return (false, vec![ReasoningEffort::Off], Some(ReasoningEffort::Off));
        }
        let has_budget = entry
            .pointer("/capabilities/reasoning/budget")
            .or_else(|| entry.pointer("/reasoning/budget"))
            .and_then(Value::as_object)
            .is_some();
        let has_nested_supported = entry
            .pointer("/capabilities/reasoning/supported")
            .and_then(Value::as_bool)
            .is_some();

        let efforts = if provider.starts_with("deepseek") {
            vec![
                ReasoningEffort::Off,
                ReasoningEffort::Low,
                ReasoningEffort::High,
                ReasoningEffort::Max,
            ]
        } else if has_budget {
            if reasoning_toggle {
                vec![
                    ReasoningEffort::Off,
                    ReasoningEffort::Low,
                    ReasoningEffort::Medium,
                    ReasoningEffort::High,
                ]
            } else {
                vec![
                    ReasoningEffort::Low,
                    ReasoningEffort::Medium,
                    ReasoningEffort::High,
                ]
            }
        } else if reasoning_toggle {
            vec![ReasoningEffort::Off, ReasoningEffort::High]
        } else if has_nested_supported {
            // Provider explicitly declared `{ supported: true }` without effort list or toggle:
            // reasoning is always active at High.
            vec![ReasoningEffort::High]
        } else {
            vec![
                ReasoningEffort::Off,
                ReasoningEffort::Low,
                ReasoningEffort::Medium,
                ReasoningEffort::High,
            ]
        };
        let def = explicit_default
            .filter(|d| efforts.contains(d))
            .or_else(|| {
                if efforts.contains(&ReasoningEffort::High) {
                    Some(ReasoningEffort::High)
                } else {
                    efforts.last().copied()
                }
            });
        return (true, efforts, def);
    }

    // 6. Fallback heuristic ONLY when the endpoint returns minimal `{ id, object: "model" }`
    let lower = model_id.to_ascii_lowercase();
    if provider.starts_with("deepseek") {
        let has_anthropic_caps = entry
            .pointer("/api_capabilities/anthropic_messages")
            .and_then(Value::as_object)
            .is_some();
        if has_anthropic_caps
            || lower.contains("flash")
            || lower.contains("v4")
            || lower.contains("reasoner")
            || lower.contains("r1")
        {
            return (
                true,
                vec![
                    ReasoningEffort::Off,
                    ReasoningEffort::Low,
                    ReasoningEffort::High,
                    ReasoningEffort::Max,
                ],
                explicit_default.or(Some(ReasoningEffort::High)),
            );
        }
        return (false, vec![ReasoningEffort::Off], Some(ReasoningEffort::Off));
    }

    if lower.starts_with("claude-sonnet-4")
        || lower.starts_with("claude-opus-4")
        || lower.starts_with("claude-4")
        || lower.contains("claude-3-7")
        || lower.contains("claude-3.7")
    {
        return (
            true,
            vec![
                ReasoningEffort::Off,
                ReasoningEffort::Low,
                ReasoningEffort::Medium,
                ReasoningEffort::High,
                ReasoningEffort::Max,
            ],
            explicit_default.or(Some(ReasoningEffort::High)),
        );
    }

    if lower.starts_with("o1")
        || lower.starts_with("o3")
        || lower.starts_with("o4")
        || lower.starts_with("gpt-5")
        || lower.contains("kimi-k2")
        || lower.contains("glm-5")
        || lower.contains("glm-4.5")
        || lower.contains("minimax-m2")
        || lower.contains("deepseek-r1")
        || lower.contains("deepseek-reasoner")
        || lower.contains("qwq")
        || lower.contains("qwen3")
        || lower.contains("thinking")
        || lower.contains("reasoner")
        || lower.contains("gemini-2.5")
        || lower.contains("gemini-3")
    {
        return (
            true,
            vec![
                ReasoningEffort::Off,
                ReasoningEffort::Low,
                ReasoningEffort::Medium,
                ReasoningEffort::High,
            ],
            explicit_default.or(Some(ReasoningEffort::High)),
        );
    }

    (false, vec![ReasoningEffort::Off], Some(ReasoningEffort::Off))
}

fn infer_protocol_for_entry(
    provider: &str,
    model_id: &str,
    default_protocol: WireProtocol,
    entry: &Value,
) -> WireProtocol {
    if provider.starts_with("deepseek") {
        return WireProtocol::AnthropicMessages;
    }
    if entry
        .pointer("/api_capabilities/anthropic_messages")
        .and_then(Value::as_object)
        .is_some()
    {
        return WireProtocol::AnthropicMessages;
    }
    if let Some(rec) = entry.get("recommended_api").and_then(Value::as_str) {
        match rec.to_ascii_lowercase().as_str() {
            "messages" | "anthropic-messages" | "anthropic_messages" => {
                return WireProtocol::AnthropicMessages;
            }
            "chat-completions" | "chat_completions" | "openai-completions" => {
                return WireProtocol::OpenAiCompletions;
            }
            _ => {}
        }
    }
    if let Some(api_obj) = entry.get("api").and_then(Value::as_object) {
        if api_obj.contains_key("messages") && !api_obj.contains_key("chat-completions") {
            return WireProtocol::AnthropicMessages;
        }
        if api_obj.contains_key("chat-completions") {
            return WireProtocol::OpenAiCompletions;
        }
    }
    if provider == "opencode-go" {
        let lower = model_id.to_ascii_lowercase();
        if lower.starts_with("claude") || lower.starts_with("minimax") {
            return WireProtocol::AnthropicMessages;
        }
        return WireProtocol::OpenAiCompletions;
    }
    default_protocol
}

/// Decodes any standard Provider `/models` JSON body (`data[]`, `models{}`, or `models[]`)
/// into rich `ModelDescriptor`s with dynamically parsed `supported_efforts` & `default_effort`.
pub fn parse_provider_models_json(
    provider: &str,
    provider_label: Option<&str>,
    default_protocol: WireProtocol,
    body: &Value,
) -> Vec<ModelDescriptor> {
    let mut raw_rows: Vec<(Option<String>, &Value)> = Vec::new();
    if let Some(arr) = body.get("data").and_then(Value::as_array) {
        for row in arr {
            raw_rows.push((None, row));
        }
    } else if let Some(obj) = body.get("models").and_then(Value::as_object) {
        for (k, v) in obj {
            if v.is_object() {
                raw_rows.push((Some(k.clone()), v));
            }
        }
    } else if let Some(arr) = body.get("models").and_then(Value::as_array) {
        for row in arr {
            raw_rows.push((None, row));
        }
    } else if let Some(arr) = body.as_array() {
        for row in arr {
            raw_rows.push((None, row));
        }
    }

    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for (key_hint, entry) in raw_rows {
        let raw_id = key_hint
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .or_else(|| extract_str(entry, &["/id", "/model", "/name"]))
            .unwrap_or("");
        let id = raw_id.strip_prefix("models/").unwrap_or(raw_id).trim();
        if id.is_empty() || !seen.insert(id.to_string()) {
            continue;
        }
        if is_non_chat_model(id, entry) {
            continue;
        }

        let base_name = extract_str(entry, &["/name", "/display_name", "/displayName"])
            .unwrap_or(id)
            .to_string();
        let display_name = match provider_label {
            Some(lbl) if !lbl.trim().is_empty() && !base_name.contains(lbl) => {
                format!("{base_name} ({lbl})")
            }
            _ => base_name,
        };

        let context_window = extract_u64(
            entry,
            &[
                "/context_window",
                "/contextWindow",
                "/context_length",
                "/max_input_tokens",
                "/inputTokenLimit",
                "/limit/context",
            ],
        )
        .unwrap_or(if provider.starts_with("deepseek") {
            1_048_576
        } else {
            128_000
        });

        let max_output_tokens = extract_u64(
            entry,
            &[
                "/max_output_tokens",
                "/maxOutputTokens",
                "/max_tokens",
                "/maxTokens",
                "/outputTokenLimit",
                "/limit/output",
                "/top_provider/max_completion_tokens",
            ],
        );

        let input_modalities: Vec<String> = entry
            .get("input_modalities")
            .or_else(|| entry.pointer("/architecture/input_modalities"))
            .or_else(|| entry.pointer("/modalities/input"))
            .and_then(Value::as_array)
            .map(|arr| {
                let mut seen_mod = HashSet::new();
                let mut mods = Vec::new();
                for s in arr.iter().filter_map(Value::as_str) {
                    let lower = s.to_ascii_lowercase();
                    let norm = lower.split('/').next().unwrap_or(&lower).to_string();
                    if !norm.is_empty() && seen_mod.insert(norm.clone()) {
                        mods.push(norm);
                    }
                }
                mods
            })
            .filter(|v: &Vec<String>| !v.is_empty())
            .unwrap_or_else(|| vec!["text".into()]);

        let supports_in_history_system = entry
            .pointer("/api_capabilities/anthropic_messages/system_prompt_update")
            .and_then(Value::as_str)
            .map(|s| s == "in-history")
            .or_else(|| {
                entry
                    .pointer("/capabilities/system_updates")
                    .and_then(Value::as_bool)
            })
            .unwrap_or(provider.starts_with("deepseek"));

        let (supports_reasoning, supported_efforts, default_effort) =
            resolve_model_efforts(provider, id, entry);
        let protocol = infer_protocol_for_entry(provider, id, default_protocol, entry);

        out.push(ModelDescriptor {
            provider: provider.to_string(),
            id: id.to_string(),
            name: display_name,
            context_window,
            supports_reasoning,
            supported_efforts,
            default_effort,
            max_output_tokens,
            input_modalities,
            supports_in_history_system,
            protocol,
            from_api: true,
        });
    }

    out
}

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
        let mut req = http
            .get(&url)
            .header("accept", "application/json")
            .timeout(Duration::from_secs(6));
        if default_protocol == WireProtocol::AnthropicMessages && !provider.starts_with("deepseek") {
            req = req.header("anthropic-version", "2023-06-01");
        }
        for (k, v) in auth_headers {
            req = req.header(k.as_str(), v.as_str());
        }
        match req.send().await {
            Ok(resp) if resp.status().is_success() => {
                let text = resp.text().await.unwrap_or_default();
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
            }
            Ok(resp) => {
                let status = resp.status();
                let snippet: String = resp
                    .text()
                    .await
                    .unwrap_or_default()
                    .chars()
                    .take(180)
                    .collect();
                last_err = format!("{url} 返回 HTTP {status}: {snippet}");
            }
            Err(e) => {
                last_err = format!("无法连接 {url}: {e}");
            }
        }
    }
    Err(last_err)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn parses_deepseek_official_models_and_efforts() {
        let body = json!({
            "object": "list",
            "data": [
                {
                    "id": "deepseek-flash",
                    "name": "DeepSeek-V4.1-Flash",
                    "context_window": 1048576,
                    "max_output_tokens": 65536,
                    "input_modalities": ["text", "image"],
                    "output_modalities": ["text"],
                    "api_capabilities": {
                        "anthropic_messages": {
                            "system_prompt_update": "in-history",
                            "tool_update": "addition-only"
                        }
                    }
                },
                {
                    "id": "deepseek-v4-pro",
                    "name": "DeepSeek-V4-Pro",
                    "context_window": 1048576,
                    "api_capabilities": {
                        "anthropic_messages": {
                            "thinking": "enabled",
                            "reasoning_efforts": ["low", "high", "max"]
                        }
                    }
                }
            ]
        });

        let models = parse_provider_models_json(
            "deepseek-official",
            None,
            WireProtocol::AnthropicMessages,
            &body,
        );
        assert_eq!(models.len(), 2);
        assert!(models[0].from_api);
        assert_eq!(models[0].context_window, 1_048_576);
        assert!(models[0].supports_in_history_system);
        assert_eq!(
            models[0].supported_efforts,
            vec![
                ReasoningEffort::Off,
                ReasoningEffort::Low,
                ReasoningEffort::High,
                ReasoningEffort::Max
            ]
        );
        assert_eq!(
            models[1].supported_efforts,
            vec![
                ReasoningEffort::Low,
                ReasoningEffort::High,
                ReasoningEffort::Max
            ]
        );
    }

    #[test]
    fn parses_gateway_explicit_efforts_and_filters_embeddings() {
        let body = json!({
            "data": [
                {
                    "id": "text-embedding-3-large",
                    "object": "model"
                },
                {
                    "id": "gpt-4o-mini",
                    "name": "GPT-4o mini",
                    "context_length": 128000,
                    "supported_parameters": ["temperature", "tools"]
                },
                {
                    "id": "custom-thinker",
                    "display_name": "Custom Thinker",
                    "context_window": 256000,
                    "reasoning": {
                        "efforts": [
                            { "id": "off", "name": "Off" },
                            { "id": "minimal", "name": "Minimal" },
                            { "id": "medium", "name": "Medium" },
                            { "id": "high", "name": "High" }
                        ],
                        "default_effort": "medium"
                    }
                }
            ]
        });

        let models = parse_provider_models_json(
            "custom-gw",
            Some("MyGW"),
            WireProtocol::OpenAiCompletions,
            &body,
        );
        assert_eq!(models.len(), 2);
        assert_eq!(models[0].id, "gpt-4o-mini");
        assert!(!models[0].supports_reasoning);
        assert_eq!(models[0].supported_efforts, vec![ReasoningEffort::Off]);

        assert_eq!(models[1].id, "custom-thinker");
        assert!(models[1].supports_reasoning);
        assert_eq!(
            models[1].supported_efforts,
            vec![
                ReasoningEffort::Off,
                ReasoningEffort::Minimal,
                ReasoningEffort::Medium,
                ReasoningEffort::High
            ]
        );
        assert_eq!(models[1].default_effort, Some(ReasoningEffort::Medium));
    }

    #[test]
    fn parses_opencode_go_live_schema_efforts_toggle_and_protocol() {
        let body = json!({
            "object": "list",
            "data": [
                {
                    "id": "deepseek-v4.1-flash",
                    "name": "DeepSeek V4.1 Flash 1214",
                    "type": "chat",
                    "modalities": { "input": ["text", "image/jpeg", "image/png"], "output": ["text"] },
                    "capabilities": {
                        "reasoning": { "supported": true, "effort": ["low", "high", "max"] },
                        "system_updates": true
                    },
                    "limit": { "context": 1000000, "output": 384000 },
                    "recommended_api": "chat-completions"
                },
                {
                    "id": "claude-haiku-5-5",
                    "name": "Claude Haiku 5.5",
                    "type": "chat",
                    "capabilities": {
                        "reasoning": { "supported": true, "toggle": true, "effort": ["low", "medium", "high", "xhigh", "max"] },
                        "system_updates": true
                    },
                    "limit": { "context": 1000000, "output": 128000 },
                    "recommended_api": "messages"
                },
                {
                    "id": "gpt-6-luna",
                    "name": "GPT-6 Luna",
                    "type": "chat",
                    "capabilities": {
                        "reasoning": { "supported": true, "effort": ["none", "low", "medium", "high", "xhigh", "max"] }
                    },
                    "limit": { "context": 1050000, "output": 128000 },
                    "recommended_api": "responses"
                },
                {
                    "id": "kimi-k3.1-pro",
                    "name": "Kimi K3.1 Pro",
                    "type": "chat",
                    "capabilities": {
                        "reasoning": { "supported": true, "default": { "type": "effort", "value": "max" }, "effort": ["low", "high", "max"] }
                    },
                    "recommended_api": "chat-completions"
                },
                {
                    "id": "minimax-m3",
                    "name": "MiniMax-M3",
                    "type": "chat",
                    "capabilities": {
                        "reasoning": { "supported": true, "toggle": true }
                    },
                    "recommended_api": "messages"
                },
                {
                    "id": "qwen3.7-plus",
                    "name": "Qwen3.7 Plus",
                    "type": "chat",
                    "capabilities": {
                        "reasoning": { "supported": true, "toggle": true, "budget": { "max": 262144 } }
                    },
                    "recommended_api": "messages"
                },
                {
                    "id": "mimo-v2.6-flash",
                    "name": "MiMo-V2.6-Flash",
                    "type": "chat",
                    "capabilities": {
                        "reasoning": { "supported": true }
                    },
                    "recommended_api": "chat-completions"
                },
                {
                    "id": "jev-1.14",
                    "name": "Jev 1.14",
                    "type": "chat",
                    "capabilities": {
                        "reasoning": { "supported": false }
                    },
                    "recommended_api": "chat-completions"
                },
                {
                    "id": "qwen3-embedding-8b",
                    "name": "Qwen3 Embedding 8B",
                    "type": "embedding",
                    "capabilities": { "reasoning": { "supported": false } }
                }
            ]
        });

        let models = parse_provider_models_json(
            "opencode-go",
            Some("opencode-go"),
            WireProtocol::OpenAiCompletions,
            &body,
        );
        assert_eq!(models.len(), 8);

        let ds = models.iter().find(|m| m.id == "deepseek-v4.1-flash").unwrap();
        assert_eq!(ds.supported_efforts, vec![ReasoningEffort::Low, ReasoningEffort::High, ReasoningEffort::Max]);
        assert_eq!(ds.input_modalities, vec!["text", "image"]);
        assert_eq!(ds.protocol, WireProtocol::OpenAiCompletions);
        assert!(ds.supports_in_history_system);

        let claude = models.iter().find(|m| m.id == "claude-haiku-5-5").unwrap();
        assert_eq!(
            claude.supported_efforts,
            vec![
                ReasoningEffort::Off,
                ReasoningEffort::Low,
                ReasoningEffort::Medium,
                ReasoningEffort::High,
                ReasoningEffort::Xhigh,
                ReasoningEffort::Max
            ]
        );
        assert_eq!(claude.protocol, WireProtocol::AnthropicMessages);

        let gpt = models.iter().find(|m| m.id == "gpt-6-luna").unwrap();
        assert_eq!(
            gpt.supported_efforts,
            vec![
                ReasoningEffort::Off,
                ReasoningEffort::Low,
                ReasoningEffort::Medium,
                ReasoningEffort::High,
                ReasoningEffort::Xhigh,
                ReasoningEffort::Max
            ]
        );

        let kimi = models.iter().find(|m| m.id == "kimi-k3.1-pro").unwrap();
        assert_eq!(kimi.default_effort, Some(ReasoningEffort::Max));

        let mm3 = models.iter().find(|m| m.id == "minimax-m3").unwrap();
        assert_eq!(mm3.supported_efforts, vec![ReasoningEffort::Off, ReasoningEffort::High]);
        assert_eq!(mm3.protocol, WireProtocol::AnthropicMessages);

        let q37 = models.iter().find(|m| m.id == "qwen3.7-plus").unwrap();
        assert_eq!(
            q37.supported_efforts,
            vec![ReasoningEffort::Off, ReasoningEffort::Low, ReasoningEffort::Medium, ReasoningEffort::High]
        );
        assert_eq!(q37.protocol, WireProtocol::AnthropicMessages);

        let mimo = models.iter().find(|m| m.id == "mimo-v2.6-flash").unwrap();
        assert!(mimo.supports_reasoning);
        assert_eq!(mimo.supported_efforts, vec![ReasoningEffort::High]);

        let jev = models.iter().find(|m| m.id == "jev-1.14").unwrap();
        assert!(!jev.supports_reasoning);
        assert_eq!(jev.supported_efforts, vec![ReasoningEffort::Off]);
    }
}
