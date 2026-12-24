//! Canvas card, edge and mindmap mutation tools.

use super::{DispatchOutput, StudyToolContext, StudyUiEffect, ToolError};
use crate::args::req_str;
use chrono::Utc;
use kernel_vault::*;
use serde_json::Value;
use std::sync::atomic::Ordering;
use uuid::Uuid;

/// Canvas steps may split one teaching idea across several short cards. They
/// are all narrated before a single `commit_step`, so they still produce only
/// one Step snapshot and one learner pause.
const MAX_NEW_CANVAS_CARDS_PER_STEP: usize = 6;

/// Detect a fenced `mathboard` info string regardless of fence character,
/// length (>=3), spacing, tilde vs backtick, or up-to-three-space indentation.
/// Raw model-authored fences bypass the read-only Canvas math image route.
pub(super) fn contains_mathboard_fence(text: &str) -> bool {
    for line in text.lines() {
        let indent = line.chars().take_while(|ch| *ch == ' ').count();
        if indent > 3 {
            continue;
        }
        let rest = &line[indent..];
        let Some(fence_char) = rest.chars().next().filter(|ch| matches!(ch, '`' | '~')) else {
            continue;
        };
        let fence_len = rest.chars().take_while(|ch| *ch == fence_char).count();
        if fence_len < 3 {
            continue;
        }
        let info = rest[fence_char.len_utf8() * fence_len..].trim_start();
        let language = info.split_whitespace().next().unwrap_or_default().to_ascii_lowercase();
        if language == "mathboard" {
            return true;
        }
    }
    false
}

fn markdown_mathboard_reference(title: &str, file_name: &str) -> String {
    let label = title.replace('\\', "\\\\").replace('[', "\\[").replace(']', "\\]");
    let destination = file_name.replace('\\', "\\\\").replace('(', "%28").replace(')', "%29");
    format!("[{label}]({destination})")
}

pub(super) fn value_contains_mathboard_fence(value: &Value) -> bool {
    match value {
        Value::String(text) => contains_mathboard_fence(text),
        Value::Array(items) => items.iter().any(value_contains_mathboard_fence),
        Value::Object(map) => map.values().any(value_contains_mathboard_fence),
        _ => false,
    }
}

pub(super) async fn upsert_card(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let id = req_str(args, "id")?;
    let title = req_str(args, "title")?;
    let markdown = req_str(args, "markdown")?;
    if contains_mathboard_fence(&markdown) {
        return Err(ToolError::InvalidArgs(
            "MATHBOARD_FENCE_WRITE_BLOCKED: AI 不能手写 mathboard 底层片段；请调用 canvas_insert_math_image(fileId=...) 插入本会话已有的数学画板，由舞台动作层生成只读快照。".into(),
        ));
    }
    // S1/S2… belongs to committed snapshots, never to model-authored card
    // metadata. Reject the attempt before touching counters or the document.
    if args.get("stepBadge").is_some() {
        return Err(ToolError::InvalidArgs(
            "STEP_BADGE_READ_ONLY: stepBadge（S1/S2…）由系统根据已提交的 Step 快照生成，模型只读且不得传入。一次生成只推进当前一个 Step；请省略 stepBadge，不要自行编号或同时生成后续 Step。".into(),
        ));
    }
    let kind = match args.get("kind").and_then(|v| v.as_str()).unwrap_or("note") {
        "clip" => CardKind::Clip,
        "mindmap" => CardKind::Mindmap,
        "slide-stage" => CardKind::SlideStage,
        "live" => CardKind::Live,
        "text" => CardKind::Text,
        "image" => CardKind::Image,
        _ => CardKind::Note,
    };
    // Optional atomic edge: create/update card and connect an existing source
    // card into it in one tool call. The model is told to pass this for every
    // new knowledge card after the first; commit_step still verifies the graph.
    let connect_from = args
        .get("connectFrom")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from);
    let link_label = args
        .get("linkLabel")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from);

    let mut doc = ctx.document.write().await;
    let is_brand_new = !doc.cards.iter().any(|c| c.id == id);
    if let Some(ref source) = connect_from {
        let valid = source != &id && doc.cards.iter().any(|c| c.id == *source);
        if !valid {
            return Err(ToolError::InvalidArgs(format!(
                "【卡片连线参数无效】`connectFrom=\"{source}\"` 不是当前画布上另一张已存在的卡。本次未写入或修改任何卡片。请先把源卡建好，并为新卡传入已存在的 `connectFrom`；也可以先创建卡片，再用 `canvas_connect(source,target)` 明确连线。"
            )));
        }
    }
    if is_brand_new {
        let inserted_so_far = ctx.cards_inserted_this_step.load(Ordering::SeqCst);
        if inserted_so_far >= MAX_NEW_CANVAS_CARDS_PER_STEP {
            return Err(ToolError::ExecutionFailed(format!(
                "【单步卡片上限】本 Step 已新建 {MAX_NEW_CANVAS_CARDS_PER_STEP} 张画布卡片；请先依次用 `stage_point_and_say` 讲完已新建的卡片，再只调用一次 `commit_step` 合并为一个 Step。剩余内容留到下一个 Step 再建，不要在本 Step 继续插入。"
            )));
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
        existing.ref_doc_id = None;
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
            step_badge: None,
            revealed: true,
            manual_height: false,
            locked_preview: false,
            ref_doc_id: None,
        });
        ctx.new_canvas_cards_this_step
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .push(id.clone());
    }
    let linked_from = if let Some(ref source) = connect_from {
        let edge_id = format!("edge-{source}-{id}");
        if let Some(edge) = doc.edges.iter_mut().find(|e| e.id == edge_id) {
            edge.source = source.clone();
            edge.target = id.clone();
            edge.label = link_label.clone();
            edge.highlighted = true;
            edge.animated = true;
        } else {
            doc.edges.push(CanvasEdge {
                id: edge_id,
                source: source.clone(),
                target: id.clone(),
                label: link_label.clone(),
                highlighted: true,
                animated: true,
            });
        }
        Some(source.as_str())
    } else {
        None
    };
    doc.revision += 1;
    let snapshot_doc = doc.clone();
    ctx.current_focus.write().await.target_card_id = Some(id.clone());
    Ok(DispatchOutput::step(
        match linked_from {
            Some(source) => format!("已更新画布卡片 `{id}` ({title})，并自动连接 `{source}` → `{id}`。"),
            None => format!("已更新画布卡片 `{id}` ({title})"),
        },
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
    if source == target {
        return Err(ToolError::InvalidArgs(format!(
            "【连线未写入】源卡与目标卡不能相同（`{source}`）。请把一张知识卡连接到另一张已存在的知识卡。"
        )));
    }
    let unknown = [source.as_str(), target.as_str()]
        .into_iter()
        .filter(|card_id| !doc.cards.iter().any(|c| c.id == *card_id))
        .collect::<Vec<_>>();
    if !unknown.is_empty() {
        return Err(ToolError::InvalidArgs(format!(
            "【连线未写入】找不到卡片 {}。请使用本步刚创建或画布上已存在的精确卡片 id 再调用 `canvas_connect`；不要引用不存在的 id。",
            unknown.iter().map(|id| format!("`{id}`")).collect::<Vec<_>>().join("、")
        )));
    }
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

/// Semantic AI action: snapshot an existing math file from THIS session into
/// a read-only canvas card. The model never supplies raw fence JSON or a
/// viewport; the stage action layer reads the source snapshot and renders it.
pub(super) async fn insert_math_image(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    if ctx.prefetch {
        return Err(ToolError::ExecutionFailed(
            "PREFETCH_BLOCKED: 预取回合不插入卡片。".into(),
        ));
    }
    let requested_id = match args.get("fileId") {
        None | Some(Value::Null) => None,
        Some(Value::String(value)) if !value.trim().is_empty() => Some(value.trim().to_string()),
        Some(_) => return Err(ToolError::InvalidArgs("fileId 必须是非空字符串或省略".into())),
    };
    let mut doc = ctx.document.write().await;
    let Some(session_id) = doc.active_session_id.clone() else {
        return Err(ToolError::ExecutionFailed("STAGE_REQUIRES_STEP: 当前没有活跃学习会话，先唤起画布 Step 讲解。".into()));
    };
    let Some(session) = doc.sessions.iter().find(|s| s.id == session_id) else {
        return Err(ToolError::ExecutionFailed("当前学习会话不存在。".into()));
    };
    if session.active_stage != StageKind::Canvas {
        return Err(ToolError::ExecutionFailed(
            "STAGE_REQUIRES_STEP: 插入数学图像是画布动作。请先调用 open_teaching_stage(stage=\"canvas\", reason=\"插入数学图像\") 唤起画布 Step 讲解再调用 canvas_insert_math_image；不要直接写文档字段。".into(),
        ));
    }
    let active_math_id = doc.stage_file_active_ids.as_ref().and_then(|ids| ids.get("math")).cloned()
        .or_else(|| session.stage_data.as_ref().and_then(|d| d.stage_file_active_ids.as_ref()).and_then(|ids| ids.get("math")).cloned());
    let selected_id = requested_id.or(active_math_id);
    let mut chosen: Option<(String, String, Value)> = None;
    if let Some(ref file_id) = selected_id {
        let active = doc.stage_file_active_ids.as_ref().and_then(|ids| ids.get("math")) == Some(file_id);
        let archived = doc.stage_files.as_ref().and_then(|files| files.iter().find(|f| f.id == *file_id && f.kind == StageKind::Math));
        if let Some(file) = archived {
            if let Some(snapshot) = file.math_board.clone() {
                chosen = Some((file.id.clone(), file.file_name.clone(), snapshot));
            }
        } else if active {
            let snapshot = session.stage_data.as_ref().and_then(|d| d.math_board.clone())
                .or_else(|| doc.math_board.clone());
            let file_name = doc.stage_file_active_names.as_ref().and_then(|n| n.get("math")).cloned()
                .or_else(|| session.stage_data.as_ref().and_then(|d| d.stage_file_active_names.as_ref()).and_then(|n| n.get("math")).cloned())
                .unwrap_or_else(|| "数学画板.mathboard".into());
            if let Some(snapshot) = snapshot {
                chosen = Some((file_id.clone(), file_name, snapshot));
            }
        }
    }
    let Some((_math_file_id, file_name, source)) = chosen else {
        return Err(ToolError::InvalidArgs(
            if selected_id.is_some() {
                "找不到属于当前会话的该数学画板文件；请先从会话文件目录选择有效的 math fileId，或让用户新建数学画板并画好内容后再插入。"
            } else {
                "当前会话还没有数学画板文件；请先为同一会话创建并绘制数学画板后再插入。"
            }
            .into(),
        ));
    };
    let Some(source_map) = source.as_object() else {
        return Err(ToolError::ExecutionFailed("数学画板快照格式无效，无法插入。".into()));
    };
    let is_3d = source_map.get("mode").and_then(Value::as_str) == Some("3d");
    let plane = if source_map.get("mode").and_then(Value::as_str) == Some("complex") {
        source_map.get("complexPlane").and_then(Value::as_object)
    } else { Some(source_map) };
    // Unresolved algebra entries are saved for editing, not drawable scene objects.
    let count_objects = |objects: &Vec<Value>| objects.iter()
        .filter(|obj| obj.get("kind").and_then(Value::as_str) != Some("unresolved")
            && obj.get("helper").and_then(Value::as_bool) != Some(true))
        .count();
    let planar_objects = plane.and_then(|map| map.get("objects")).and_then(Value::as_array)
        .map(count_objects).unwrap_or(0);
    let scene_objects = source_map
        .get("scene3d")
        .and_then(|scene| scene.get("objects"))
        .and_then(Value::as_array)
        .map(count_objects)
        .unwrap_or(0);
    if (is_3d && scene_objects == 0) || (!is_3d && planar_objects == 0) {
        return Err(ToolError::InvalidArgs(
            if is_3d {
                "该3D数学画板还没有绘制对象，没有可插入的图像。请用 mathboard3d_upsert 在后台完成作图后再插入。"
            } else {
                "该数学画板还没有绘制对象，没有可插入的图像。请先在数学画板中完成作图。"
            }
            .into(),
        ));
    }
    let board_title = source_map.get("title").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty())
        .map(str::to_string).unwrap_or_else(|| file_name.trim_end_matches(".mathboard").to_string());
    // Reference, don't copy: only the filename is stored on the canvas card.
    // The frontend resolves the latest file content when rendering (including
    // resized/read-only boards), so the card never freezes stale source JSON.
    let card_id = format!("card-math-{}", Uuid::new_v4().simple());
    let inserted_so_far = ctx.cards_inserted_this_step.load(Ordering::SeqCst);
    if inserted_so_far >= MAX_NEW_CANVAS_CARDS_PER_STEP {
        return Err(ToolError::ExecutionFailed(format!(
            "【单步卡片上限】本 Step 已新建 {MAX_NEW_CANVAS_CARDS_PER_STEP} 张画布卡片；请先讲解并使用 commit_step 合并 Step，剩余数学图留到下一个 Step 再插入。本次未写入任何卡片。"
        )));
    }
    let y = doc.cards.iter().map(|c| c.y + c.height).fold(0.0_f64, f64::max);
    let y = if doc.cards.is_empty() { 80.0 } else { y + 40.0 };
    doc.cards.push(CanvasCard {
        id: card_id.clone(), kind: CardKind::Note, title: format!("数学画板 · {board_title}"),
        x: 80.0, y, width: 520.0, height: 420.0,
        markdown: markdown_mathboard_reference(&board_title, &file_name), digestion: DigestionState::Internalized,
        source_anchor: None, step_badge: None, revealed: true, manual_height: true, locked_preview: false, ref_doc_id: Some(file_name.clone()),
    });
    ctx.cards_inserted_this_step.fetch_add(1, Ordering::SeqCst);
    ctx.new_canvas_cards_this_step
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .push(card_id.clone());
    doc.revision += 1;
    doc.sync_active_session_stage();
    let snapshot_doc = doc.clone();
    Ok(DispatchOutput::step(
        format!("已通过舞台动作在画布卡片 `{card_id}` 中按文件名引用{}数学画板《{board_title}》（`{file_name}`），只存引用，不复制源码；后台文件未被切换为活动舞台。", if is_3d { " 3D " } else { " 2D " }),
        Some(StudyUiEffect::CanvasMutated { document: snapshot_doc, focus_target_id: Some(card_id) }),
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
    // Structured, validated node decoration only. `None` (argument omitted)
    // preserves an existing image on updates; `Some(None)` clears it.
    let incoming_image: Option<Option<String>> = match args.get("imageUrl") {
        None => None,
        Some(Value::Null) => Some(None),
        Some(Value::String(raw)) => {
            let value = raw.trim();
            let valid = (value.starts_with("data:image/png;base64,")
                || value.starts_with("data:image/jpeg;base64,")
                || value.starts_with("data:image/webp;base64,")
                || value.starts_with("data:image/gif;base64,"))
                && value.len() <= 1_800_000
                || ((value.starts_with("https://") || value.starts_with("http://")) && value.len() <= 2048);
            if !valid {
                return Err(ToolError::InvalidArgs(
                    "`imageUrl` 必须是受支持的图片 data URL（png/jpeg/webp/gif，≤1.8MB 字符串）或 http(s) 图片链接；留空可传 null 移除。".into(),
                ));
            }
            Some(Some(value.to_string()))
        }
        Some(_) => {
            return Err(ToolError::InvalidArgs("`imageUrl` 必须是图片地址字符串或 null".into()))
        }
    };

    let mut doc = ctx.document.write().await;
    let exists = mindmap_contains_id(&doc.mindmap.root, &id);
    if exists && !mindmap_parent_has_child(&doc.mindmap.root, &parent_id, &id) {
        // `exists` used to mean "update" even when the id belonged to the root
        // or another subtree. The recursive upsert then pushed a second node
        // with the same id under the requested parent. Reject this mutation
        // with an actionable error instead of corrupting the tree.
        let message = if id == doc.mindmap.root.id {
            format!(
                "MINDMAP_ID_CONFLICT: id `{id}` 已被思维导图根节点占用，不能作为 `{parent_id}` 的新子节点（全树 id 必须唯一）。本次未修改导图。请为这个新节点换一个全树唯一的新 id（例如 `mm-ch1` 或 `mm-ch1-s1`），保留 parentId=`{parent_id}`，再重新调用 mindmap_upsert_node；不要复用 mm-root。"
            )
        } else {
            format!(
                "MINDMAP_ID_CONFLICT: id `{id}` 已存在于导图的其他位置，不能作为 `{parent_id}` 的新子节点（全树 id 必须唯一）。本次未修改导图。若要更新已有节点，请传它当前的 parentId；若要新建节点，请换一个全树唯一的新 id；可先调用 stage_read_mindmap 查看现有 id。"
            )
        };
        return Err(ToolError::ExecutionFailed(message));
    }
    if !exists && !mindmap_contains_id(&doc.mindmap.root, &parent_id) {
        return Err(ToolError::ExecutionFailed(format!(
            "MINDMAP_PARENT_NOT_FOUND: 父节点 `{parent_id}` 不存在；本次未修改导图。请先调用 stage_read_mindmap 确认根节点 id（通常为 mm-root）和父节点 id 后重试。"
        )));
    }
    if !exists {
        let inserted_so_far = ctx.nodes_inserted_this_step.load(Ordering::SeqCst);
        if inserted_so_far >= 1 {
            let pending = ctx
                .new_mindmap_node_this_step
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .clone();
            let hint = match pending.as_deref() {
                Some(node_id) => format!(
                    "本步已新增导图节点 `{node_id}`；一个 Step 只讲一个节点。请先调用 `stage_point_and_say(targetCardId=\"{node_id}\", bubble=...)` 讲透它，再调用 `commit_step`；第二个节点未写入，其余节点留到下一步再建。"
                ),
                None => "本步已新增 1 个导图节点；一个 Step 只讲一个节点。请先调用 `stage_point_and_say` 锚定它并讲透，再调用 `commit_step`；第二个节点未写入，其余节点留到下一步再建。".to_string(),
            };
            return Err(ToolError::ExecutionFailed(format!("【单步节奏护栏】{hint}")));
        }
    }
    let inserted = upsert_mindmap_recursive(
        &mut doc.mindmap.root,
        &parent_id,
        MindmapNode {
            id: id.clone(),
            text: text.clone(),
            note: note.clone(),
            mastery: Some(DigestionState::AiDraft),
            collapsed: false,
            image_url: incoming_image.clone().flatten(),
            children: vec![],
        },
        incoming_image.as_ref(),
    );
    if !inserted {
        return Err(ToolError::ExecutionFailed(format!(
            "MINDMAP_PARENT_NOT_FOUND: 父节点 `{parent_id}` 在写入时不存在；本次未修改导图。请先读取导图确认 id 后重试。"
        )));
    }
    if !exists {
        ctx.nodes_inserted_this_step.fetch_add(1, Ordering::SeqCst);
        *ctx.new_mindmap_node_this_step
            .lock()
            .unwrap_or_else(|e| e.into_inner()) = Some(id.clone());
    } else {
        // Editing an existing node is a content edit, so every Step snapshot
        // that contains this node reflects the new text/note too. Without
        // this, jumpToStep re-applies an old snapshot and overwrites the edit.
        sync_step_node_text(&mut doc, &id, &text, note.as_deref(), incoming_image.as_ref());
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

/// Moves an existing mindmap node (with its whole subtree) under another
/// parent. The id remains the same and the move never creates a duplicate.
pub(super) async fn move_mindmap_node(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let node_id = req_str(args, "nodeId")?;
    let new_parent_id = req_str(args, "newParentId")?;
    let index = args
        .get("index")
        .and_then(|value| value.as_u64())
        .map(|value| value as usize);

    let mut doc = ctx.document.write().await;
    if node_id == doc.mindmap.root.id {
        return Err(ToolError::ExecutionFailed(
            "MINDMAP_ROOT_IMMUTABLE: 根节点不能移动。若要调整结构，请移动它的子节点。".into(),
        ));
    }
    let (would_cycle, old_parent_id) = {
        let Some(node) = mindmap_find_node(&doc.mindmap.root, &node_id) else {
            return Err(ToolError::ExecutionFailed(format!(
                "MINDMAP_NODE_NOT_FOUND: 节点 `{node_id}` 不存在；本次未修改导图。请先调用 stage_read_mindmap 查看现有节点 id。"
            )));
        };
        (
            new_parent_id == node_id || mindmap_contains_id(node, &new_parent_id),
            mindmap_parent_id_of(&doc.mindmap.root, &node_id),
        )
    };
    if would_cycle {
        return Err(ToolError::ExecutionFailed(
            "MINDMAP_MOVE_CYCLE: 不能把节点移动到它自身或它的后代下面（会形成环）。本次未修改导图；请选择另一个父节点。".into(),
        ));
    }
    if !mindmap_contains_id(&doc.mindmap.root, &new_parent_id) {
        return Err(ToolError::ExecutionFailed(format!(
            "MINDMAP_PARENT_NOT_FOUND: 新父节点 `{new_parent_id}` 不存在；本次未修改导图。请先调用 stage_read_mindmap 确认目标父节点的 id。"
        )));
    }
    if old_parent_id.as_deref() == Some(new_parent_id.as_str()) && index.is_none() {
        return Err(ToolError::ExecutionFailed(
            "MINDMAP_MOVE_NOOP: 节点已经在目标父节点下。若要调整同级顺序，请在同一调用里传 index（0 起的同级位置）；本次未修改导图。".into(),
        ));
    }

    let Some(moved) = detach_mindmap_subtree(&mut doc.mindmap.root, &node_id) else {
        return Err(ToolError::ExecutionFailed(format!(
            "MINDMAP_NODE_NOT_FOUND: 节点 `{node_id}` 在写入时不存在；本次未修改导图。"
        )));
    };
    let Some(new_parent) = mindmap_find_node_mut(&mut doc.mindmap.root, &new_parent_id) else {
        return Err(ToolError::ExecutionFailed(format!(
            "MINDMAP_PARENT_NOT_FOUND: 新父节点 `{new_parent_id}` 在写入时不存在；本次未修改导图。"
        )));
    };
    let insert_at = index
        .unwrap_or(new_parent.children.len())
        .min(new_parent.children.len());
    new_parent.collapsed = false;
    new_parent.children.insert(insert_at, moved.clone());
    let descendants = mindmap_descendant_count(&moved);
    sync_step_node_move(&mut doc, &node_id, &new_parent_id, index);
    doc.revision += 1;
    let snapshot_doc = doc.clone();
    Ok(DispatchOutput::step(
        format!(
            "已将导图节点 `{node_id}` 连同 {} 个后代移动到 `{new_parent_id}` 的第 {} 个子节点位置；同级顺序已更新。",
            descendants,
            insert_at + 1
        ),
        Some(StudyUiEffect::CanvasMutated {
            document: snapshot_doc,
            focus_target_id: None,
        }),
    ))
}

/// Deletes one existing mindmap node and its subtree. Unlike upsert, this is
/// an explicit destructive edit tool and never copies outgoing children up.
pub(super) async fn delete_mindmap_node(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let node_id = req_str(args, "nodeId")?;
    let mut doc = ctx.document.write().await;
    if node_id == doc.mindmap.root.id {
        return Err(ToolError::ExecutionFailed(
            "MINDMAP_ROOT_IMMUTABLE: 根节点不能删除；如要清空内容请逐个子树编辑。".into(),
        ));
    }
    let Some(removed) = mindmap_find_node(&doc.mindmap.root, &node_id) else {
        return Err(ToolError::ExecutionFailed(format!(
            "MINDMAP_NODE_NOT_FOUND: 节点 `{node_id}` 不存在；本次未修改导图。请先调用 stage_read_mindmap 查看现有节点 id。"
        )));
    };
    let mut removed_ids = Vec::new();
    removed.visit_ids(&mut |id| removed_ids.push(id.to_string()));
    if detach_mindmap_subtree(&mut doc.mindmap.root, &node_id).is_none() {
        return Err(ToolError::ExecutionFailed(format!(
            "MINDMAP_NODE_NOT_FOUND: 节点 `{node_id}` 在写入时不存在；本次未修改导图。"
        )));
    }
    let removed_count = removed_ids.len();
    let pending = ctx
        .new_mindmap_node_this_step
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone();
    if pending
        .as_deref()
        .is_some_and(|pending_id| removed_ids.iter().any(|id| id == pending_id))
    {
        *ctx.new_mindmap_node_this_step
            .lock()
            .unwrap_or_else(|e| e.into_inner()) = None;
        ctx.nodes_inserted_this_step.store(0, Ordering::SeqCst);
    }
    {
        let mut focus = ctx.current_focus.write().await;
        if focus
            .target_card_id
            .as_deref()
            .is_some_and(|target| removed_ids.iter().any(|id| id == target))
        {
            focus.target_card_id = None;
        }
    }
    sync_step_node_delete(&mut doc, &node_id);
    doc.revision += 1;
    let snapshot_doc = doc.clone();
    Ok(DispatchOutput::step(
        format!(
            "已删除导图节点 `{node_id}` 及其 {removed_count} 个节点（含自身）的子树。剩余节点已保留原 id；历史 Step 快照不会自动删除。"
        ),
        Some(StudyUiEffect::CanvasMutated {
            document: snapshot_doc,
            focus_target_id: None,
        }),
    ))
}

/// Creates or updates one Markdown note file owned by the active study session.
///
/// Target resolution: explicit `noteId` -> `doc.activeNoteId` -> first note.
/// When no target exists, a `fileName` creates a fresh `note-<uuid>` note;
/// otherwise the tool returns a plain-language hint instead of an error.
pub(super) async fn markdown_note_upsert(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let markdown = req_str(args, "markdown")?;
    if contains_mathboard_fence(&markdown) {
        return Err(ToolError::InvalidArgs(
            "MATHBOARD_FENCE_WRITE_BLOCKED: AI 不能在 Markdown 笔记中手写 mathboard/tilde mathboard 围栏；请用 canvas_insert_math_image(fileId=...) 插入本会话已有或后台创建的只读数学画板。".into(),
        ));
    }
    let requested_note_id = args
        .get("noteId")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from);
    let requested_file_name = args
        .get("fileName")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ensure_md_file_name);
    let mode = args
        .get("mode")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("replace");
    if mode != "replace" && mode != "append" {
        return Err(ToolError::InvalidArgs(format!(
            "不支持的 mode `{mode}`，仅支持 `replace` 或 `append`"
        )));
    }

    let mut doc = ctx.document.write().await;

    let target_idx = if let Some(id) = requested_note_id.as_deref() {
        doc.notes.iter().position(|n| n.id == id)
    } else {
        doc.active_note_id
            .as_deref()
            .and_then(|id| doc.notes.iter().position(|n| n.id == id))
            .or_else(|| if doc.notes.is_empty() { None } else { Some(0) })
    };

    if let Some(idx) = target_idx {
        let now = Utc::now();
        let note = &mut doc.notes[idx];
        if mode == "append" {
            note.markdown.push_str("\n\n");
            note.markdown.push_str(&markdown);
        } else {
            note.markdown = markdown;
        }
        if let Some(file_name) = requested_file_name {
            note.file_name = file_name;
        }
        note.updated_at = now;
        let note_id = note.id.clone();
        let file_name = note.file_name.clone();
        let char_count = note.markdown.chars().count();
        doc.active_note_id = Some(note_id.clone());
        doc.revision += 1;
        sync_active_session_notes(&mut doc);
        let snapshot = doc.clone();
        let action = if mode == "append" {
            "已追加更新"
        } else {
            "已更新"
        };
        Ok(DispatchOutput::step(
            format!(
                "{action} Markdown 笔记《{file_name}》（ID: {note_id}，共 {char_count} 字），笔记舞台已同步最新内容。"
            ),
            Some(StudyUiEffect::CanvasMutated {
                document: snapshot,
                focus_target_id: None,
            }),
        ))
    } else if let Some(file_name) = requested_file_name {
        let note = MarkdownNote {
            id: format!("note-{}", Uuid::new_v4()),
            file_name,
            markdown,
            updated_at: Utc::now(),
        };
        let note_id = note.id.clone();
        let file_name = note.file_name.clone();
        let char_count = note.markdown.chars().count();
        doc.notes.push(note);
        doc.active_note_id = Some(note_id.clone());
        doc.revision += 1;
        sync_active_session_notes(&mut doc);
        let snapshot = doc.clone();
        Ok(DispatchOutput::step(
            format!(
                "已新建 Markdown 笔记《{file_name}》（ID: {note_id}，共 {char_count} 字）并写入当前会话的笔记舞台。"
            ),
            Some(StudyUiEffect::CanvasMutated {
                document: snapshot,
                focus_target_id: None,
            }),
        ))
    } else {
        let content = if let Some(missing) = requested_note_id.as_deref() {
            let available = if doc.notes.is_empty() {
                "当前会话没有任何笔记".to_string()
            } else {
                doc.notes
                    .iter()
                    .map(|n| format!("《{}》（{}）", n.file_name, n.id))
                    .collect::<Vec<_>>()
                    .join("、")
            };
            format!(
                "未找到 ID 为 `{missing}` 的 Markdown 笔记。{available}。请改用已有笔记的 noteId，或传入 `fileName` 新建一篇笔记；也可以请用户先在笔记舞台新建 Markdown 笔记。"
            )
        } else {
            "当前会话还没有 Markdown 笔记。请用户先在笔记舞台新建一篇 Markdown 笔记，或传入 `fileName`（例如 \"学习笔记.md\"）直接创建。".to_string()
        };
        Err(ToolError::InvalidArgs(content))
    }
}

fn ensure_md_file_name(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.to_ascii_lowercase().ends_with(".md") {
        trimmed.to_string()
    } else {
        format!("{trimmed}.md")
    }
}

fn sync_active_session_notes(doc: &mut CanvasDocument) {
    let Some(session_id) = doc.active_session_id.clone() else {
        return;
    };
    let notes = doc.notes.clone();
    let active_note_id = doc.active_note_id.clone();
    if let Some(stage) = doc
        .sessions
        .iter_mut()
        .find(|s| s.id == session_id)
        .and_then(|s| s.stage_data.as_mut())
    {
        stage.notes = notes;
        stage.active_note_id = active_note_id;
    }
}

fn mindmap_contains_id(node: &MindmapNode, target: &str) -> bool {
    if node.id == target {
        return true;
    }
    node.children.iter().any(|c| mindmap_contains_id(c, target))
}

fn mindmap_find_node<'a>(node: &'a MindmapNode, target: &str) -> Option<&'a MindmapNode> {
    if node.id == target {
        return Some(node);
    }
    node.children
        .iter()
        .find_map(|child| mindmap_find_node(child, target))
}

fn mindmap_find_node_mut<'a>(
    node: &'a mut MindmapNode,
    target: &str,
) -> Option<&'a mut MindmapNode> {
    if node.id == target {
        return Some(node);
    }
    for child in &mut node.children {
        if let Some(found) = mindmap_find_node_mut(child, target) {
            return Some(found);
        }
    }
    None
}

fn mindmap_parent_id_of(node: &MindmapNode, target: &str) -> Option<String> {
    if node.children.iter().any(|child| child.id == target) {
        return Some(node.id.clone());
    }
    node.children
        .iter()
        .find_map(|child| mindmap_parent_id_of(child, target))
}

fn detach_mindmap_subtree(node: &mut MindmapNode, target: &str) -> Option<MindmapNode> {
    if let Some(index) = node.children.iter().position(|child| child.id == target) {
        return Some(node.children.remove(index));
    }
    for child in &mut node.children {
        if let Some(removed) = detach_mindmap_subtree(child, target) {
            return Some(removed);
        }
    }
    None
}

fn mindmap_descendant_count(node: &MindmapNode) -> usize {
    node.children
        .iter()
        .map(|child| 1 + mindmap_descendant_count(child))
        .sum()
}

fn sync_step_node_text(
    doc: &mut CanvasDocument,
    node_id: &str,
    text: &str,
    note: Option<&str>,
    image_url: Option<&Option<String>>,
) {
    for step in &mut doc.steps {
        if let Some(snapshot) = step.mindmap.as_mut() {
            if let Some(node) = mindmap_find_node_mut(&mut snapshot.root, node_id) {
                node.text = text.to_string();
                node.note = note.map(str::to_string);
                if let Some(image) = image_url {
                    node.image_url = image.clone();
                }
            }
        }
    }
}

fn sync_step_node_delete(doc: &mut CanvasDocument, node_id: &str) {
    for step in &mut doc.steps {
        let mut removed = false;
        if let Some(snapshot) = step.mindmap.as_mut() {
            if snapshot.root.id != node_id {
                removed = detach_mindmap_subtree(&mut snapshot.root, node_id).is_some();
            }
        }
        if removed {
            if let Some(target) = step.focus.target_card_id.as_deref() {
                let target_gone = step
                    .mindmap
                    .as_ref()
                    .is_some_and(|snapshot| !mindmap_contains_id(&snapshot.root, target));
                if target_gone {
                    step.focus.target_card_id = None;
                }
            }
        }
    }
}

fn sync_step_node_move(
    doc: &mut CanvasDocument,
    node_id: &str,
    new_parent_id: &str,
    index: Option<usize>,
) {
    for step in &mut doc.steps {
        let Some(snapshot) = step.mindmap.as_mut() else {
            continue;
        };
        if snapshot.root.id == node_id {
            continue;
        }
        let valid = {
            let Some(node) = mindmap_find_node(&snapshot.root, node_id) else {
                continue;
            };
            new_parent_id != node_id
                && !mindmap_contains_id(node, new_parent_id)
                && mindmap_contains_id(&snapshot.root, new_parent_id)
        };
        if !valid {
            continue;
        }
        let Some(moved) = detach_mindmap_subtree(&mut snapshot.root, node_id) else {
            continue;
        };
        if let Some(parent) = mindmap_find_node_mut(&mut snapshot.root, new_parent_id) {
            let insert_at = index
                .unwrap_or(parent.children.len())
                .min(parent.children.len());
            parent.collapsed = false;
            parent.children.insert(insert_at, moved);
        }
    }
}

fn mindmap_parent_has_child(node: &MindmapNode, parent_id: &str, child_id: &str) -> bool {
    if node.id == parent_id {
        return node.children.iter().any(|c| c.id == child_id);
    }
    node.children
        .iter()
        .any(|c| mindmap_parent_has_child(c, parent_id, child_id))
}

fn upsert_mindmap_recursive(
    node: &mut MindmapNode,
    parent_id: &str,
    new_child: MindmapNode,
    incoming_image: Option<&Option<String>>,
) -> bool {
    if node.id == parent_id {
        if let Some(existing) = node.children.iter_mut().find(|c| c.id == new_child.id) {
            existing.text = new_child.text;
            existing.note = new_child.note;
            if let Some(image) = incoming_image {
                existing.image_url = image.clone();
            }
        } else {
            node.children.push(new_child);
        }
        return true;
    }
    for child in &mut node.children {
        if upsert_mindmap_recursive(child, parent_id, new_child.clone(), incoming_image) {
            return true;
        }
    }
    false
}
