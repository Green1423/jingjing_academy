//! Flashcard deck authoring tools and card parsing helpers.

use super::{DispatchOutput, StudyToolContext, StudyUiEffect, ToolError};
use crate::args::req_str;
use chrono::Utc;
use kernel_vault::*;
use serde_json::Value;
use uuid::Uuid;

/// Backend defense-in-depth for model-authored SVG. The renderer sanitizes with
/// a DOM allowlist too; here unsafe markup is discarded (fallback illustration)
/// rather than ever persisting it into a notebook snapshot.
fn sanitized_model_illustration_svg(raw: &str) -> Option<String> {
    if raw.len() > 512 * 1024 || raw.matches('<').count() > 1200 { return None; }
    let lower = raw.to_ascii_lowercase();
    if !lower.contains("<svg") || !lower.contains("</svg>") { return None; }
    const FORBIDDEN: &[&str] = &[
        "<script", "<style", "<foreignobject", "<iframe", "<object", "<embed", "<use",
        "<animate", "<handler", "<!doctype", "<!entity", "javascript:", "vbscript:",
        "data:text/html",
    ];
    if FORBIDDEN.iter().any(|pattern| lower.contains(pattern)) { return None; }
    // External paint URLs are rejected; local url(#id) gradients remain.
    let mut rest = lower.as_str();
    while let Some(at) = rest.find("url") {
        let tail = rest[at + 3..].trim_start();
        if !tail.starts_with('(') { rest = &rest[at + 3..]; continue; }
        let arg = tail[1..].trim_start();
        let arg = arg.strip_prefix(['\'', '"']).unwrap_or(arg);
        if !arg.starts_with('#') { return None; }
        rest = &tail[1..];
    }
    // Scan attribute names inside every opening tag, splitting on whitespace or `/`
    // so `<svg/onload=...>` and `href = "..."` cannot bypass checks.
    for (i, _) in lower.match_indices('<') {
        if !lower.as_bytes().get(i + 1).is_some_and(|b| b.is_ascii_alphabetic()) { continue; }
        let end = lower[i..].find('>').map(|n| i + n).unwrap_or(lower.len());
        let tag = &lower[i..end];
        let mut chars = tag.char_indices().peekable();
        // Skip `<tagname`
        while let Some((_, ch)) = chars.peek().copied() {
            if ch.is_ascii_whitespace() || ch == '/' { break; }
            chars.next();
        }
        while let Some((idx, ch)) = chars.next() {
            if ch.is_ascii_whitespace() || ch == '/' { continue; }
            let start = idx;
            let mut stop = idx + ch.len_utf8();
            while let Some((next_idx, next_ch)) = chars.peek().copied() {
                if next_ch.is_ascii_whitespace() || next_ch == '=' || next_ch == '/' { break; }
                stop = next_idx + next_ch.len_utf8();
                chars.next();
            }
            let attr_name = &tag[start..stop];
            if attr_name.starts_with("on")
                || attr_name == "href"
                || attr_name == "src"
                || attr_name == "style"
                || attr_name.ends_with(":href")
                || attr_name.ends_with(":src")
            {
                return None;
            }
            // Skip past `=...` value (quoted or unquoted) so value words aren't treated as attrs.
            while let Some((_, ws)) = chars.peek().copied() {
                if !ws.is_ascii_whitespace() { break; }
                chars.next();
            }
            if matches!(chars.peek(), Some((_, '='))) {
                chars.next();
                while let Some((_, ws)) = chars.peek().copied() {
                    if !ws.is_ascii_whitespace() { break; }
                    chars.next();
                }
                if let Some((_, quote @ ('"' | '\''))) = chars.peek().copied() {
                    chars.next();
                    while let Some((_, vc)) = chars.next() {
                        if vc == quote { break; }
                    }
                } else {
                    while let Some((_, vc)) = chars.peek().copied() {
                        if vc.is_ascii_whitespace() || vc == '/' { break; }
                        chars.next();
                    }
                }
            }
        }
    }
    Some(raw.to_string())
}

fn sanitize_flashcard_image_url(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() { return None; }
    let lower = trimmed.to_ascii_lowercase();
    if lower.starts_with("https://") && trimmed.len() <= 2048 {
        return Some(trimmed.to_string());
    }
    if lower.starts_with("data:image/") && trimmed.len() <= 1_800_000 {
        if let Some((meta, payload)) = trimmed.split_once(',') {
            let meta_lower = meta.to_ascii_lowercase();
            let supported = matches!(
                meta_lower.as_str(),
                "data:image/png;base64"
                    | "data:image/jpeg;base64"
                    | "data:image/jpg;base64"
                    | "data:image/webp;base64"
                    | "data:image/gif;base64"
            );
            if supported && !payload.trim().is_empty() {
                return Some(trimmed.to_string());
            }
        }
    }
    None
}

pub(super) async fn create_deck(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let title = req_str(args, "title")?;
    let description = args
        .get("description")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from);
    let raw_cards = args
        .get("cards")
        .and_then(|v| v.as_array())
        .filter(|a| !a.is_empty())
        .ok_or_else(|| ToolError::InvalidArgs("`cards` must be a non-empty array".into()))?;

    let mut cards = Vec::with_capacity(raw_cards.len());
    for (i, rc) in raw_cards.iter().enumerate() {
        if let Some(item) = parse_flashcard_item(rc, i) {
            cards.push(item);
        }
    }
    if cards.is_empty() {
        return Err(ToolError::InvalidArgs(
            "`cards` 中没有任何同时包含非空 term 与 meaning 的有效词卡；未覆盖原卡组。".into(),
        ));
    }
    let mut review_plan = FlashcardReviewPlan::default();
    if let Some(rp) = args.get("reviewPlan").and_then(|v| v.as_object()) {
        if let Some(v) = rp.get("dailyNewLimit").and_then(|x| x.as_u64()) {
            review_plan.daily_new_limit = v.clamp(1, 200) as u32;
        }
        if let Some(v) = rp.get("dailyReviewLimit").and_then(|x| x.as_u64()) {
            review_plan.daily_review_limit = v.clamp(1, 400) as u32;
        }
        if let Some(v) = rp.get("targetDate").and_then(|x| x.as_str()) {
            review_plan.target_date = Some(v.to_string());
        }
        if let Some(v) = rp.get("reminderTime").and_then(|x| x.as_str()) {
            review_plan.reminder_time = Some(v.to_string());
        }
        if let Some(v) = rp.get("strategyNote").and_then(|x| x.as_str()) {
            review_plan.strategy_note = Some(v.to_string());
        }
    }
    let card_count = cards.len();
    let deck = FlashcardDeck {
        id: format!("fc-{}", &Uuid::new_v4().to_string()[..8]),
        title: title.clone(),
        description,
        cards,
        review_plan,
    };
    let mut doc = ctx.document.write().await;
    doc.flashcard_deck = Some(deck);
    doc.revision += 1;
    let snapshot_doc = doc.clone();
    Ok(DispatchOutput::step(
        format!("已创建百词斩风格知识小卡组《{title}》（共 {card_count} 张配图词卡，已制定间隔重复复习计划）。用户可直接进入考释义、拼写默写或翻转背诵模式。"),
        Some(StudyUiEffect::CanvasMutated {
            document: snapshot_doc,
            focus_target_id: None,
        }),
    ))
}

pub(super) async fn upsert_card(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let mut doc = ctx.document.write().await;
    let fallback_title = format!("{} · 知识词卡", doc.title);
    let deck = doc.flashcard_deck.get_or_insert_with(|| FlashcardDeck {
        id: format!("fc-{}", &Uuid::new_v4().to_string()[..8]),
        title: fallback_title,
        description: None,
        cards: vec![],
        review_plan: FlashcardReviewPlan::default(),
    });
    let idx = deck.cards.len();
    let mut item = parse_flashcard_item(args, idx)
        .ok_or_else(|| ToolError::InvalidArgs("Missing `term` or `meaning`".into()))?;
    let term = item.term.clone();
    if let Some(existing) = deck.cards.iter_mut().find(|c| c.id == item.id) {
        // Editing wording/illustration must not erase the learner's spaced
        // repetition schedule, mastery, or next-review timestamp.
        item.interval_days = existing.interval_days;
        item.ease_factor = existing.ease_factor;
        item.repetitions = existing.repetitions;
        item.next_review_at = existing.next_review_at;
        item.mastery = existing.mastery.clone();
        *existing = item;
    } else {
        deck.cards.push(item);
    }
    doc.revision += 1;
    let snapshot_doc = doc.clone();
    Ok(DispatchOutput::step(
        format!("已更新知识小卡「{term}」"),
        Some(StudyUiEffect::CanvasMutated {
            document: snapshot_doc,
            focus_target_id: None,
        }),
    ))
}

fn parse_flashcard_item(obj: &Value, index: usize) -> Option<FlashcardItem> {
    let term = obj.get("term").and_then(|v| v.as_str())?.trim().to_string();
    let meaning = obj.get("meaning").and_then(|v| v.as_str())?.trim().to_string();
    if term.is_empty() || meaning.is_empty() {
        return None;
    }
    let id = obj
        .get("id")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from)
        .unwrap_or_else(|| format!("card-{}", index + 1));
    let phonetic = obj
        .get("phonetic")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from);
    let part_of_speech = obj
        .get("partOfSpeech")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from);
    let explanation = obj
        .get("explanation")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .unwrap_or("")
        .to_string();
    let example = obj
        .get("example")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from);
    let example_translation = obj
        .get("exampleTranslation")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from);
    let distractors: Vec<String> = obj
        .get("distractors")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|x| x.as_str().map(|s| s.trim().to_string()))
                .filter(|s| !s.is_empty())
                .collect()
        })
        .unwrap_or_default();
    let image_url = obj
        .get("imageUrl")
        .and_then(|v| v.as_str())
        .and_then(sanitize_flashcard_image_url);
    let illustration_svg = obj
        .get("illustrationSvg")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .and_then(sanitized_model_illustration_svg);
    let tags: Vec<String> = obj
        .get("tags")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|x| x.as_str().map(|s| s.trim().to_string()))
                .filter(|s| !s.is_empty())
                .collect()
        })
        .unwrap_or_default();
    Some(FlashcardItem {
        id,
        term,
        phonetic,
        part_of_speech,
        meaning,
        explanation,
        example,
        example_translation,
        distractors,
        image_url,
        illustration_svg,
        tags,
        interval_days: 0.0,
        ease_factor: 2.5,
        repetitions: 0,
        next_review_at: Some(Utc::now()),
        mastery: "new".into(),
    })
}

#[cfg(test)]
mod audit_svg_tests {
    use super::sanitized_model_illustration_svg;

    #[test]
    fn backend_discards_active_or_namespaced_external_svg_and_keeps_static_local_gradient() {
        assert!(sanitized_model_illustration_svg(r#"<svg xmlns="http://www.w3.org/2000/svg"><circle cx="1" cy="1" r="1"/></svg>"#).is_some());
        assert!(sanitized_model_illustration_svg(r#"<svg><defs><linearGradient id="g"><stop offset="0"/></linearGradient></defs><rect fill="url(#g)"/></svg>"#).is_some());
        for dangerous in [
            r#"<svg xmlns:x="http://www.w3.org/1999/xlink"><image x:href="https://evil.example/a.png"/></svg>"#,
            r#"<svg onload="alert(1)"><circle/></svg>"#,
            r#"<svg><script>alert(1)</script></svg>"#,
            r#"<svg><rect fill="url(https://evil.example/x)"/></svg>"#,
            r#"<svg><style>*{background:url(https://evil.example)}</style></svg>"#,
        ] {
            assert!(sanitized_model_illustration_svg(dangerous).is_none(), "unsafe SVG must be discarded: {dangerous}");
        }
    }
}
