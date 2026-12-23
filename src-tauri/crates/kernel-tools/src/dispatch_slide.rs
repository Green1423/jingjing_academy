//! Slide deck authoring tools and slide layout helpers.

use super::{DispatchOutput, StudyToolContext, StudyUiEffect, ToolError};
use crate::args::req_str;
use kernel_vault::*;
use serde_json::Value;

pub(super) async fn create_deck(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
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
            let content = parse_slide_block_content(kind, rb);

            if first_block_id.is_none() {
                first_block_id = Some(block_id.clone());
            }
            block_ids.push(block_id.clone());
            blocks.push(SlideBlock {
                id: block_id,
                x,
                y,
                width,
                height,
                reveal_order,
                reveal_effect: None,
                font_scale,
                content,
            });
        }

        let notes = rf
            .get("notes")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from);
        let notes_label = if speaker_notes_missing(notes.as_deref()) {
            "缺失".to_string()
        } else {
            format!("{} 字", notes.as_deref().unwrap_or("").chars().count())
        };

        summary_lines.push(format!(
            "P{} `{}` ({}): blocks=[{}] notes={}",
            fi + 1,
            frame_id,
            frame_title,
            block_ids.join(", "),
            notes_label
        ));
        frames.push(SlideFrame {
            id: frame_id,
            title: frame_title,
            blocks,
            notes,
        });
    }

    let missing_note_pages: Vec<usize> = frames
        .iter()
        .enumerate()
        .filter(|(_, f)| speaker_notes_missing(f.notes.as_deref()))
        .map(|(i, _)| i + 1)
        .collect();
    let page_count = frames.len();
    let notes_status = if missing_note_pages.is_empty() {
        format!("✅ 全部 {page_count} 页讲稿已就绪（每页 notes 已写入）。")
    } else {
        let pages = missing_note_pages
            .iter()
            .map(|n| n.to_string())
            .collect::<Vec<_>>()
            .join("、");
        format!(
            "⚠ 第 {pages} 页的讲稿缺失或仍是占位内容：请立即调用 slide_set_frame_notes 逐页补全完整口播讲稿（每页 120~260 字）。"
        )
    };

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
    doc.slide_deck.title = deck_title.clone();
    doc.slide_deck.frames = frames;
    doc.revision += 1;
    let snapshot_doc = doc.clone();
    if let Some(ref fid) = first_block_id {
        ctx.current_focus.write().await.target_card_id = Some(fid.clone());
    }

    Ok(DispatchOutput::step(
        format!(
            "已保存整套 Slide「{deck_title}」（共 {page_count} 页，严格保留原始 1920x1080 坐标）：\n{}\n\n[版式线框检查（若发现 OVERLAP 请用 slide_upsert_block 微调坐标）]\n{}\n\n[讲稿检查] {notes_status}\n\n【备课阶段】请先确认整套 Slide 版式与每页 notes 讲稿全部定稿；备课时不要调用 stage_point_and_say 或 commit_step。若用户本轮已明确说出「开始讲解」且全部页面讲稿已补齐，才从第 1 页起用 stage_point_and_say 指向具体 blockId 逐页讲解并调用 commit_step；否则等待用户明确点击「开始讲解」。",
            summary_lines.join("\n"),
            wireframes.join("\n")
        ),
        Some(StudyUiEffect::CanvasMutated {
            document: snapshot_doc,
            focus_target_id: first_block_id,
        }),
    ))
}

/// Notes that are empty or obviously just a placeholder do not count as a finished 讲稿.
fn speaker_notes_missing(notes: Option<&str>) -> bool {
    let Some(raw) = notes else { return true };
    let text = raw.trim();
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
    stripped.chars().count() <= 24
        && (stripped.starts_with("待补充")
            || stripped.starts_with("待填写")
            || stripped.starts_with("todo")
            || stripped.starts_with("tbd")
            || stripped.starts_with("占位"))
}

pub(super) async fn set_frame_notes(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    if super::dispatch_canvas::value_contains_mathboard_fence(args) {
        return Err(ToolError::InvalidArgs(
            "MATHBOARD_FENCE_WRITE_BLOCKED: AI 不能在任何 Slide 文本/讲稿中手写 mathboard 围栏；请用 canvas_insert_math_image 插入只读数学图。".into(),
        ));
    }
    let frame_idx = args
        .get("frameIndex")
        .and_then(|v| v.as_u64())
        .ok_or_else(|| {
            ToolError::InvalidArgs(
                "Missing integer argument `frameIndex` (从 0 开始的幻灯片页索引)".into(),
            )
        })? as usize;
    let notes = req_str(args, "notes")?.trim().to_string();
    if speaker_notes_missing(Some(&notes)) {
        return Err(ToolError::InvalidArgs(
            "`notes` 不能为空或占位文本；请写入本页完整口播讲稿（120~260 字）".into(),
        ));
    }

    let mut doc = ctx.document.write().await;
    let total = doc.slide_deck.frames.len();
    if frame_idx >= total {
        return Err(ToolError::InvalidArgs(format!(
            "frameIndex {frame_idx} 越界：当前 Slide 共 {total} 页（索引从 0 开始）"
        )));
    }
    let (frame_title, frame_id, focus_target) = {
        let frame = &mut doc.slide_deck.frames[frame_idx];
        frame.notes = Some(notes.clone());
        (
            frame.title.clone(),
            frame.id.clone(),
            frame.blocks.first().map(|b| b.id.clone()),
        )
    };
    let remaining: Vec<usize> = doc
        .slide_deck
        .frames
        .iter()
        .enumerate()
        .filter(|(_, f)| speaker_notes_missing(f.notes.as_deref()))
        .map(|(i, _)| i + 1)
        .collect();
    doc.revision += 1;
    let snapshot_doc = doc.clone();
    drop(doc);
    if let Some(ref target) = focus_target {
        ctx.current_focus.write().await.target_card_id = Some(target.clone());
    }

    let char_count = notes.chars().count();
    let tail = if remaining.is_empty() {
        format!(
            "✅ 整套 Slide 共 {total} 页的讲稿已全部补齐。请完成最后的版式检查：若用户本轮已明确要求「开始讲解」，现在就从第 1 页起用 stage_point_and_say + commit_step 逐页开讲；否则等待用户明确点击「开始讲解」，在收到开始指令前不要调用 stage_point_and_say 或 commit_step。"
        )
    } else {
        let pages = remaining
            .iter()
            .map(|n| n.to_string())
            .collect::<Vec<_>>()
            .join("、");
        format!(
            "仍有 {} 页缺少讲稿（第 {pages} 页），请继续用 slide_set_frame_notes 补齐；备课时不要调用 stage_point_and_say / commit_step。",
            remaining.len()
        )
    };
    Ok(DispatchOutput::step(
        format!(
            "已写入 Slide 第 {} 页「{frame_title}」(`{frame_id}`) 的讲稿（{char_count} 字）。{tail}",
            frame_idx + 1
        ),
        Some(StudyUiEffect::CanvasMutated {
            document: snapshot_doc,
            focus_target_id: focus_target,
        }),
    ))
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
    let frame_idx = args.get("frameIndex").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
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

    let content = parse_slide_block_content(&kind, args);
    if frame_idx >= 200 {
        return Err(ToolError::InvalidArgs(format!(
            "frameIndex {frame_idx} 超出安全范围：单套 Slide 最多 200 页；未写入任何内容。"
        )));
    }

    let mut doc = ctx.document.write().await;
    while doc.slide_deck.frames.len() <= frame_idx {
        let idx = doc.slide_deck.frames.len() + 1;
        doc.slide_deck.frames.push(SlideFrame {
            id: format!("frame-{idx}"),
            title: frame_title_opt
                .clone()
                .unwrap_or_else(|| format!("第 {idx} 页")),
            blocks: vec![],
            notes: None,
        });
    }
    let frame = &mut doc.slide_deck.frames[frame_idx];
    if let Some(ft) = frame_title_opt {
        frame.title = ft;
    }

    // Clear initial empty placeholder block `blk-1` when AI writes real content
    if block_id != "blk-1" {
        frame.blocks.retain(|b| {
            if b.id != "blk-1" {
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
        id: block_id.clone(),
        x,
        y,
        width,
        height,
        reveal_order,
        reveal_effect: None,
        font_scale,
        content,
    };
    if let Some(existing) = frame.blocks.iter_mut().find(|b| b.id == block_id) {
        *existing = block;
    } else {
        frame.blocks.push(block);
    }

    let wf = render_slide_wireframe(frame);
    doc.revision += 1;
    let snapshot_doc = doc.clone();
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
