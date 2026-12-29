//! Slide deck authoring tools and slide layout helpers.

use super::slide_steps;
use super::{DispatchOutput, StudyToolContext, StudyUiEffect, ToolError};
use crate::args::req_str;
use kernel_vault::*;
use serde_json::Value;

fn page_transition(raw: &Value) -> Result<Option<SlideTransition>, ToolError> {
    raw.get("transition").filter(|v| !v.is_null())
        .map(|v| serde_json::from_value(v.clone())).transpose()
        .map_err(|e| ToolError::InvalidArgs(format!("transition: {e}")))
}

// Keep sentence anchors in sync with slideSentences in src/utils/narration.ts.
// Skip math and inline code, and only treat a period as terminal outside decimals.
fn sentence_count(text: &str) -> usize {
    let mut rest = text.trim();
    let mut count = 0;
    let mut started = false;
    while let Some(ch) = rest.chars().next() {
        let delimiter = match ch {
            '$' if rest.starts_with("$$") => Some(("$$", "$$")),
            '$' => Some(("$", "$")),
            '\u{60}' => Some(("\u{60}", "\u{60}")),
            '\\' if rest.starts_with(r"\(") => Some((r"\(", r"\)")),
            '\\' if rest.starts_with(r"\[") => Some((r"\[", r"\]")),
            _ => None,
        };
        if let Some((open, close)) = delimiter {
            if let Some((_, tail)) = rest[open.len()..].split_once(close) {
                rest = tail;
                started = true;
                continue;
            }
        }
        rest = &rest[ch.len_utf8()..];
        started |= !ch.is_whitespace();
        let end = match ch {
            '。' | '！' | '？' | '!' | '?' => {
                rest = rest.trim_start_matches(['。','！','？','!','?']);
                true
            }
            '.' => {
                rest = rest.trim_start_matches('.');
                rest.chars().next().is_none_or(|c| c.is_whitespace() || matches!(c, '"'|'”'|'’'))
            }
            '…' if rest.starts_with('…') => {
                rest = rest.trim_start_matches('…');
                true
            }
            '\n' => true,
            _ => false,
        };
        if end && started {
            rest = rest.trim_start_matches(['”','’','」','』','）',')','"','\'']);
            count += 1;
            started = false;
        }
    }
    count + usize::from(started)
}

fn page_animations(raw: &Value, ids: &[String], narration: Option<&str>) -> Result<Option<Vec<SlideAnimation>>, ToolError> {
    let Some(value) = raw.get("animations").filter(|v| !v.is_null()) else { return Ok(None) };
    let animations = serde_json::from_value::<Vec<SlideAnimation>>(value.clone())
        .map_err(|e| ToolError::InvalidArgs(format!("animations: {e}")))?;
    let sentences = sentence_count(narration.unwrap_or_default());
    let mut directions = std::collections::HashSet::new();
    for (idx, item) in animations.iter().enumerate() {
        use SlideEffect::*;
        let direction = match item.effect {
            Appear | Fade | FlyIn | Rise | SplitIn | Wipe | ShapeIn | WheelIn | RandomBarsIn
            | FlipIn | Zoom | RotateIn | BounceIn => Some("进入"),
            Disappear | FadeOut | FlyOut | Sink | SplitOut | WipeOut | ShapeOut | WheelOut
            | RandomBarsOut | ShrinkSpin | Shrink | RotateOut | BounceOut => Some("退出"),
            Pulse | Rock | Spin | Move | Arc => None,
        };
        if let Some(direction) = direction {
            if !directions.insert((&item.block_id, direction)) {
                return Err(ToolError::InvalidArgs(format!(
                    "animations[{idx}] 对象 {} 的{direction}动画重复。每个对象最多一个进入和一个退出动画，请修改已有项。",
                    item.block_id
                )));
            }
        }
        if !ids.contains(&item.block_id)
            || (item.trigger == SlideTrigger::Object
                && !item.source_id.as_ref().is_some_and(|id| ids.contains(id)))
            || (item.trigger == SlideTrigger::Sentence && !(1..=sentences).contains(&(item.sentence.unwrap_or(0) as usize)))
        {
            return Err(ToolError::InvalidArgs(format!(
                "animations[{idx}] 请使用本页有效的 blockId、触发对象 sourceId 和从 1 开始的讲稿句序号（本页共 {sentences} 句）"
            )));
        }
    }
    Ok(Some(animations))
}

pub(super) async fn set_frame_animations(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let index = args.get("frameIndex").and_then(Value::as_u64)
        .and_then(|n| usize::try_from(n).ok())
        .ok_or_else(|| ToolError::InvalidArgs("缺少从 0 开始的 frameIndex".into()))?;
    let mut doc = ctx.document.write().await;
    let frame = doc.slide_deck.frames.get(index)
        .ok_or_else(|| ToolError::InvalidArgs("frameIndex 越界，请先读取当前课件".into()))?;
    if args.get("frameId").is_some_and(|id| id.as_str() != Some(&frame.id)) {
        return Err(ToolError::InvalidArgs("页序已变，请重新读取课件后再调整动画".into()));
    }
    let ids: Vec<_> = frame.blocks.iter().map(|b| b.id.clone()).collect();
    let animations = page_animations(args, &ids, slide_steps::narration(&doc.slide_deck.frames, &doc.steps, index))?
        .ok_or_else(|| ToolError::InvalidArgs("缺少 animations 数组".into()))?;
    let count = animations.len();
    doc.slide_deck.frames[index].animations = Some(animations);
    doc.revision += 1;
    doc.sync_active_session_stage();
    Ok(DispatchOutput::step(
        format!("第 {} 页已更新为 {count} 个动画，讲稿、版式和 Step 保持不变。", index + 1),
        Some(StudyUiEffect::CanvasMutated { document: doc.clone(), focus_target_id: None }),
    ))
}

pub(super) async fn create_deck(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    if super::dispatch_canvas::value_contains_mathboard_fence(args) {
        return Err(ToolError::InvalidArgs("MATHBOARD_FENCE_WRITE_BLOCKED: Slide 中不能直接写入 mathboard 围栏。".into()));
    }
    let theme = slide_theme(args)?;
    let deck_title = req_str(args, "title")?;
    let raw_frames = args
        .get("frames")
        .and_then(|v| v.as_array())
        .filter(|arr| !arr.is_empty())
        .ok_or_else(|| {
            ToolError::InvalidArgs("`frames` must be a non-empty array of slides".into())
        })?;

    let mut frames = Vec::with_capacity(raw_frames.len());
    let mut summary_lines = Vec::new();
    let mut first_block_id: Option<String> = None;

    for (fi, rf) in raw_frames.iter().enumerate() {
        let frame_id = rf
            .get("id")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from)
            .unwrap_or_else(|| format!("frame-{}", fi + 1));
        let frame_title = rf
            .get("title")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from)
            .unwrap_or_else(|| format!("第 {} 页", fi + 1));

        let raw_blocks = rf
            .get("blocks")
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();

        let mut blocks = Vec::with_capacity(raw_blocks.len());
        let mut block_ids = Vec::with_capacity(raw_blocks.len());
        for (bi, rb) in raw_blocks.iter().enumerate() {
            let block_id = rb
                .get("id")
                .or_else(|| rb.get("blockId"))
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(String::from)
                .unwrap_or_else(|| format!("f{}-b{}", fi + 1, bi + 1));
            let kind = rb
                .get("kind")
                .and_then(|v| v.as_str())
                .unwrap_or("text");
            let x = rb.get("x").and_then(|v| v.as_f64()).unwrap_or(72.0);
            let y = rb.get("y").and_then(|v| v.as_f64()).unwrap_or(180.0);
            let width = rb.get("width").and_then(|v| v.as_f64()).unwrap_or(840.0).max(160.0);
            let height = rb.get("height").and_then(|v| v.as_f64()).unwrap_or(320.0).max(80.0);
            let reveal_order = rb
                .get("revealOrder")
                .and_then(|v| v.as_u64())
                .unwrap_or(0) as u32;
            let font_scale = rb
                .get("fontScale")
                .and_then(|v| v.as_f64())
                .map(|f| (f as f32).clamp(0.7, 1.5));
            let content = content_patch(kind, rb, material_image(ctx, rb).await?, None)?;

            if first_block_id.is_none() {
                first_block_id = Some(block_id.clone());
            }
            block_ids.push(block_id.clone());
            blocks.push(SlideBlock {
                hidden: false,
                locked: false,
                group_id: None,
                style: block_style(rb, None)?,
                id: block_id,
                x,
                y,
                width,
                height,
                reveal_order,
                reveal_effect: rb.get("revealEffect").and_then(Value::as_str)
                    .filter(|s| matches!(*s, "fade" | "rise" | "zoom" | "wipe")).map(String::from),
                font_scale,
                content,
            });
        }

        summary_lines.push(format!(
            "P{} `{}` ({}): blocks=[{}]", fi + 1, frame_id, frame_title, block_ids.join(", ")
        ));
        frames.push(SlideFrame {
            hidden: false,
            animations: page_animations(rf, &block_ids, rf["stepNarration"].as_str())?,
            transition: page_transition(rf)?,
            id: frame_id,
            title: frame_title,
            blocks,
            notes: None,
        });
    }

    let page_count = frames.len();

    let wireframes: Vec<String> = frames
        .iter()
        .enumerate()
        .map(|(i, f)| {
            format!(
                "--- P{} `{}` ({}) ---\n{}",
                i + 1,
                f.id,
                f.title,
                render_slide_wireframe(f)
            )
        })
        .collect();

    let mut doc = ctx.document.write().await;
    let steps = slide_steps::prepare_batch(ctx, &doc, &frames, args)?;
    if theme.is_some() { doc.slide_deck.theme = theme; }
    doc.slide_deck.title = deck_title.clone();
    doc.slide_deck.frames = frames;
    doc.steps = steps;
    doc.revision = doc.revision.saturating_add(1);
    doc.sync_active_session_stage();
    let snapshot_doc = doc.clone();
    drop(doc);
    if let Some(ref fid) = first_block_id {
        ctx.current_focus.write().await.target_card_id = Some(fid.clone());
    }

    Ok(DispatchOutput::step(
        format!(
            "已保存整套 Slide「{deck_title}」（共 {page_count} 页，严格保留原始 1920x1080 坐标）：\n{}\n\n[版式线框检查（若发现 OVERLAP 请用 slide_upsert_block 微调坐标）]\n{}\n\n全部 {page_count} 个 Step 已随课件保存，每页一个。完成版式检查后结束回合，系统从第一页开讲。仅需局部修订时使用编辑工具，不重复提交。",
            summary_lines.join("\n"),
            wireframes.join("\n")
        ),
        Some(StudyUiEffect::CanvasMutated {
            document: snapshot_doc,
            focus_target_id: first_block_id,
        }),
    ))
}

/// Bind a pre-existing deck without resending (or overwriting) its blocks and images.
pub(super) async fn prepare_steps(args: &Value, ctx: &StudyToolContext) -> Result<DispatchOutput, ToolError> {
    if super::dispatch_canvas::value_contains_mathboard_fence(args) {
        return Err(invalid("MATHBOARD_FENCE_WRITE_BLOCKED"));
    }
    if args.as_object().is_none_or(|v| v.keys().any(|k| k != "steps")) {
        return Err(invalid("slide_prepare_steps 仅接受 steps 数组。"));
    }
    let mut doc = ctx.document.write().await;
    let steps = slide_steps::prepare_batch(ctx, &doc, &doc.slide_deck.frames, args)?;
    let count = steps.len();
    doc.steps = steps;
    doc.revision = doc.revision.saturating_add(1);
    doc.sync_active_session_stage();
    Ok(DispatchOutput::step(
        format!("已按页序一次备好 {count} 个 Step。请结束回合，系统从第一页开讲。"),
        Some(StudyUiEffect::CanvasMutated { document: doc.clone(), focus_target_id: None }),
    ))
}

pub(super) fn validate_step_narration(page: usize, text: &str) -> Result<(), ToolError> {
    if placeholder_narration(text) || !super::dispatch_stage::is_valid_narration_bubble(text) {
        return Err(invalid(&format!("第 {page} 页需要有效的 Step 讲稿 stepNarration，不能使用占位或过程说明。")));
    }
    Ok(())
}

fn placeholder_narration(text: &str) -> bool {
    if text.is_empty() {
        return true;
    }
    let stripped = text
        .trim_matches(|c: char| {
            matches!(
                c,
                ' ' | '\t' | '\n' | '\r' | '\u{3000}' | '【' | '】' | '[' | ']' | '(' | ')' | '（'
                    | '）' | '「' | '」' | '。' | '.' | '…' | '-' | '—' | '_'
            )
        })
        .to_lowercase();
    if stripped.is_empty() {
        return true;
    }
    if matches!(
        stripped.as_str(),
        "待补充"
            | "待填写"
            | "待完善"
            | "待写"
            | "待定"
            | "稍后补充"
            | "后续补充"
            | "尚未填写"
            | "未填写"
            | "暂无"
            | "无讲稿"
            | "本页讲稿"
            | "讲稿"
            | "口播稿"
            | "本页口播稿"
            | "备注"
            | "本页备注"
            | "无"
            | "空"
            | "todo"
            | "tbd"
            | "placeholder"
            | "占位"
            | "占位符"
            | "n/a"
            | "na"
            | "none"
            | "null"
    ) {
        return true;
    }
    stripped.chars().count() <= 32
        && (stripped.starts_with("待完善")
            || stripped.starts_with("请在此填写")
            || stripped.starts_with("请填写")
            || stripped.starts_with("暂无讲稿")
            || stripped.starts_with("在此填写")
            || stripped.starts_with("后续补充")
            || stripped.starts_with("稍后补充")
            || stripped.starts_with("待补充")
            || stripped.starts_with("待填写")
            || stripped.starts_with("todo")
            || stripped.starts_with("tbd")
            || stripped.starts_with("占位"))
}

pub(super) async fn upsert_block(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    if super::dispatch_canvas::value_contains_mathboard_fence(args) {
        return Err(ToolError::InvalidArgs(
            "MATHBOARD_FENCE_WRITE_BLOCKED: AI 不能在任何 Slide 文本中手写 mathboard 围栏；请用 canvas_insert_math_image 插入只读数学图。".into(),
        ));
    }
    let block_id = req_str(args, "blockId")?;
    let kind = req_str(args, "kind")?;
    let frame_idx = match args.get("frameIndex") {
        None => 0,
        Some(v) => v.as_u64().and_then(|n| usize::try_from(n).ok())
            .ok_or_else(|| invalid("frameIndex 应为从 0 开始的整数"))?,
    };
    let frame_title_opt = args
        .get("frameTitle")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from);
    let reveal_order = args
        .get("revealOrder")
        .and_then(|v| v.as_u64())
        .unwrap_or(0) as u32;
    let x = args.get("x").and_then(|v| v.as_f64()).unwrap_or(72.0);
    let y = args.get("y").and_then(|v| v.as_f64()).unwrap_or(188.0);
    let width = args.get("width").and_then(|v| v.as_f64()).unwrap_or(870.0).max(160.0);
    let height = args.get("height").and_then(|v| v.as_f64()).unwrap_or(420.0).max(80.0);

    let image = material_image(ctx, args).await?;
    if frame_idx >= 200 {
        return Err(ToolError::InvalidArgs(format!(
            "frameIndex {frame_idx} 超出安全范围：单套 Slide 最多 200 页；未写入任何内容。"
        )));
    }

    let mut doc = ctx.document.write().await;
    let current = doc.slide_deck.frames.get(frame_idx);
    if args.get("frameId").is_some() { checked_frame(&doc, args)?; }
    let previous = current.and_then(|f| f.blocks.iter().find(|b| b.id == block_id));
    if previous.is_some_and(|b| b.locked) {
        return Err(invalid("此对象已锁定，请先在层级管理窗格解锁。"));
    }
    let content = content_patch(&kind, args, image, previous.map(|b| &b.content))?;
    let mut style = block_style(args, previous.and_then(|b| b.style.as_ref()))?;
    if let (Some(old), Some(style)) = (previous, &mut style) {
        match (&old.content, &content) {
            (SlideBlockContent::Text { markdown: a }, SlideBlockContent::Text { markdown: b }) => {
                if let Some(runs) = &mut style.runs {
                    rebase_text_runs(runs, a, b);
                }
            }
            _ => style.runs = None,
        }
    }
    if frame_idx > doc.slide_deck.frames.len() {
        return Err(invalid("请按页顺序编辑。整套新课件请用 slide_create_deck。"));
    }
    let transition = page_transition(args)?;
    let animations = if args.get("animations").is_some() {
        let mut ids: Vec<_> = current.into_iter().flat_map(|f| f.blocks.iter().map(|b| b.id.clone())).collect();
        ids.push(block_id.clone());
        page_animations(args, &ids, slide_steps::narration(&doc.slide_deck.frames, &doc.steps, frame_idx))?
    } else {
        None
    };
    if current.is_none() {
        let mut idx = doc.slide_deck.frames.len() + 1;
        while doc.slide_deck.frames.iter().any(|f| f.id == format!("frame-{idx}")) { idx += 1; }
        doc.slide_deck.frames.push(SlideFrame {
            hidden: false,
            id: format!("frame-{idx}"),
            title: frame_title_opt
                .clone()
                .unwrap_or_else(|| format!("第 {idx} 页")),
            blocks: vec![],
            animations: None,
            transition: None,
            notes: None,
        });
    }
    let frame = &mut doc.slide_deck.frames[frame_idx];
    if animations.is_some() {
        frame.animations = animations;
    }
    if transition.is_some() {
        frame.transition = transition;
    }
    if let Some(ft) = frame_title_opt {
        frame.title = ft;
    }

    // Clear initial empty placeholder block `blk-1` when AI writes real content
    if block_id != "blk-1" {
        frame.blocks.retain(|b| {
            if b.locked || b.id != "blk-1" {
                return true;
            }
            if let SlideBlockContent::Text { markdown } = &b.content {
                !(markdown.contains("等待 AI 分步生成本页内容")
                    || markdown.contains("在左侧或画布中向 AI 提问"))
            } else {
                true
            }
        });
    }

    let font_scale = args
        .get("fontScale")
        .and_then(|v| v.as_f64())
        .map(|f| (f as f32).clamp(0.7, 1.5));
    let block = SlideBlock {
        hidden: false,
        locked: false,
        group_id: None,
        style,
        id: block_id.clone(),
        x,
        y,
        width,
        height,
        reveal_order,
        reveal_effect: args.get("revealEffect").and_then(Value::as_str)
            .filter(|s| matches!(*s, "fade" | "rise" | "zoom" | "wipe")).map(String::from),
        font_scale,
        content,
    };
    if let Some(existing) = frame.blocks.iter_mut().find(|b| b.id == block_id) {
        let mut block = block;
        block.hidden = existing.hidden;
        block.group_id = existing.group_id.clone();
        if args.get("revealOrder").is_none() {
            block.reveal_order = existing.reveal_order;
        }
        if args.get("revealEffect").is_none() { block.reveal_effect = existing.reveal_effect.clone(); }
        if args.get("x").is_none() { block.x = existing.x; }
        if args.get("y").is_none() { block.y = existing.y; }
        if args.get("width").is_none() { block.width = existing.width; }
        if args.get("height").is_none() { block.height = existing.height; }
        if args.get("fontScale").is_none() {
            block.font_scale = existing.font_scale;
        }
        *existing = block;
    } else {
        frame.blocks.push(block);
    }

    let wf = render_slide_wireframe(frame);
    doc.revision += 1;
    doc.sync_active_session_stage();
    let snapshot_doc = doc.clone();
    drop(doc);
    ctx.current_focus.write().await.target_card_id = Some(block_id.clone());
    Ok(DispatchOutput::step(
        format!(
            "已更新 Slide 第 {} 页元素 `{block_id}`\n[当前页版式线框]\n{wf}",
            frame_idx + 1
        ),
        Some(StudyUiEffect::CanvasMutated {
            document: snapshot_doc,
            focus_target_id: Some(block_id),
        }),
    ))
}

/// Renders a 44x12 ASCII composition wireframe + overlap diagnostics for 1920x1080 slides
/// (inspired by `kw78/dsh-office-tools` so the model can SEE its own slide geometry).
fn render_slide_wireframe(frame: &SlideFrame) -> String {
    const W: usize = 44;
    const H: usize = 12;
    let mut grid = vec![vec!['.'; W]; H];
    let mut legend = Vec::new();
    let mut overlaps = Vec::new();

    for (idx, b) in frame.blocks.iter().enumerate() {
        let ch = char::from_digit(((idx + 1) % 36) as u32, 36)
            .unwrap_or('#')
            .to_ascii_uppercase();
        let x1 = ((b.x / 1920.0) * W as f64).floor().clamp(0.0, (W - 1) as f64) as usize;
        let x2 = (((b.x + b.width) / 1920.0) * W as f64)
            .ceil()
            .clamp((x1 + 1) as f64, W as f64) as usize;
        let y1 = ((b.y / 1080.0) * H as f64).floor().clamp(0.0, (H - 1) as f64) as usize;
        let y2 = (((b.y + b.height) / 1080.0) * H as f64)
            .ceil()
            .clamp((y1 + 1) as f64, H as f64) as usize;
        for row in grid.iter_mut().take(y2).skip(y1) {
            for cell in row.iter_mut().take(x2).skip(x1) {
                *cell = if *cell == '.' { ch } else { '!' };
            }
        }
        let kind = match b.content {
            SlideBlockContent::Text { .. } => "text",
            SlideBlockContent::Table { .. } => "table",
            SlideBlockContent::Callout { .. } => "callout",
            SlideBlockContent::Image { .. } => "image",
        };
        legend.push(format!(
            "[{ch}] `{}` ({kind}, x={:.0},y={:.0},w={:.0},h={:.0})",
            b.id, b.x, b.y, b.width, b.height
        ));

        for other in frame.blocks.iter().skip(idx + 1) {
            let sep = b.x + b.width + 8.0 <= other.x
                || other.x + other.width + 8.0 <= b.x
                || b.y + b.height + 8.0 <= other.y
                || other.y + other.height + 8.0 <= b.y;
            if !sep {
                overlaps.push(format!("`{}` ∩ `{}`", b.id, other.id));
            }
        }
    }

    let mut out = String::new();
    for row in grid {
        out.push('|');
        for c in row {
            out.push(c);
        }
        out.push_str("|\n");
    }
    out.push_str(&legend.join(" ; "));
    if !overlaps.is_empty() {
        out.push_str(&format!("\n⚠ OVERLAP DETECTED: {}", overlaps.join(", ")));
    }
    out
}

fn parse_slide_block_content(kind: &str, obj: &Value) -> SlideBlockContent {
    match kind {
        "table" => SlideBlockContent::Table {
            headers: obj
                .get("headers")
                .and_then(|v| v.as_array())
                .map(|a| {
                    a.iter()
                        .filter_map(|x| x.as_str().map(String::from))
                        .collect()
                })
                .unwrap_or_default(),
            rows: obj
                .get("rows")
                .and_then(|v| v.as_array())
                .map(|rows| {
                    rows.iter()
                        .filter_map(|r| {
                            r.as_array().map(|cols| {
                                cols.iter()
                                    .filter_map(|c| c.as_str().map(String::from))
                                    .collect()
                            })
                        })
                        .collect()
                })
                .unwrap_or_default(),
        },
        "callout" => SlideBlockContent::Callout {
            title: obj
                .get("title")
                .and_then(|v| v.as_str())
                .unwrap_or("要点")
                .into(),
            body: obj
                .get("body")
                .or_else(|| obj.get("markdown"))
                .and_then(|v| v.as_str())
                .unwrap_or_default()
                .into(),
            tone: obj
                .get("tone")
                .and_then(|v| v.as_str())
                .filter(|s| matches!(*s, "amber" | "cobalt" | "emerald" | "rose"))
                .unwrap_or("amber")
                .into(),
        },
        "image" => {
            let raw_src = obj.get("src").and_then(|v| v.as_str()).unwrap_or_default().trim();
            let lower = raw_src.to_ascii_lowercase();
            let safe_src = if (lower.starts_with("https://") && raw_src.len() <= 2048)
                || (raw_src.starts_with('/') && !raw_src.starts_with("//") && raw_src.len() <= 2048)
                || (lower.starts_with("data:image/")
                    && raw_src.len() <= 1_800_000
                    && raw_src.split_once(',').is_some_and(|(meta, payload)| {
                        matches!(
                            meta.to_ascii_lowercase().as_str(),
                            "data:image/png;base64"
                                | "data:image/jpeg;base64"
                                | "data:image/jpg;base64"
                                | "data:image/webp;base64"
                                | "data:image/gif;base64"
                        ) && !payload.trim().is_empty()
                    }))
            {
                raw_src.to_string()
            } else {
                String::new()
            };
            SlideBlockContent::Image {
                src: safe_src,
                caption: obj
                    .get("caption")
                    .or_else(|| obj.get("title"))
                    .and_then(|v| v.as_str())
                    .map(String::from),
            }
        }
        _ => SlideBlockContent::Text {
            markdown: obj
                .get("markdown")
                .and_then(|v| v.as_str())
                .unwrap_or_default()
                .into(),
        },
    }
}

fn invalid(reason: &str) -> ToolError {
    ToolError::InvalidArgs(reason.into())
}

pub(super) fn check_sentence_cues(frame: &SlideFrame, narration: &str) -> Result<(), ToolError> {
    let count = sentence_count(narration);
    if frame.animations.iter().flatten().any(|cue| {
        cue.trigger == SlideTrigger::Sentence && !(1..=count).contains(&(cue.sentence.unwrap_or(0) as usize))
    }) {
        return Err(invalid("改稿会使逐句动画失去对应句子。请用 slide_update_frame 同时提交 stepNarration 和调整后的 animations。"));
    }
    Ok(())
}

// Match the browser's UTF-16 range offsets when an AI edit inserts or removes text.
fn rebase_text_runs(runs: &mut Vec<SlideTextRun>, before: &str, after: &str) {
    if runs.is_empty() || before == after { return; }
    let old = before.encode_utf16().count();
    let new = after.encode_utf16().count();
    if old == new { return; }
    let prefix = before.chars().zip(after.chars()).take_while(|(a,b)| a == b)
        .map(|(c,_)| c.len_utf16()).sum::<usize>();
    let suffix = before.chars().rev().zip(after.chars().rev()).take_while(|(a,b)| a == b)
        .map(|(c,_)| c.len_utf16()).sum::<usize>().min(old.min(new) - prefix);
    let right = old - suffix;
    let shifted = |n: usize| new - (old - n.min(old));
    runs.retain_mut(|run| {
        if run.end > prefix {
            if run.start >= right {
                run.start = shifted(run.start);
            } else if run.start > prefix {
                run.start = new - suffix;
            }
            run.end = if run.end >= right { shifted(run.end) } else { prefix };
        }
        run.start < run.end
    });
}

fn slide_theme(args: &Value) -> Result<Option<String>, ToolError> {
    args.get("theme").map(|value| value.as_str()
        .filter(|v| matches!(*v, "paper" | "academic" | "dark")).map(str::to_owned)
        .ok_or_else(|| invalid("theme 必须是 paper、academic 或 dark"))).transpose()
}

fn block_style(args: &Value, previous: Option<&SlideBlockStyle>) -> Result<Option<SlideBlockStyle>, ToolError> {
    let Some(patch) = args.get("style") else { return Ok(previous.cloned()) };
    let fields = patch.as_object().ok_or_else(|| invalid("style 必须为对象"))?;
    let schema = crate::schemas::slide_style_schema();
    let mut next = serde_json::to_value(previous.cloned().unwrap_or_default()).unwrap();
    for (key, value) in fields {
        let rule = &schema["properties"][key];
        if rule.is_null() || value.is_null() ||
            rule["enum"].as_array().is_some_and(|choices| !choices.contains(value)) ||
            (key == "indent" && !value.as_u64().is_some_and(|n| n <= 8)) {
            return Err(invalid(&format!("不支持的样式或取值 style.{key}")));
        }
        next[key] = value.clone();
    }
    serde_json::from_value(next).map(Some).map_err(|_| invalid("style 属性类型错误"))
}

async fn material_image(ctx: &StudyToolContext, args: &Value) -> Result<Option<String>, ToolError> {
    if args.get("materialId").is_none() { return Ok(None); }
    if args.get("src").is_some() || args["kind"] != "image" {
        return Err(invalid("materialId 仅用于 image，请不要同时指定 src"));
    }
    let id = req_str(args, "materialId")?;
    let file = ctx.document.read().await.sources.iter()
        .find(|s| s.id == id && s.kind == "image").and_then(|s| s.file_path.clone())
        .ok_or_else(|| invalid("当前笔记本中找不到该图片资料"))?;
    let root = ctx.workspace_root.clone();
    let url = tokio::task::spawn_blocking(move || {
        let path = super::dispatch_read::confined_study_path(&root, &file)?;
        if !path.starts_with(root.canonicalize().ok()?.join("sources")) { return None; }
        study_image_data_url(&path)
    }).await.map_err(|_| invalid("读取图片失败"))?;
    url.map(Some).ok_or_else(|| invalid("图片不可用，请使用当前笔记本的 PNG、JPEG、GIF 或 WebP 资料"))
}

fn content_patch(kind: &str, args: &Value, image: Option<String>, old: Option<&SlideBlockContent>)
    -> Result<SlideBlockContent, ToolError> {
    if !matches!(kind, "text" | "table" | "image" | "callout") {
        return Err(invalid("未知 Slide 块类型"));
    }
    for field in ["title", "body", "markdown", "caption", "src"] {
        if args.get(field).is_some_and(|v| !v.is_string()) {
            return Err(invalid(&format!("{field} 必须是字符串")));
        }
    }
    let strings = |v: &Value| v.as_array().is_some_and(|a| a.iter().all(Value::is_string));
    if args.get("headers").is_some_and(|v| !strings(v))
        || args.get("rows").is_some_and(|v| !v.as_array().is_some_and(|rows| rows.iter().all(strings))) {
        return Err(invalid("表头须为字符串数组，表格数据须为二维字符串数组"));
    }
    for field in ["x", "y", "width", "height", "fontScale"] {
        if args.get(field).is_some_and(|v| !v.is_number()) {
            return Err(invalid(&format!("{field} 必须是数值")));
        }
    }
    if args.get("revealOrder").is_some_and(|v| !v.as_u64().is_some_and(|n| n <= u32::MAX as u64))
        || args.get("revealEffect").is_some_and(|v| !matches!(v.as_str(), Some("fade" | "rise" | "wipe" | "zoom"))) {
        return Err(invalid("进入顺序或效果无效"));
    }
    let mut content = parse_slide_block_content(kind, args);
    match &mut content {
        SlideBlockContent::Image { src, caption } => {
            if let Some(url) = image { *src = url; }
            if let Some(SlideBlockContent::Image { src: previous, caption: label }) = old {
                if args.get("src").is_none() && args.get("materialId").is_none() { src.clone_from(previous); }
                if args.get("caption").is_none() && args.get("title").is_none() { caption.clone_from(label); }
            }
            if src.is_empty() && args.get("src").is_some() {
                return Err(invalid("图片地址不可用，请用 materialId 或有效的图片地址"));
            }
        }
        SlideBlockContent::Text { markdown } => {
            if let Some(SlideBlockContent::Text { markdown: previous }) = old {
                if args.get("markdown").is_none() { markdown.clone_from(previous); }
            }
        }
        SlideBlockContent::Table { headers, rows } => {
            if let Some(SlideBlockContent::Table { headers: columns, rows: data }) = old {
                if args.get("headers").is_none() { headers.clone_from(columns); }
                if args.get("rows").is_none() { rows.clone_from(data); }
            }
        }
        SlideBlockContent::Callout { title, body, tone } => {
            if let Some(SlideBlockContent::Callout { title: t, body: b, tone: color }) = old {
                if args.get("title").is_none() { title.clone_from(t); }
                if args.get("body").is_none() && args.get("markdown").is_none() { body.clone_from(b); }
                if args.get("tone").is_none() { tone.clone_from(color); }
            }
        }
    }
    Ok(content)
}

fn checked_frame(doc: &CanvasDocument, args: &Value) -> Result<usize, ToolError> {
    let id = req_str(args, "frameId")?;
    let i = args["frameIndex"].as_u64().and_then(|n| usize::try_from(n).ok())
        .ok_or_else(|| invalid("缺少从 0 开始的 frameIndex"))?;
    if !doc.slide_deck.frames.get(i).is_some_and(|f| f.id == id) {
        return Err(invalid("页序已变或页面不存在，请重新读取课件"));
    }
    Ok(i)
}

pub(super) async fn update_frame(args: &Value, ctx: &StudyToolContext) -> Result<DispatchOutput, ToolError> {
    if super::dispatch_canvas::value_contains_mathboard_fence(args) {
        return Err(invalid("MATHBOARD_FENCE_WRITE_BLOCKED"));
    }
    let mut doc = ctx.document.write().await;
    let i = checked_frame(&doc, args)?;
    let theme = slide_theme(args)?;
    let title = args.get("deckTitle").map(|_| req_str(args, "deckTitle")).transpose()?;
    let page = args.get("frameTitle").map(|_| req_str(args, "frameTitle")).transpose()?;
    let transition = page_transition(args)?;
    let frames = &doc.slide_deck.frames;
    let narration = args.get("stepNarration").map(|v| {
        v.as_str().map(str::trim).ok_or_else(|| invalid("stepNarration 必须是文本。"))
    }).transpose()?;
    let mut animations = None;
    if let Some(text) = narration {
        if !slide_steps::active(&doc) || slide_steps::step_index(frames, &doc.steps, i).is_none() {
            return Err(invalid("本页还没有 Step，请通过 slide_prepare_steps 一次补齐。"));
        }
        validate_step_narration(i + 1, text)?;
        let ids = frames[i].blocks.iter().map(|b| b.id.clone()).collect::<Vec<_>>();
        animations = page_animations(args, &ids, Some(text))?;
        if animations.is_none() { check_sentence_cues(&frames[i], text)?; }
    } else if args.get("animations").is_some() {
        return Err(invalid("仅修改动画请用 slide_set_frame_animations。"));
    }
    let order = args.get("blockOrder").map(|v| {
        let ids: Vec<String> = serde_json::from_value(v.clone()).map_err(|_| invalid("blockOrder 应为块 id 列表"))?;
        if ids.len() != frames[i].blocks.len() || ids.iter().collect::<std::collections::HashSet<_>>().len() != ids.len()
            || frames[i].blocks.iter().any(|b| !ids.contains(&b.id)) {
            return Err(invalid("blockOrder 必须包含本页每个块 id 各一次"));
        }
        Ok(ids)
    }).transpose()?;
    let swap = args.get("swapWithFrameId").map(|id| frames.iter().position(|f| id.as_str() == Some(&f.id))
        .filter(|&j| j != i).ok_or_else(|| invalid("请指定另一页的 id"))).transpose()?;
    if transition.is_none() && order.is_none() && title.is_none() && page.is_none() && theme.is_none() && swap.is_none() && narration.is_none() {
        return Err(invalid("请提供至少一项页面修改"));
    }
    if let Some(j) = swap {
        let step = |n: usize| slide_steps::step_index(frames, &doc.steps, n);
        let pair = if slide_steps::active(&doc) { (step(i), step(j)) } else { (None, None) };
        match pair {
            (Some(a), Some(b)) => {
                if !slide_steps::swap_steps(&mut doc, a, b) { return Err(invalid("页面 Step 对应不唯一")); }
                doc.steps[a].step_index = a as u32 + 1;
                doc.steps[b].step_index = b as u32 + 1;
            }
            (None, None) => doc.slide_deck.frames.swap(i, j),
            _ => return Err(invalid("交换时请同时选择两张已讲解页或两张草稿页")),
        }
    }
    if let Some(value) = title { doc.slide_deck.title = value; }
    if theme.is_some() { doc.slide_deck.theme = theme; }
    let index = swap.unwrap_or(i);
    if let Some(text) = narration {
        // A swap moves the existing Step with its page. Never create a partial lesson here.
        if let Some(n) = slide_steps::step_index(&doc.slide_deck.frames, &doc.steps, index) {
            let focus = &mut doc.steps[n].focus;
            if focus.bubble.as_deref() != Some(text) { slide_steps::set_script(focus, text); }
        }
    }
    let frame = &mut doc.slide_deck.frames[index];
    if animations.is_some() { frame.animations = animations; }
    if let Some(value) = page { frame.title = value; }
    if transition.is_some() { frame.transition = transition; }
    if let Some(ids) = order {
        let indices: std::collections::HashMap<_, _> = ids.into_iter().enumerate().map(|(n, id)| (id, n)).collect();
        frame.blocks.sort_by_key(|b| indices[&b.id]);
    }
    let id = frame.id.clone();
    doc.revision += 1;
    doc.sync_active_session_stage();
    Ok(DispatchOutput::step(format!("已更新幻灯片 {id}，当前为第 {} 页", swap.unwrap_or(i) + 1),
        Some(StudyUiEffect::CanvasMutated { document: doc.clone(), focus_target_id: Some(id) })))
}

pub(super) async fn remove_block(args: &Value, ctx: &StudyToolContext) -> Result<DispatchOutput, ToolError> {
    let block = req_str(args, "blockId")?;
    let mut doc = ctx.document.write().await;
    let i = checked_frame(&doc, args)?;
    let frames = &doc.slide_deck.frames;
    let id = frames[i].id.clone();
    let pos = frames[i].blocks.iter().position(|b| b.id == block).ok_or_else(|| invalid("未找到本页对象"))?;
    if frames[i].blocks[pos].locked {
        return Err(invalid("此对象已锁定，请先在层级管理窗格解锁。"));
    }
    if slide_steps::active(&doc) {
        let CanvasDocument { slide_deck, steps, .. } = &mut *doc;
        for step in steps.iter_mut().filter(|s| slide_steps::page_id(&slide_deck.frames, s) == Some(&id)) {
            step.slide_frame_id = Some(id.clone());
            let retarget = |target: &mut Option<String>| {
                if target.as_ref() == Some(&block) { *target = Some(id.clone()); }
            };
            retarget(&mut step.focus.target_card_id);
            for beat in &mut step.focus.narration_beats { retarget(&mut beat.target_card_id); }
        }
    }
    let frame = &mut doc.slide_deck.frames[i];
    frame.blocks.remove(pos);
    if let Some(cues) = &mut frame.animations {
        cues.retain(|a| a.block_id != block && a.source_id.as_ref() != Some(&block));
    }
    doc.revision += 1;
    doc.sync_active_session_stage();
    let document = doc.clone();
    drop(doc);
    let mut focus = ctx.current_focus.write().await;
    if focus.target_card_id.as_ref() == Some(&block) { focus.target_card_id = Some(id.clone()); }
    for beat in &mut focus.narration_beats {
        if beat.target_card_id.as_ref() == Some(&block) { beat.target_card_id = Some(id.clone()); }
    }
    Ok(DispatchOutput::step(format!("已从幻灯片 {id} 删除对象 {block} 和关联动画"),
        Some(StudyUiEffect::CanvasMutated { document, focus_target_id: Some(id) })))
}
