//! Flashcard deck authoring tools and card parsing helpers.

use super::{DispatchOutput, StudyToolContext, StudyUiEffect, ToolError};
use crate::args::req_str;
use chrono::Utc;
use kernel_vault::*;
use serde_json::Value;
use uuid::Uuid;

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
    let item = parse_flashcard_item(args, idx)
        .ok_or_else(|| ToolError::InvalidArgs("Missing `term` or `meaning`".into()))?;
    let term = item.term.clone();
    if let Some(existing) = deck.cards.iter_mut().find(|c| c.id == item.id) {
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
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from);
    let illustration_svg = obj
        .get("illustrationSvg")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| s.contains("<svg") && s.contains("</svg>"))
        .map(String::from);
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
