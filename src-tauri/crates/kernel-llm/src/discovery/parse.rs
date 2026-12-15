//! Provider `/models` JSON parsing into `ModelDescriptor`s.

use super::efforts::resolve_model_efforts;
use super::fields::{extract_str, extract_u64};
use super::protocol::infer_protocol_for_entry;
use crate::types::{ModelDescriptor, WireProtocol};
use serde_json::Value;
use std::collections::HashSet;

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
