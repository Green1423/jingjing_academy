//! Model-context token budgeting for automatic history compaction.
//!
//! Providers do not share one tokenizer, so prompt size is estimated with a
//! deterministic, cheap heuristic: one token per CJK character, roughly four
//! other characters per token, plus small per-message / per-tool-call overheads.
//! The same estimate drives both the absolute trigger (80% of the usable window
//! after reserving the model's output budget) and the tail budget kept verbatim
//! by compaction (`contextWindow * 16%`, DSH's default retainRatio).

use crate::RuntimeConfig;
use kernel_llm::types::{ContentBlock, Message, ToolSchema};

/// Window used when a config predates `contextWindow` (or stores 0).
pub(crate) const LEGACY_CONTEXT_WINDOW: u64 = 1_048_576;
/// Default output reserve is `min(contextWindow / 4, 65_536)`.
const DEFAULT_OUTPUT_RESERVE_CAP: u64 = 65_536;
/// Auto compaction fires once the estimated prompt exceeds this share of the usable window.
const AUTO_COMPACT_PERCENT: u64 = 80;
/// DSH's default retainRatio: the newest tail is kept within 16% of the window.
const TAIL_RETAIN_PERCENT: u64 = 16;
const MESSAGE_OVERHEAD_TOKENS: u64 = 4;
const TOOL_CALL_OVERHEAD_TOKENS: u64 = 8;
/// Images are billed by dimensions by real providers; `Message` only carries base64
/// bytes, so use a flat conservative estimate instead of counting the payload.
const IMAGE_TOKEN_ESTIMATE: u64 = 1_600;

pub(crate) fn effective_context_window(cfg: &RuntimeConfig) -> u64 {
    if cfg.context_window == 0 {
        LEGACY_CONTEXT_WINDOW
    } else {
        cfg.context_window
    }
}

/// Tokens held back for the model's reply. Explicit `maxOutputTokens` wins;
/// otherwise reserve `min(window / 4, 65_536)` so large windows leave a sane
/// amount of room while small windows stay usable.
pub(crate) fn output_token_reserve(cfg: &RuntimeConfig) -> u64 {
    let window = effective_context_window(cfg);
    let reserve = match cfg.max_output_tokens {
        Some(tokens) if tokens > 0 => tokens,
        _ => (window / 4).min(DEFAULT_OUTPUT_RESERVE_CAP),
    };
    // Never reserve the entire window (a malformed config), keep at least 1 prompt token.
    reserve.min(window.saturating_sub(1))
}

/// Prompt budget after subtracting the reply reserve.
pub(crate) fn usable_prompt_tokens(cfg: &RuntimeConfig) -> u64 {
    effective_context_window(cfg)
        .saturating_sub(output_token_reserve(cfg))
        .max(1)
}

/// The prompt reserve is a compaction threshold, not a model limit. Only use a
/// larger continuation budget when the model explicitly advertises room for it.
pub(crate) fn request_output_tokens(cfg: &RuntimeConfig, continuing: bool) -> u32 {
    let base = crate::max_tokens_for_effort(cfg.reasoning_effort);
    let target = match cfg.max_output_tokens.filter(|&n| n > 0) {
        Some(limit) => limit.min(u64::from(if continuing { base * 2 } else { base })),
        None => u64::from(base),
    };
    target.min(effective_context_window(cfg).saturating_sub(1)).max(1) as u32
}

fn percent_of(value: u64, percent: u64) -> u64 {
    ((value as u128 * percent as u128) / 100).min(u64::MAX as u128) as u64
}

/// Estimated prompt size at which automatic compaction fires (80% of the usable budget).
pub(crate) fn compaction_trigger_tokens(cfg: &RuntimeConfig) -> u64 {
    percent_of(usable_prompt_tokens(cfg), AUTO_COMPACT_PERCENT).max(1)
}

/// Token budget for the trailing messages kept verbatim (16% of the window,
/// capped at the usable prompt budget for extreme `maxOutputTokens` configs).
pub(crate) fn compaction_tail_budget_tokens(cfg: &RuntimeConfig) -> u64 {
    let by_ratio = percent_of(effective_context_window(cfg), TAIL_RETAIN_PERCENT);
    by_ratio.min(usable_prompt_tokens(cfg)).max(1)
}

pub(crate) fn should_auto_compact(prompt_tokens: u64, cfg: &RuntimeConfig) -> bool {
    prompt_tokens > compaction_trigger_tokens(cfg)
}

fn is_cjk_like(ch: char) -> bool {
    matches!(
        ch as u32,
        0x1100..=0x11FF        // Hangul Jamo
            | 0x2E80..=0x2FDF  // CJK radicals / Kangxi
            | 0x3000..=0x303F  // CJK punctuation
            | 0x3040..=0x30FF  // Hiragana + Katakana
            | 0x3100..=0x312F
            | 0x31A0..=0x31BF
            | 0x31F0..=0x31FF
            | 0x3400..=0x4DBF  // CJK extension A
            | 0x4E00..=0x9FFF  // CJK unified ideographs
            | 0xA000..=0xA4CF  // Yi
            | 0xAC00..=0xD7A3  // Hangul syllables
            | 0xF900..=0xFAFF  // CJK compatibility ideographs
            | 0xFE30..=0xFE4F
            | 0xFF00..=0xFFEF  // Full-width forms
            | 0x20000..=0x2FA1F
            | 0x30000..=0x323AF
    )
}

/// CJK characters count as one token each; all other text counts as four
/// characters per token (rounded up).
pub(crate) fn estimate_text_tokens(text: &str) -> u64 {
    let mut wide = 0u64;
    let mut other = 0u64;
    for ch in text.chars() {
        if is_cjk_like(ch) {
            wide += 1;
        } else {
            other += 1;
        }
    }
    wide + (other + 3) / 4
}

pub(crate) fn estimate_message_tokens(message: &Message) -> u64 {
    let mut tokens = MESSAGE_OVERHEAD_TOKENS;
    for block in &message.content {
        tokens = tokens.saturating_add(match block {
            ContentBlock::Text { text } => estimate_text_tokens(text),
            ContentBlock::Reasoning { text, signature } => {
                estimate_text_tokens(text)
                    + signature
                        .as_deref()
                        .map(estimate_text_tokens)
                        .unwrap_or(0)
            }
            ContentBlock::ToolCall {
                id,
                name,
                arguments,
            } => {
                TOOL_CALL_OVERHEAD_TOKENS
                    + estimate_text_tokens(id)
                    + estimate_text_tokens(name)
                    + estimate_text_tokens(arguments)
            }
            ContentBlock::Image { .. } => IMAGE_TOKEN_ESTIMATE,
        });
    }
    tokens
}

pub(crate) fn estimate_history_tokens(history: &[Message]) -> u64 {
    history.iter().map(estimate_message_tokens).sum()
}

/// Tool schemas are sent with every request, so count them in the pressure check.
pub(crate) fn estimate_tools_tokens(tools: &[ToolSchema]) -> u64 {
    tools
        .iter()
        .map(|tool| {
            TOOL_CALL_OVERHEAD_TOKENS
                + estimate_text_tokens(&tool.name)
                + estimate_text_tokens(&tool.description)
                + estimate_text_tokens(&tool.parameters.to_string())
        })
        .sum()
}

#[cfg(test)]
mod tests {
    use super::*;
    use kernel_vault::TeachingMode;

    fn cfg_with(window: u64, max_output: Option<u64>) -> RuntimeConfig {
        let mut cfg = RuntimeConfig::default();
        cfg.context_window = window;
        cfg.max_output_tokens = max_output;
        cfg
    }

    #[test]
    fn output_ceiling_respects_advertised_limits_and_only_grows_with_known_headroom() {
        let mut cfg = cfg_with(200_000, Some(16_384));
        assert_eq!(request_output_tokens(&cfg, false), 16_384);
        assert_eq!(request_output_tokens(&cfg, true), 16_384);
        cfg.reasoning_effort = kernel_llm::types::ReasoningEffort::High;
        cfg.max_output_tokens = Some(48_000);
        assert_eq!(request_output_tokens(&cfg, false), 32_768);
        assert_eq!(request_output_tokens(&cfg, true), 48_000);
        cfg.max_output_tokens = None;
        assert_eq!(request_output_tokens(&cfg, true), 32_768);
    }

    #[test]
    fn legacy_window_and_default_output_reserve_drive_the_trigger() {
        let cfg = RuntimeConfig::default();
        assert_eq!(cfg.context_window, LEGACY_CONTEXT_WINDOW);
        assert!(cfg.max_output_tokens.is_none());
        assert_eq!(effective_context_window(&cfg), 1_048_576);
        assert_eq!(output_token_reserve(&cfg), 65_536);
        assert_eq!(usable_prompt_tokens(&cfg), 983_040);
        // 983_040 * 0.8 == 786_432 == the old 75%-of-1MiB telemetry threshold.
        assert_eq!(compaction_trigger_tokens(&cfg), 786_432);
        assert_eq!(compaction_tail_budget_tokens(&cfg), 167_772);
        // 0 falls back to the legacy window instead of dividing by zero.
        assert_eq!(
            effective_context_window(&cfg_with(0, None)),
            LEGACY_CONTEXT_WINDOW
        );
        // Pathological reserves never consume the whole window.
        let tiny = cfg_with(100, Some(999_999));
        assert_eq!(usable_prompt_tokens(&tiny), 1);
        assert_eq!(compaction_trigger_tokens(&tiny), 1);
    }

    #[test]
    fn small_window_triggers_and_large_window_does_not() {
        let small = cfg_with(8_000, Some(2_000));
        let large = RuntimeConfig::default();
        let history = vec![Message::user("知".repeat(5_000))];
        let tokens = estimate_history_tokens(&history);
        assert!(tokens >= 5_000);
        assert!(should_auto_compact(tokens, &small));
        assert!(!should_auto_compact(tokens, &large));

        // trigger = (8000 - 2000) * 80% = 4800
        assert_eq!(compaction_trigger_tokens(&small), 4_800);
        assert!(!should_auto_compact(4_800, &small));
        assert!(should_auto_compact(4_801, &small));

        // Explicit maxOutputTokens shrinks the usable prompt budget.
        let reserved = cfg_with(128_000, Some(16_384));
        assert_eq!(usable_prompt_tokens(&reserved), 111_616);
        assert_eq!(compaction_trigger_tokens(&reserved), 89_292);
        // None derives min(window / 4, 65_536).
        assert_eq!(output_token_reserve(&cfg_with(128_000, None)), 32_000);
        assert_eq!(output_token_reserve(&cfg_with(500_000, None)), 65_536);
        assert_eq!(compaction_tail_budget_tokens(&reserved), 20_480);
    }

    #[test]
    fn extreme_context_window_config_never_overflows_budget_math() {
        let huge = cfg_with(u64::MAX, None);
        let usable = usable_prompt_tokens(&huge);
        assert!(usable > 0);
        assert!(compaction_trigger_tokens(&huge) > 0);
        assert!(compaction_tail_budget_tokens(&huge) > 0);
        assert_eq!(compaction_trigger_tokens(&huge), percent_of(usable, 80));
        let huge_output = cfg_with(u64::MAX, Some(u64::MAX));
        assert_eq!(usable_prompt_tokens(&huge_output), 1);
        assert_eq!(compaction_trigger_tokens(&huge_output), 1);
        assert_eq!(compaction_tail_budget_tokens(&huge_output), 1);
    }

    #[test]
    fn token_estimate_counts_cjk_and_other_text() {
        assert_eq!(estimate_text_tokens(""), 0);
        assert_eq!(estimate_text_tokens("你好世界"), 4);
        assert_eq!(estimate_text_tokens("abcdefgh"), 2);
        assert_eq!(estimate_text_tokens("你好abcd"), 3);
        assert_eq!(estimate_text_tokens("a"), 1);
        assert_eq!(estimate_message_tokens(&Message::user("你好世界")), 4 + 4);
        let other = estimate_message_tokens(&Message::user("abcdabcd"));
        assert_eq!(other, 4 + 2);
    }

    #[test]
    fn runtime_config_serde_is_camel_case_and_backward_compatible() {
        let legacy: RuntimeConfig = serde_json::from_str(
            r#"{"provider":"deepseek-official","model":"deepseek-flash","reasoningEffort":"high","prefetchNextStep":true,"proactivity":"gentle"}"#,
        )
        .unwrap();
        assert_eq!(legacy.context_window, 1_048_576);
        assert!(legacy.max_output_tokens.is_none());
        assert_eq!(legacy.teaching_mode, TeachingMode::GeneralChat);
        assert_eq!(legacy.reasoning_effort, kernel_llm::types::ReasoningEffort::High);

        let mut cfg = RuntimeConfig::default();
        cfg.context_window = 200_000;
        cfg.max_output_tokens = Some(16_384);
        let json = serde_json::to_value(&cfg).unwrap();
        assert_eq!(json["contextWindow"], 200_000);
        assert_eq!(json["maxOutputTokens"], 16_384);
        let roundtrip: RuntimeConfig = serde_json::from_value(json).unwrap();
        assert_eq!(roundtrip.context_window, 200_000);
        assert_eq!(roundtrip.max_output_tokens, Some(16_384));
    }
}
