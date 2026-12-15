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

        summary_lines.push(format!(
            "P{} `{}` ({}): blocks=[{}]",
            fi + 1,
            frame_id,
            frame_title,
            block_ids.join(", ")
        ));
        frames.push(SlideFrame {
            id: frame_id,
            title: frame_title,
            blocks,
            notes,
        });
    }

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

    let page_count = frames.len();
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
            "已制作完成整套 PPT「{deck_title}」（共 {page_count} 页，严格保留原始 1920x1080 坐标）：\n{}\n\n[版式线框检查（若发现 OVERLAP 请用 slide_upsert_block 微调坐标后再讲）]\n{}\n\n若版式无重叠，请从第 1 页开始用 stage_point_and_say 指向具体 blockId 进行逐页讲解，并调用 commit_step。",
            summary_lines.join("\n"),
            wireframes.join("\n")
        ),
        Some(StudyUiEffect::CanvasMutated {
            document: snapshot_doc,
            focus_target_id: first_block_id,
        }),
    ))
}

pub(super) async fn upsert_block(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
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
        "image" => SlideBlockContent::Image {
            src: obj
                .get("src")
                .and_then(|v| v.as_str())
                .unwrap_or_default()
                .into(),
            caption: obj
                .get("caption")
                .or_else(|| obj.get("title"))
                .and_then(|v| v.as_str())
                .map(String::from),
        },
        _ => SlideBlockContent::Text {
            markdown: obj
                .get("markdown")
                .and_then(|v| v.as_str())
                .unwrap_or_default()
                .into(),
        },
    }
}
