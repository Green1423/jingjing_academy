//! Canvas card, edge and mindmap mutation tools.

use super::{DispatchOutput, StudyToolContext, StudyUiEffect, ToolError};
use crate::args::req_str;
use kernel_vault::*;
use serde_json::Value;
use std::sync::atomic::Ordering;

pub(super) async fn upsert_card(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let id = req_str(args, "id")?;
    let title = req_str(args, "title")?;
    let markdown = req_str(args, "markdown")?;
    let kind = match args.get("kind").and_then(|v| v.as_str()).unwrap_or("note") {
        "clip" => CardKind::Clip,
        "mindmap" => CardKind::Mindmap,
        "slide-stage" => CardKind::SlideStage,
        "live" => CardKind::Live,
        "text" => CardKind::Text,
        "image" => CardKind::Image,
        _ => CardKind::Note,
    };
    let step_badge = args
        .get("stepBadge")
        .and_then(|v| v.as_u64())
        .map(|n| n as u32);

    let mut doc = ctx.document.write().await;
    let is_brand_new = !doc.cards.iter().any(|c| c.id == id);
    if is_brand_new {
        let inserted_so_far = ctx.cards_inserted_this_step.load(Ordering::SeqCst);
        if inserted_so_far >= 1 {
            return Ok(DispatchOutput::step(
                "【单步节奏护栏】本步已经新建过 1 张画布卡片，严禁在同一 Step 内一次插入多张卡片！请立即调用 `stage_point_and_say` 对刚才这张卡片做 120~260 字的深度纯教学讲解（不要写元话语），然后调用 `commit_step` 把控制权交给用户；下一张卡片留到下一个 Step 再画。",
                None,
            ));
        }
        ctx.cards_inserted_this_step.fetch_add(1, Ordering::SeqCst);
    }
    let count = doc.cards.len();
    let default_x = 120.0 + ((count % 2) as f64) * 460.0;
    let default_y = 80.0 + ((count / 2) as f64) * 280.0;
    let x = args.get("x").and_then(|v| v.as_f64()).unwrap_or(default_x);
    let y = args.get("y").and_then(|v| v.as_f64()).unwrap_or(default_y);

    if let Some(existing) = doc.cards.iter_mut().find(|c| c.id == id) {
        existing.title = title.clone();
        existing.markdown = markdown;
        existing.kind = kind;
        existing.revealed = true;
        existing.locked_preview = false;
        if step_badge.is_some() {
            existing.step_badge = step_badge;
        }
    } else {
        doc.cards.push(CanvasCard {
            id: id.clone(),
            kind,
            title: title.clone(),
            x,
            y,
            width: 390.0,
            height: 220.0,
            markdown,
            digestion: DigestionState::AiDraft,
            source_anchor: None,
            step_badge,
            revealed: true,
            locked_preview: false,
            ref_doc_id: None,
        });
    }
    doc.revision += 1;
    let snapshot_doc = doc.clone();
    ctx.current_focus.write().await.target_card_id = Some(id.clone());
    Ok(DispatchOutput::step(
        format!("已更新画布卡片 `{id}` ({title})"),
        Some(StudyUiEffect::CanvasMutated {
            document: snapshot_doc,
            focus_target_id: Some(id),
        }),
    ))
}

pub(super) async fn connect(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let source = req_str(args, "source")?;
    let target = req_str(args, "target")?;
    let id = args
        .get("id")
        .and_then(|v| v.as_str())
        .map(String::from)
        .unwrap_or_else(|| format!("edge-{source}-{target}"));
    let label = args.get("label").and_then(|v| v.as_str()).map(String::from);
    let highlighted = args
        .get("highlighted")
        .and_then(|v| v.as_bool())
        .unwrap_or(true);

    let mut doc = ctx.document.write().await;
    if let Some(e) = doc.edges.iter_mut().find(|e| e.id == id) {
        e.label = label;
        e.highlighted = highlighted;
        e.animated = highlighted;
    } else {
        doc.edges.push(CanvasEdge {
            id: id.clone(),
            source,
            target,
            label,
            highlighted,
            animated: highlighted,
        });
    }
    doc.revision += 1;
    let snapshot_doc = doc.clone();
    Ok(DispatchOutput::step(
        format!("已连接推演路径 `{id}`"),
        Some(StudyUiEffect::CanvasMutated {
            document: snapshot_doc,
            focus_target_id: None,
        }),
    ))
}

pub(super) async fn upsert_mindmap_node(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let parent_id = req_str(args, "parentId")?;
    let id = req_str(args, "id")?;
    let text = req_str(args, "text")?;
    let note = args.get("note").and_then(|v| v.as_str()).map(String::from);

    let mut doc = ctx.document.write().await;
    let exists = mindmap_contains_id(&doc.mindmap.root, &id);
    if !exists {
        let inserted_so_far = ctx.nodes_inserted_this_step.load(Ordering::SeqCst);
        if inserted_so_far >= 2 {
            return Ok(DispatchOutput::step(
                "【单步节奏护栏】本步已新增 2 个思维导图节点。请先调用 `stage_point_and_say` 对刚展开的节点进行充实讲解，再调用 `commit_step` 暂停，剩余节点留到下一步展开。",
                None,
            ));
        }
        ctx.nodes_inserted_this_step.fetch_add(1, Ordering::SeqCst);
    }
    let inserted = upsert_mindmap_recursive(
        &mut doc.mindmap.root,
        &parent_id,
        MindmapNode {
            id: id.clone(),
            text: text.clone(),
            note,
            mastery: Some(DigestionState::AiDraft),
            collapsed: false,
            image_url: None,
            children: vec![],
        },
    );
    if !inserted {
        // Fallback attach to root
        doc.mindmap.root.children.push(MindmapNode {
            id: id.clone(),
            text: text.clone(),
            note: None,
            mastery: Some(DigestionState::AiDraft),
            collapsed: false,
            image_url: None,
            children: vec![],
        });
    }
    doc.revision += 1;
    let snapshot_doc = doc.clone();
    ctx.current_focus.write().await.target_card_id = Some(id.clone());
    Ok(DispatchOutput::step(
        format!("已更新导图节点 `{id}`: {text}"),
        Some(StudyUiEffect::CanvasMutated {
            document: snapshot_doc,
            focus_target_id: Some(id),
        }),
    ))
}

fn mindmap_contains_id(node: &MindmapNode, target: &str) -> bool {
    if node.id == target {
        return true;
    }
    node.children.iter().any(|c| mindmap_contains_id(c, target))
}

fn upsert_mindmap_recursive(node: &mut MindmapNode, parent_id: &str, new_child: MindmapNode) -> bool {
    if node.id == parent_id {
        if let Some(existing) = node.children.iter_mut().find(|c| c.id == new_child.id) {
            existing.text = new_child.text;
            existing.note = new_child.note;
        } else {
            node.children.push(new_child);
        }
        return true;
    }
    for child in &mut node.children {
        if upsert_mindmap_recursive(child, parent_id, new_child.clone()) {
            return true;
        }
    }
    false
}
