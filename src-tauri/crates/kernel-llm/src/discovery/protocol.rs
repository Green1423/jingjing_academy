//! Wire protocol inference from Provider model entry metadata.

use crate::types::WireProtocol;
use serde_json::Value;

pub(super) fn infer_protocol_for_entry(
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
