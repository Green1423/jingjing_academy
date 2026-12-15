//! Regression tests for Provider model discovery parsing.

use super::parse_provider_models_json;
use crate::types::{ReasoningEffort, WireProtocol};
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
