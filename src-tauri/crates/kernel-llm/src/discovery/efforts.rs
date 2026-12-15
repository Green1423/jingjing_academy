//! Reasoning effort capability, list, and default resolution from API model metadata.

use super::fields::extract_str;
use crate::types::ReasoningEffort;
use serde_json::Value;
use std::collections::HashSet;

const CANONICAL_EFFORT_ORDER: [ReasoningEffort; 7] = [
    ReasoningEffort::Off,
    ReasoningEffort::Minimal,
    ReasoningEffort::Low,
    ReasoningEffort::Medium,
    ReasoningEffort::High,
    ReasoningEffort::Xhigh,
    ReasoningEffort::Max,
];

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

/// Resolves `(supports_reasoning, supported_efforts, default_effort)` dynamically from an API model entry.
pub(super) fn resolve_model_efforts(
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
