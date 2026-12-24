//! Slide Steps reference the live page. Never copy a deck into every snapshot.
use super::{StudyToolContext, ToolError};
use serde_json::Value;
use std::sync::atomic::Ordering;
use kernel_vault::{CanvasDocument, CompanionPose, FocusState, NarrationBeat, SlideBlockContent,
    SlideFrame, StageKind, StepSnapshot};

pub(super) fn active(doc: &CanvasDocument) -> bool {
    doc.active_session_id.as_ref()
        .and_then(|id| doc.sessions.iter().find(|s| s.id == *id))
        .is_some_and(|s| s.active_stage == StageKind::Slide)
}

fn target_page<'a>(frames: &'a [SlideFrame], id: &str) -> Option<&'a SlideFrame> {
    if let Some(frame) = frames.iter().find(|f| f.id == id) {
        return Some(frame);
    }
    let mut matches = frames.iter().filter(|f| f.blocks.iter().any(|b| b.id == id));
    let page = matches.next()?;
    matches.next().is_none().then_some(page)
}

pub(super) fn page_id<'a>(frames: &'a [SlideFrame], step: &StepSnapshot) -> Option<&'a str> {
    if let Some(id) = &step.slide_frame_id {
        return frames.iter().find(|f| f.id == *id).map(|f| f.id.as_str());
    }
    // Older files only have the focused block (possibly one per narration beat).
    let mut targets = step.focus.target_card_id.iter()
        .chain(step.focus.narration_beats.iter().filter_map(|b| b.target_card_id.as_ref()))
        .filter_map(|id| target_page(frames, id));
    let page = targets.next()?;
    targets.all(|f| f.id == page.id).then_some(page.id.as_str())
}

/// Resolve by page identity, including legacy snapshots that only have block targets.
pub(super) fn step_index(frames: &[SlideFrame], steps: &[StepSnapshot], index: usize) -> Option<usize> {
    let id = &frames.get(index)?.id;
    if steps.get(index).and_then(|s| s.slide_frame_id.as_ref()) == Some(id) {
        return Some(index);
    }
    steps.iter().position(|s| match &s.slide_frame_id {
        Some(bound) => bound == id,
        None => page_id(frames, s) == Some(id),
    })
}

pub(super) fn narration<'a>(frames: &[SlideFrame], steps: &'a [StepSnapshot], index: usize) -> Option<&'a str> {
    let step = &steps[step_index(frames, steps, index)?];
    step.focus.bubble.as_deref().filter(|_| !step.focus.handover)
}

/// The PPTX writer accepts speaker notes. Project only the bound Step onto the
/// detached export document so old review text can never override it.
pub fn slide_deck_for_export(mut doc: CanvasDocument) -> kernel_vault::SlideDeck {
    let steps = if active(&doc) { doc.steps.as_slice() } else { &[] };
    let frames = &mut doc.slide_deck.frames;
    for i in 0..frames.len() {
        frames[i].notes = narration(frames, steps, i).map(str::to_owned);
    }
    doc.slide_deck
}

/// Looking back at a taught slide (e.g. for a follow-up question) needs no new Step.
/// Only beats from the same turn must agree on the page. Check before mutating focus.
pub(super) fn point_target(
    doc: &CanvasDocument, requested: Option<String>, focus: &FocusState,
) -> Result<Option<String>, ToolError> {
    if !active(doc) { return Ok(requested); }
    let frames = &doc.slide_deck.frames;
    let mut targets = focus.narration_beats.iter().filter_map(|b| b.target_card_id.as_deref());
    let Some(id) = requested.as_deref().or_else(|| targets.clone().next()) else {
        return Err(ToolError::InvalidArgs("回看幻灯片时请指定页面或块 id。".into()));
    };
    let page = target_page(frames, id).ok_or_else(|| ToolError::InvalidArgs(
        "请使用幻灯片页 id 或能唯一定位到一页的块 id。".into()
    ))?;
    if targets.any(|id| !target_page(frames, id).is_some_and(|f| f.id == page.id)) {
        return Err(ToolError::InvalidArgs("同一 Step 的讲解不能跨页，请继续讲解本页。".into()));
    }
    Ok(requested.or_else(|| Some(page.id.clone())))
}

fn has_content(frame: &SlideFrame) -> bool {
    frame.blocks.iter().any(|block| match &block.content {
        SlideBlockContent::Text { markdown } if markdown.trim().is_empty() =>
            block.style.as_ref().is_some_and(|s| s.shape.is_some()),
        SlideBlockContent::Text { markdown } =>
            !markdown.contains("等待 AI 分步生成本页内容") && !markdown.contains("在左侧或画布中向 AI 提问"),
        SlideBlockContent::Image { src, .. } => !src.trim().is_empty(),
        SlideBlockContent::Table { headers, rows } =>
            headers.iter().chain(rows.iter().flatten()).any(|s| !s.trim().is_empty()),
        SlideBlockContent::Callout { title, body, .. } => !title.trim().is_empty() || !body.trim().is_empty(),
    })
}

/// Both authoring and legacy-deck repair publish exactly one complete, ordered batch.
/// Keep the old page identities and never copy unrelated boards into new Slide Steps.
pub(super) fn prepare_batch(
    ctx: &StudyToolContext, doc: &CanvasDocument, frames: &[SlideFrame], args: &Value,
) -> Result<Vec<StepSnapshot>, ToolError> {
    if !active(doc) || ctx.prefetch || (ctx.origin_is_branch && !ctx.is_teaching_branch) {
        return Err(ToolError::InvalidArgs("仅幻灯片主讲或教学支线可提交整套 Step。".into()));
    }
    if frames.is_empty() || (ctx.is_teaching_branch && frames.len() < 2) {
        return Err(ToolError::InvalidArgs("请提交完整课件。教学支线至少需要两页，首步不能结束课程。".into()));
    }
    // New decks carry one script per frame. Repairs key only missing or changed
    // scripts by frame id, so edits cannot attach narration to a reordered page.
    let mut repairs = std::collections::HashMap::new();
    let creating = args.get("frames").is_some();
    if !creating {
        if let Some(raw) = args.get("steps") {
            let items = raw.as_array().ok_or_else(|| ToolError::InvalidArgs("steps 必须为数组".into()))?;
            for item in items {
                let id = super::args::req_str(item, "frameId")?;
                let text = item["stepNarration"].as_str()
                    .ok_or_else(|| ToolError::InvalidArgs("缺少 Step 讲稿 stepNarration。".into()))?;
                if repairs.insert(id, text).is_some() {
                    return Err(ToolError::InvalidArgs("steps 中的 frameId 重复。".into()));
                }
            }
        }
    }
    let mut ids = std::collections::HashSet::new();
    let mut existing = doc.steps.iter().peekable();
    let mut batch = Vec::with_capacity(frames.len());
    let mut suggestions = args.get("nextSuggestions").and_then(Value::as_array)
        .map(|items| items.iter().filter_map(Value::as_str).map(str::trim)
            .filter(|s| !s.is_empty()).take(3).map(str::to_owned).collect())
        .unwrap_or_else(|| doc.steps.last().map(|s| s.next_suggestions.clone()).unwrap_or_default());

    for (i, frame) in frames.iter().enumerate() {
        let index = i + 1;
        let mut blocks = std::collections::HashSet::new();
        if frame.id.trim().is_empty() || !ids.insert(&frame.id)
            || frame.blocks.iter().any(|b| b.id.trim().is_empty() || !blocks.insert(b.id.as_str())) {
            return Err(ToolError::InvalidArgs(format!("第 {index} 页的页 id 或同页块 id 缺失或重复。")));
        }
        if !has_content(frame) {
            return Err(ToolError::InvalidArgs(format!("第 {index} 页为空或仍是占位页，请先补齐页面内容。")));
        }
        let raw = &args["frames"][i];
        let previous = existing.next_if(|s|
            page_id(&doc.slide_deck.frames, s) == Some(frame.id.as_str()));
        let narration = if creating {
            raw["stepNarration"].as_str()
        } else {
            repairs.remove(&frame.id).or_else(||
                previous.filter(|s| !s.focus.handover).and_then(|s| s.focus.bubble.as_deref()))
        }.unwrap_or_default().trim();
        super::dispatch_slide::validate_step_narration(index, narration)?;
        super::dispatch_slide::check_sentence_cues(frame, narration)?;
        let target = raw.get("targetBlockId").filter(|v| !v.is_null());
        if target.is_some_and(|v| !v.as_str().is_some_and(|id| blocks.contains(id))) {
            return Err(ToolError::InvalidArgs(format!("第 {index} 页的 targetBlockId 必须属于本页。")));
        }
        let valid = |id: &str| id == frame.id || blocks.contains(id);
        let target = target.and_then(Value::as_str)
            .or_else(|| previous.and_then(|s| s.focus.target_card_id.as_deref()).filter(|id| valid(id)))
            .unwrap_or(&frame.id);
        let last = index == frames.len();
        let mut focus = FocusState {
            target_card_id: Some(target.to_owned()),
            pose: if last { CompanionPose::Celebrating } else { CompanionPose::Explaining },
            bubble: None, highlighted_edge_id: None, handover: false,
            tts_bubble: None, tts_bubble_signature: None, narration_beats: vec![],
        };
        // Preserve valid anchors and speech caches on unchanged pages.
        if let Some(old) = previous.filter(|s| !s.focus.handover
            && s.focus.target_card_id.as_deref() == Some(target)
            && s.focus.bubble.as_deref() == Some(narration)
            && s.focus.narration_beats.iter().all(|b| b.target_card_id.as_deref().is_some_and(valid))
            && s.focus.narration_beats.iter().map(|b| b.bubble.as_str()).collect::<String>() == narration) {
            focus = old.focus.clone();
        } else {
            set_script(&mut focus, narration);
        }
        let summary = raw.get("stepSummary").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty())
            .or_else(|| previous.map(|s| s.summary.as_str())).unwrap_or(&frame.title);
        batch.push(StepSnapshot {
            slide_frame_id: Some(frame.id.clone()), step_index: index as u32,
            summary: summary.to_owned(), canvas_rev: doc.revision.saturating_add(1),
            cards: vec![], edges: vec![], math_board: None, mindmap: None,
            focus, is_final: last,
            next_suggestions: if last { std::mem::take(&mut suggestions) } else { vec![] },
            created_at: previous.map(|s| s.created_at).unwrap_or_else(chrono::Utc::now),
        });
    }
    if !repairs.is_empty() {
        return Err(ToolError::InvalidArgs("steps 中含未知页，请先重新读取课件。".into()));
    }
    if existing.next().is_some() {
        return Err(ToolError::InvalidArgs("请保留已有 Step 绑定的页 id 与顺序。新主题请用 study_file_create。".into()));
    }
    // Reserve only after ALL checks, while the caller still owns the document write lock.
    ctx.step_commits_this_turn.compare_exchange(0, 1, Ordering::SeqCst, Ordering::SeqCst)
        .map_err(|_| ToolError::ExecutionFailed("本回合已提交 Step，请勿重复创建。局部修改请使用幻灯片编辑工具。".into()))?;
    Ok(batch)
}

pub(super) fn set_script(focus: &mut FocusState, narration: &str) {
    focus.bubble = Some(narration.to_owned());
    focus.tts_bubble = None;
    focus.tts_bubble_signature = None;
    focus.narration_beats = vec![NarrationBeat {
        target_card_id: focus.target_card_id.clone(),
        pose: focus.pose,
        bubble: narration.to_owned(),
        tts_script: None,
        tts_script_signature: None,
    }];
}

pub(super) fn swap_steps(doc: &mut CanvasDocument, from: usize, to: usize) -> bool {
    if !active(doc) { return false; }
    let frames = &mut doc.slide_deck.frames;
    let index = |step| page_id(frames, step).and_then(|id| frames.iter().position(|f| f.id == id));
    let (Some(a), Some(b)) = (index(&doc.steps[from]), index(&doc.steps[to])) else { return false };
    if a == b { return false; }
    frames.swap(a, b);
    doc.steps.swap(from, to);
    // Completion belongs at the end of the lesson, even if that slide moves to the front.
    let (left, right) = doc.steps.split_at_mut(from.max(to));
    let (a, b) = (&mut left[from.min(to)], &mut right[0]);
    if a.is_final != b.is_final {
        std::mem::swap(&mut a.is_final, &mut b.is_final);
        std::mem::swap(&mut a.next_suggestions, &mut b.next_suggestions);
    }
    true
}
