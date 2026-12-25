//! Stage presentation, step commit and learner handover tools.

use super::slide_steps;
use super::dispatch_ask_user::parse_ask_user_questions;
use super::{DispatchOutput, StudyToolContext, StudyUiEffect, ToolError};
use crate::args::req_str;
use chrono::Utc;
use kernel_vault::*;
use serde_json::Value;
use std::sync::atomic::Ordering;

pub(super) async fn open_teaching_stage(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    if ctx.prefetch {
        return Err(ToolError::ExecutionFailed(
            "PREFETCH_BLOCKED: 预取回合不切换教学舞台/文件，请在正式回合调用。".into(),
        ));
    }
    let stage_str = req_str(args, "stage")?;
    let reason = req_str(args, "reason")?;
    let title = args
        .get("title")
        .and_then(|v| v.as_str())
        .unwrap_or("互动讲解舞台")
        .to_string();
    let stage = match stage_str.as_str() {
        "mindmap" => StageKind::Mindmap,
        "slide" => StageKind::Slide,
        "math" => StageKind::Math,
        "exam" => StageKind::Exam,
        "flashcard" => StageKind::Flashcard,
        "canvas" => StageKind::Canvas,
        _ => return Err(ToolError::InvalidArgs(
            "未知讲解舞台。交互网页和可操作演示请直接使用 lab_upsert。".into(),
        )),
    };
    let next_hint = match stage {
        StageKind::Canvas => "现在请围绕一个知识组新建 1~6 张短而清晰的核心知识卡（内容长就拆成多卡）。必须把每张新卡接入知识网络：空白画布先建根卡；之后每张新卡都在 canvas_upsert_card 中传 connectFrom=已存在源卡id（可配 linkLabel 写关系），系统同次调用自动连边；分支或多条关系再用 canvas_connect 补边，绝不留孤立卡。然后对每张卡逐个调用 stage_point_and_say(targetCardId=该卡 id, bubble=该卡 120~260 字正式教学讲稿（数学公式用标准 $...$ / $$...$$，不是 TTS 读稿）)，最后只调用一次 commit_step；若仍有新卡未连接，提交会被【知识卡连线护栏】拦截，须补边后重试。",
        StageKind::Mindmap => "现在请严格只新增或展开 1 个导图节点；调用 stage_point_and_say 并使用 targetCardId=\"刚新增或正在讲的那个节点 id\"，输出 120~260 字充实纯讲解口播，然后调用 commit_step。一个 Step 只讲一个节点，commit_step.summary 也只能概括这个节点；第二个新节点会被护栏拒绝，留到下一步再讲。",
        StageKind::Slide => "先用 slide_create_deck 一次提交全部页面与每页对应的 Step 讲稿 stepNarration，系统同步建立全部 Step，每页一个，校验完成后从第一页播放。旧课件补齐后调用 slide_prepare_steps。无需逐页调用 stage_point_and_say、commit_step 或 handover_control。文字按句进入用 animations，调整用 slide_set_frame_animations。编辑已有课件先 stage_read_slides，改对象用 slide_upsert_block，删除用 slide_remove_block，标题、主题、转场、层级与换页用 slide_update_frame。表格用 headers/rows，资料图用 materialId，形状用 text + style.shape，局部字体和字号用 [font=kai][size=32]文字[/size][/font]。",
        StageKind::Math => "复平面先 mathboard_set_dimension(mode=\"complex\")，再 mathboard_complex_read / mathboard_complex_upsert / mathboard_complex_remove。请使用数学画板工具：当前默认2D，先调用 mathboard_read 查看平面对象与id，再用 mathboard_upsert / mathboard_remove 小步修改。要根据内容改讲空间图，可直接调用 mathboard_set_dimension(mode=\"3d\") 自主切到3D，再先 mathboard3d_read、用 mathboard3d_upsert / mathboard3d_remove 修改；讲完可随时 mathboard_set_dimension(mode=\"2d\") 切回，两个维度分别保存。无论2D或3D都只每步改1~2个对象（整体重画才 replace:true），再用 stage_point_and_say（targetCardId可指向刚改对象id）讲清几何关系，最后 commit_step 暂停。不要调用画布/脚本类工具。",
        StageKind::Exam => "请调用 exam_create_paper 将试卷收入本笔记本「试题集」，然后回到对话或让学生到左侧「试题集」作答；试卷不占用讲解舞台。",
        StageKind::Flashcard => "请调用 flashcard_create_deck 一次性生成完整知识小卡组（含音标、SVG配图、干扰项与复习计划）。",
        _ => "现在请围绕一个知识组新建 1~6 张短卡，每张新卡传 connectFrom 接入已有知识卡（空白画布首卡除外；遗漏的边可用 canvas_connect 补齐），对正在讲的卡逐次调用 stage_point_and_say(targetCardId=该卡 id, bubble=正式教学讲稿（数学公式用标准 $...$ / $$...$$，不是 TTS 读稿）)，最后只调用一次 commit_step。",
    };
    Ok(DispatchOutput::step(
        format!("已为用户拉起单一讲解板块：{stage_str}（{title}）。{next_hint}"),
        Some(StudyUiEffect::OpenStage {
            stage,
            title,
            reason,
        }),
    ))
}

/// Keep one narration beat per newly-created canvas card even when a model
/// repeats the first card id (or omits it) for several calls. Existing cards
/// outside this Step remain valid explicit targets.
fn resolve_beat_target(
    requested: Option<&str>,
    new_cards: &[String],
    already_targeted_new: &[String],
    requested_exists: bool,
) -> Option<String> {
    if new_cards.is_empty() {
        return requested.map(str::to_owned);
    }
    let requested_is_new = requested.is_some_and(|id| new_cards.iter().any(|new_id| new_id == id));
    let requested_already_used = requested
        .is_some_and(|id| already_targeted_new.iter().any(|used| used == id));
    let needs_card = requested.is_none()
        || (!requested_exists && !requested_is_new)
        || (requested_is_new && requested_already_used);
    if !needs_card {
        return requested.map(str::to_owned);
    }
    new_cards
        .iter()
        .find(|id| !already_targeted_new.iter().any(|used| used == *id))
        .cloned()
        .or_else(|| requested.map(str::to_owned))
}

pub(super) async fn stage_point_and_say(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let pose = parse_pose(args.get("pose").and_then(|v| v.as_str()).unwrap_or("explaining"));
    let bubble = req_str(args, "bubble")?;
    let bubble = validate_narration_bubble(&bubble)?;
    let requested_target = args
        .get("targetCardId")
        .and_then(|v| v.as_str())
        .map(String::from);
    let new_cards = ctx
        .new_canvas_cards_this_step
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone();
    let requested_exists = match requested_target.as_deref() {
        Some(id) if !new_cards.iter().any(|new_id| new_id == id) => ctx
            .document
            .read()
            .await
            .cards
            .iter()
            .any(|card| card.id == id),
        _ => false,
    };
    let target_card_id;
    {
        let mut focus = ctx.current_focus.write().await;
        let doc = ctx.document.read().await;
        let requested_target = slide_steps::point_target(&doc, requested_target, &focus)?;
        drop(doc);
        let targeted_new: Vec<String> = focus
            .narration_beats
            .iter()
            .filter_map(|beat| beat.target_card_id.clone())
            .collect();
        target_card_id = resolve_beat_target(
            requested_target.as_deref(),
            &new_cards,
            &targeted_new,
            requested_exists,
        );
        focus.target_card_id = target_card_id.clone();
        focus.pose = pose;
        focus.bubble = Some(bubble.clone());
        let is_duplicate = focus
            .narration_beats
            .last()
            .is_some_and(|beat| {
                beat.target_card_id == target_card_id
                    && beat.pose == pose
                    && beat.bubble == bubble
            });
        // A Canvas Step may introduce several cards. The schema tells the model
        // to point-and-say each one in narration order before one commit_step;
        // keep every authoritative beat instead of only the final overwrite.
        if !is_duplicate {
            focus.narration_beats.push(kernel_vault::NarrationBeat {
                target_card_id: target_card_id.clone(),
                pose,
                bubble: bubble.clone(),
                tts_script: None,
                tts_script_signature: None,
            });
        }
    }
    Ok(DispatchOutput::step(
        "已更新角色焦点与气泡",
        Some(StudyUiEffect::PointAndSay {
            target_card_id,
            pose,
            bubble,
        }),
    ))
}

pub(super) async fn stage_trace_path(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let edge_id = req_str(args, "edgeId")?;
    {
        let mut doc = ctx.document.write().await;
        for e in &mut doc.edges {
            e.highlighted = e.id == edge_id;
            e.animated = e.id == edge_id;
        }
        doc.revision += 1;
    }
    ctx.current_focus.write().await.highlighted_edge_id = Some(edge_id.clone());
    Ok(DispatchOutput::step(
        format!("已高亮路径 `{edge_id}`"),
        Some(StudyUiEffect::TracePath { edge_id }),
    ))
}

pub(super) async fn stage_focus_camera(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let target_card_id = req_str(args, "targetCardId")?;
    ctx.current_focus.write().await.target_card_id = Some(target_card_id.clone());
    Ok(DispatchOutput::step(
        format!("镜头已聚焦 `{target_card_id}`"),
        Some(StudyUiEffect::FocusCamera { target_card_id }),
    ))
}

// Also check the document for stale calls after a mode switch.
async fn ensure_incremental_stage(ctx: &StudyToolContext) -> Result<(), ToolError> {
    let doc = ctx.document.read().await;
    if let Some(session) = doc.sessions.iter().find(|s| Some(&s.id) == doc.active_session_id.as_ref()) {
        if matches!(session.active_stage, StageKind::Slide | StageKind::Flashcard | StageKind::Exam | StageKind::Note) {
            return Err(ToolError::InvalidArgs("当前舞台不支持逐步提交。幻灯片应一次提交整套页面和 Step 讲稿。".into()));
        }
    }
    Ok(())
}

pub(super) async fn commit_step(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let summary = req_str(args, "summary")?;
    let requested_final = args
        .get("isFinal")
        .or_else(|| args.get("completed"))
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    // A delegated teaching task is a lesson, not a single giant card pack.
    // The first committed Step can never finish the lesson: even when the
    // model delivered a full first batch and set isFinal/completed, seal it as
    // a continuing Step so the learner gets a real manual Next and the model
    // must produce a second Step. Later Steps may finish normally.
    let existing_steps = ctx.document.read().await.steps.len();
    let (is_final, corrected_early_final) =
        teaching_branch_commit_finality(ctx.is_teaching_branch, existing_steps, requested_final);
    let mut next_suggestions: Vec<String> = args
        .get("nextSuggestions")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|x| x.as_str().map(|s| s.trim().to_string()))
                .filter(|s| !s.is_empty())
                .take(3)
                .collect()
        })
        .unwrap_or_default();
    if corrected_early_final {
        next_suggestions.clear();
    }

    let mut focus = ctx.current_focus.write().await;
    let requested_target = args.get("targetCardId").and_then(Value::as_str);
    ensure_incremental_stage(ctx).await?;
    let incoming_bubble = args
        .get("bubble")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty());

    // Tool-authoritative narration: the companion bubble comes ONLY from
    // `stage_point_and_say.bubble` or `commit_step.bubble` — never from the model's
    // streamed prose (which contains lead-ins like "我先查看资料…"). Require a real
    // teaching bubble before committing a step so a missing tool call cannot leave
    // the learner with an empty or preamble-filled bubble.
    let has_existing_narration = focus
        .bubble
        .as_deref()
        .map(is_valid_narration_bubble)
        .unwrap_or(false);
    let has_incoming_narration = incoming_bubble
        .map(is_valid_narration_bubble)
        .unwrap_or(false);
    if !has_existing_narration && !has_incoming_narration {
        drop(focus);
        return Ok(DispatchOutput::step(
            "【讲解气泡护栏】本步还没有可用的讲解气泡。请先调用 `stage_point_and_say(pose=\"explaining\", bubble=..., targetCardId=...)`，用 120~260 字正式教学讲稿（数学公式用标准 $...$ / $$...$$，不是 TTS 读稿）填写本步讲解（不要写“我先查看资料/我已读完/已调用工具”等铺垫、过程汇报或元话语），然后再调用 `commit_step` 暂停把控制权交给学习者。",
            None,
        ));
    }

    // A multi-card Canvas Step is one slide deck of short cards: every newly
    // written card must own at least one narration beat. Without this guard a
    // model could point every call (or a single big bubble) at card A; the
    // snapshot would then look valid while cards B/C never receive focus.
    {
        let pending_ids = ctx
            .new_canvas_cards_this_step
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone();
        if !pending_ids.is_empty() {
            let doc = ctx.document.read().await;
            // A single card can be narrated by the optional commit_step bubble
            // alone. In that case the fallback beat is materialized below with
            // this same target, so count it as coverage for that one card.
            let commit_only_target = if focus.narration_beats.is_empty() && has_incoming_narration {
                args.get("targetCardId")
                    .and_then(|value| value.as_str())
                    .map(str::to_owned)
                    .or_else(|| focus.target_card_id.clone())
            } else {
                None
            };
            let uncovered: Vec<String> = pending_ids
                .iter()
                .filter(|id| doc.cards.iter().any(|card| &card.id == *id))
                .filter(|id| {
                    !focus.narration_beats.iter().any(|beat| {
                        beat.target_card_id.as_deref() == Some(id.as_str())
                    }) && commit_only_target.as_deref() != Some(id.as_str())
                })
                .cloned()
                .collect();
            if !uncovered.is_empty() {
                let names = uncovered
                    .iter()
                    .map(|id| format!("`{id}`"))
                    .collect::<Vec<_>>()
                    .join("、");
                drop(doc);
                drop(focus);
                return Ok(DispatchOutput::step(
                    format!(
                        "【卡片讲稿护栏】本步新建的知识卡 {names} 还没有属于自己的讲解。一个 Step 的多张新卡必须逐张调用 `stage_point_and_say(targetCardId=\"该卡id\", pose=\"explaining\", bubble=\"该卡120~260字正式教学讲稿（数学公式用标准 $...$ / $$...$$，不是 TTS 读稿）\")`，不能把全部内容都写在同一个 targetCardId 上；每张新卡都已有讲稿后才能 `commit_step`。当前尚未提交，卡片、已有讲稿与本步计数均保留。"
                    ),
                    None,
                ));
            }
        }
    }

    // Knowledge cards form a connected graph. Auto-connecting via
    // `canvas_upsert_card.connectFrom` is the happy path; this final check also
    // catches a card created without it and never let commit seal an isolated
    // card. The first card of an empty board is a valid single-node graph.
    {
        let pending_ids = ctx
            .new_canvas_cards_this_step
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone();
        if !pending_ids.is_empty() {
            let doc = ctx.document.read().await;
            if doc.cards.len() >= 2 {
                // Reject both completely isolated new cards AND disconnected clusters
                // of new cards that are only linked to each other and never attached
                // to the pre-existing canvas graph.
                let card_ids: std::collections::HashSet<&str> =
                    doc.cards.iter().map(|c| c.id.as_str()).collect();
                let pre_existing: std::collections::HashSet<&str> = doc
                    .cards
                    .iter()
                    .map(|c| c.id.as_str())
                    .filter(|id| !pending_ids.iter().any(|p| p == id))
                    .collect();
                let mut attached: std::collections::HashSet<&str> = pre_existing.clone();
                if !pre_existing.is_empty() {
                    let mut changed = true;
                    while changed {
                        changed = false;
                        for edge in &doc.edges {
                            if !card_ids.contains(edge.source.as_str())
                                || !card_ids.contains(edge.target.as_str())
                            {
                                continue;
                            }
                            if attached.contains(edge.source.as_str())
                                && attached.insert(edge.target.as_str())
                            {
                                changed = true;
                            }
                            if attached.contains(edge.target.as_str())
                                && attached.insert(edge.source.as_str())
                            {
                                changed = true;
                            }
                        }
                    }
                }
                let isolated: Vec<String> = pending_ids
                    .iter()
                    .filter(|id| card_ids.contains(id.as_str()))
                    .filter(|id| {
                        if !pre_existing.is_empty() {
                            !attached.contains(id.as_str())
                        } else {
                            !doc.edges.iter().any(|edge| {
                                (edge.source == **id && card_ids.contains(edge.target.as_str()))
                                    || (edge.target == **id && card_ids.contains(edge.source.as_str()))
                            })
                        }
                    })
                    .cloned()
                    .collect();
                if !isolated.is_empty() {
                    let previous = doc
                        .cards
                        .iter()
                        .rev()
                        .find(|c| !pending_ids.contains(&c.id))
                        .map(|c| c.id.clone());
                    let first = &isolated[0];
                    let example = if let Some(ref source) = previous {
                        format!("`canvas_connect(source=\"{source}\", target=\"{first}\")`")
                    } else if let Some(other) = doc
                        .cards
                        .iter()
                        .find(|c| c.id != *first && !isolated.contains(&c.id))
                        .or_else(|| doc.cards.iter().find(|c| c.id != *first))
                    {
                        format!("`canvas_connect(source=\"{first}\", target=\"{}\")`", other.id)
                    } else {
                        format!("`canvas_connect(source=\"{first}\", target=\"...\")`")
                    };
                    let names = isolated
                        .iter()
                        .map(|id| format!("`{id}`"))
                        .collect::<Vec<_>>()
                        .join("、");
                    drop(doc);
                    drop(focus);
                    return Ok(DispatchOutput::step(
                        format!(
                            "【知识卡连线护栏】本步新建的知识卡 {names} 还没有连接到知识网络。每张新知识卡都必须至少有一条入边或出边（第一张卡也应在后续卡片出现时接入）。请先调用 `canvas_connect` 补连线，例如 {example}；多张卡按讲解/推演顺序逐对连接，使每张新卡都有边（也可继续用 `canvas_upsert_card(..., connectFrom=\"源卡id\", linkLabel=\"关系\")` 创建后续卡并自动连线）。连线完成后再调用 `commit_step`；当前尚未提交，卡片、讲稿与本步计数均保留。"
                        ),
                        None,
                    ));
                }
            }
        }
    }

    if ctx.nodes_inserted_this_step.load(Ordering::SeqCst) > 0 {
        let active_stage = {
            let doc = ctx.document.read().await;
            doc.active_session_id
                .as_deref()
                .and_then(|sid| doc.sessions.iter().find(|s| s.id == sid))
                .map(|s| s.active_stage)
                .unwrap_or(StageKind::None)
        };
        if active_stage == StageKind::Mindmap {
            let pending_id = ctx
                .new_mindmap_node_this_step
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .clone();
            if let Some(node_id) = pending_id {
                if focus.target_card_id.as_deref() != Some(node_id.as_str()) {
                    let current = focus
                        .target_card_id
                        .clone()
                        .unwrap_or_else(|| "（未设置）".to_string());
                    drop(focus);
                    return Ok(DispatchOutput::step(
                        format!(
                            "【Step 焦点护栏】本步新增了导图节点 `{node_id}`，但当前讲解焦点是 `{current}`。一个 Step 只能讲一个导图节点：请调用 `stage_point_and_say(targetCardId=\"{node_id}\", bubble=...)` 把讲解锚定到刚新增的 `{node_id}`，再调用 `commit_step`；不要在一个 Step 里合并两个节点。"
                        ),
                        None,
                    ));
                }
            }
        }
    }

    // One successful commit per model turn. Models occasionally emit several
    // commit_step calls back-to-back (same summary, or a near-duplicate after
    // the first one already sealed the Step). Treat all later calls as a
    // no-op guard: do not mutate focus, counters, steps or emit StepCommitted.
    if ctx
        .step_commits_this_turn
        .compare_exchange(0, 1, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        drop(focus);
        return Ok(DispatchOutput {
            content: "【重复提交已拦截】同一回合只能调用一次 `commit_step`。本回合已有成功提交的 Step，重复调用不会再次追加 Step，也不会覆盖原快照；请等待学习者查看讲稿并点击下一步。"
                .into(),
            concludes_turn: true,
            suppress_prefetch: false,
            lesson_completed: false,
            ui_effect: None,
        });
    }

    if let Some(id) = requested_target {
        focus.target_card_id = Some(id.to_owned());
    }
    if let Some(b) = incoming_bubble {
        if has_incoming_narration {
            // Preserve richer teaching narration from `stage_point_and_say` in THIS turn —
            // never let a short or meta-chatter `commit_step.bubble` overwrite an explanation.
            let keep_existing = focus
                .bubble
                .as_deref()
                .map(|existing| existing.chars().count() > b.chars().count() + 12)
                .unwrap_or(false);
            if !keep_existing {
                focus.bubble = Some(b.to_string());
            }
        }
    }
    if let Some(p) = args.get("pose").and_then(|v| v.as_str()) {
        focus.pose = parse_pose(p);
    } else if is_final {
        focus.pose = CompanionPose::Celebrating;
    }
    focus.handover = false;
    if focus.narration_beats.is_empty() {
        let target_card_id = focus.target_card_id.clone();
        let pose = focus.pose;
        if let Some(bubble) = focus
            .bubble
            .clone()
            .filter(|value| is_valid_narration_bubble(value))
        {
            focus.narration_beats.push(kernel_vault::NarrationBeat {
                target_card_id,
                pose,
                bubble,
                tts_script: None,
                tts_script_signature: None,
            });
        }
    } else if let Some(bubble) = focus.bubble.clone() {
        // commit_step.bubble may refine the most recent beat; earlier beats
        // remain intact and keep their own targets.
        if let Some(last) = focus.narration_beats.last_mut() {
            if last.bubble != bubble {
                last.bubble = bubble;
            }
        }
    }
    ctx.cards_inserted_this_step.store(0, Ordering::SeqCst);
    ctx.new_canvas_cards_this_step
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clear();
    ctx.nodes_inserted_this_step.store(0, Ordering::SeqCst);
    *ctx.new_mindmap_node_this_step
        .lock()
        .unwrap_or_else(|e| e.into_inner()) = None;

    let mut doc = ctx.document.write().await;
    // A narration-only Step must also outrank every queued pre-turn save.
    doc.revision = doc.revision.saturating_add(1);
    let step_index = (doc.steps.len() as u32) + 1;
    let snapshot = StepSnapshot {
        slide_frame_id: None,
        step_index,
        summary: summary.clone(),
        canvas_rev: doc.revision,
        cards: doc.cards.clone(),
        edges: doc.edges.clone(),
        focus: focus.clone(),
        is_final,
        next_suggestions,
        created_at: Utc::now(),
        math_board: doc.math_board.clone(),
        mindmap: Some(doc.mindmap.clone()),
    };
    doc.steps.push(snapshot.clone());
    let content = if corrected_early_final {
        format!(
            "Step {step_index} 已提交（{summary}），等待用户点击下一步。教学支线至少需要两个 Step；系统已把本回合提前填写的 isFinal/completed 纠正为 false（下一轮也不要把全部后续内容当成已完成）。"
        )
    } else if is_final {
        format!("Step {step_index} 已提交（{summary}）· 本节讲解已完成 ✓")
    } else {
        format!("Step {step_index} 已提交（{summary}），等待用户点击下一步。")
    };
    Ok(DispatchOutput {
        content,
        concludes_turn: true,
        suppress_prefetch: is_final,
        lesson_completed: is_final,
        ui_effect: Some(StudyUiEffect::StepCommitted { snapshot }),
    })
}

/// Returns `(effective_is_final, corrected_early_final)`.
/// Only a teaching-task branch's very first commit is protected; ordinary
/// classroom lessons, later branch Steps and explicit finalization are intact.
pub(super) fn teaching_branch_commit_finality(
    is_teaching_branch: bool,
    existing_steps: usize,
    requested_final: bool,
) -> (bool, bool) {
    if is_teaching_branch && existing_steps == 0 && requested_final {
        (false, true)
    } else {
        (requested_final, false)
    }
}

fn step_position_arg(args: &Value, key: &str) -> Result<u32, ToolError> {
    args.get(key)
        .and_then(|value| value.as_u64())
        .filter(|value| *value >= 1)
        .map(|value| value as u32)
        .ok_or_else(|| {
            ToolError::InvalidArgs(format!(
                "`{key}` 必须是大于等于 1 的整数 Step 位置（1 起；先查看当前 steps）. "
            ))
        })
}

/// Reorders an existing Step snapshot in the active file. All indexes are
/// renumbered densely afterwards so Step N always means the Nth snapshot.
pub(super) async fn move_step(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let step_index = step_position_arg(args, "stepIndex")?;
    let new_index = step_position_arg(args, "newIndex")?;
    let mut doc = ctx.document.write().await;
    let Some(position) = doc.steps.iter().position(|step| step.step_index == step_index) else {
        return Err(ToolError::ExecutionFailed(format!(
            "STEP_NOT_FOUND: 当前文件没有 stepIndex={step_index} 的 Step；本次未修改。请先读取当前 steps，按 1 起的 stepIndex 调用 move_step。"
        )));
    };
    let last_index = doc.steps.len() as u32;
    if new_index > last_index {
        return Err(ToolError::InvalidArgs(format!(
            "newIndex={new_index} 超出范围；当前文件共有 {last_index} 个 Step，newIndex 必须在 1..={last_index}。"
        )));
    }
    if step_index == new_index {
        return Ok(DispatchOutput::step("该 Step 已在这个位置，无需移动。", None));
    }
    if !slide_steps::swap_steps(&mut doc, position, (new_index - 1) as usize) {
        let snapshot = doc.steps.remove(position);
        doc.steps.insert((new_index - 1) as usize, snapshot);
    }
    for (index, step) in doc.steps.iter_mut().enumerate() {
        step.step_index = (index + 1) as u32;
    }
    doc.revision += 1;
    let snapshot_doc = doc.clone();
    let total = snapshot_doc.steps.len();
    Ok(DispatchOutput::step(
        format!(
            "已将 Step {step_index} 移到第 {new_index} 位；当前文件 {total} 个 Step 已重排为连续的 stepIndex 1..{total}（口播、焦点、Step 快照随原 Step 一起移动）。"
        ),
        Some(StudyUiEffect::CanvasMutated {
            document: snapshot_doc,
            focus_target_id: None,
        }),
    ))
}

/// Deletes one existing Step snapshot and renumbers the remaining snapshots
/// densely. Conversation messages and teaching content are not touched.
pub(super) async fn delete_step(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let step_index = step_position_arg(args, "stepIndex")?;
    let mut doc = ctx.document.write().await;
    let Some(position) = doc.steps.iter().position(|step| step.step_index == step_index) else {
        return Err(ToolError::ExecutionFailed(format!(
            "STEP_NOT_FOUND: 当前文件没有 stepIndex={step_index} 的 Step；本次未修改。请先读取当前 steps 后重试 delete_step。"
        )));
    };
    let removed = doc.steps.remove(position);
    for (index, step) in doc.steps.iter_mut().enumerate() {
        step.step_index = (index + 1) as u32;
    }
    doc.revision += 1;
    let snapshot_doc = doc.clone();
    let remaining = snapshot_doc.steps.len();
    Ok(DispatchOutput::step(
        format!(
            "已删除 Step {step_index}（{}）；剩余 {remaining} 个 Step 已重排为连续的 stepIndex 1..{remaining}。聊天消息、笔记和其他节点不受影响。",
            removed.summary
        ),
        Some(StudyUiEffect::CanvasMutated {
            document: snapshot_doc,
            focus_target_id: None,
        }),
    ))
}

/// Returns the active file's Step list so the model can choose valid
/// stepIndex values for move_step/delete_step (notebook_read_state only has a
/// count). Read-only and safe during prefetch.
pub(super) async fn stage_read_steps(
    _args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let doc = ctx.document.read().await;
    let steps: Vec<Value> = doc
        .steps
        .iter()
        .map(|step| {
            serde_json::json!({
                "stepIndex": step.step_index,
                "slideFrameId": if slide_steps::active(&doc) { slide_steps::page_id(&doc.slide_deck.frames, step) } else { None },
                "summary": step.summary,
                "targetCardId": step.focus.target_card_id,
                "isFinal": step.is_final,
                "nextSuggestions": step.next_suggestions,
                "createdAt": step.created_at,
            })
        })
        .collect();
    let payload = serde_json::json!({
        "activeSessionId": doc.active_session_id,
        "stepCount": steps.len(),
        "steps": steps,
    });
    Ok(DispatchOutput::step(
        serde_json::to_string_pretty(&payload).unwrap_or_else(|_| "{}".into()),
        None,
    ))
}

fn stage_file_key(kind: StageKind) -> &'static str {
    kind.step_history_key().unwrap_or("none")
}

pub(super) fn clean_stage_file_base(raw: &str, fallback: &str) -> String {
    let mut out = String::new();
    for ch in (if raw.trim().is_empty() { fallback } else { raw.trim() }).chars() {
        if matches!(ch, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|' | '\r' | '\n') {
            out.push('_');
        } else {
            out.push(ch);
        }
        if out.chars().count() >= 120 {
            break;
        }
    }
    if out.is_empty() {
        fallback.to_string()
    } else {
        out
    }
}

fn default_stage_file_name(doc: &CanvasDocument, session_title: &str, kind: StageKind) -> String {
    let (fallback, ext) = match kind {
        StageKind::Canvas => ("画布", ".canvas"),
        StageKind::Mindmap => ("思维导图", ".mindmap"),
        StageKind::Math => ("数学画板", ".mathboard"),
        StageKind::Slide => ("幻灯片", ".slides"),
        StageKind::Flashcard => ("知识小卡", ".flashcards"),
        _ => ("文件", ".txt"),
    };
    let base = match kind {
        StageKind::Canvas => session_title.to_string(),
        StageKind::Mindmap => doc.mindmap.title.clone(),
        StageKind::Math => doc
            .math_board
            .as_ref()
            .and_then(|board| board.get("title"))
            .and_then(|v| v.as_str())
            .unwrap_or(session_title)
            .to_string(),
        StageKind::Slide => doc.slide_deck.title.clone(),
        StageKind::Flashcard => doc
            .flashcard_deck
            .as_ref()
            .map(|deck| deck.title.clone())
            .unwrap_or_else(|| session_title.to_string()),
        _ => session_title.to_string(),
    };
    let stripped = base
        .strip_suffix(".canvas")
        .or_else(|| base.strip_suffix(".mindmap"))
        .or_else(|| base.strip_suffix(".slides"))
        .or_else(|| base.strip_suffix(".flashcards"))
        .or_else(|| base.strip_suffix(".mathboard"))
        .unwrap_or(&base);
    format!("{}{}", clean_stage_file_base(stripped, fallback), ext)
}

/// Allocate the first file only after the receiving teacher opens its stage.
/// Keep the same id as the UI so subsequent calls in this turn can select it.
pub fn ensure_opened_stage_file(doc: &mut CanvasDocument, session_id: &str, kind: StageKind) {
    let Some(key) = kind.step_history_key() else { return };
    let Some(session) = doc.sessions.iter().find(|s| s.id == session_id) else { return };
    let data = session.stage_data.as_ref();
    let id = data.and_then(|s| s.stage_file_active_ids.as_ref())
        .and_then(|ids| ids.get(key)).cloned()
        .unwrap_or_else(|| format!("sf-{session_id}-{key}-primary"));
    let name = data.and_then(|s| s.stage_file_active_names.as_ref())
        .and_then(|names| names.get(key)).cloned()
        .unwrap_or_else(|| default_stage_file_name(doc, &session.title, kind));
    doc.stage_file_active_ids.get_or_insert_default().entry(key.into()).or_insert(id);
    doc.stage_file_active_names.get_or_insert_default().entry(key.into()).or_insert(name);
}

fn active_file_name(doc: &CanvasDocument, session_title: &str, kind: StageKind) -> String {
    doc.stage_file_active_names
        .as_ref()
        .and_then(|names| names.get(stage_file_key(kind)))
        .cloned()
        .filter(|name| !name.trim().is_empty())
        .unwrap_or_else(|| default_stage_file_name(doc, session_title, kind))
}

fn snapshot_active_stage_file(
    doc: &CanvasDocument,
    session_title: &str,
    kind: StageKind,
    id: String,
    steps: Vec<StepSnapshot>,
) -> StageFileSnapshot {
    let mut snapshot = StageFileSnapshot {
        id,
        kind,
        file_name: active_file_name(doc, session_title, kind),
        updated_at: Utc::now().to_rfc3339(),
        cards: None,
        edges: None,
        pin_tags: None,
        ink_strokes: None,
        mindmap: None,
        math_board: None,
        slide_deck: None,
        flashcard_deck: None,
        steps,
    };
    match kind {
        StageKind::Canvas => {
            snapshot.cards = Some(doc.cards.clone());
            snapshot.edges = Some(doc.edges.clone());
            snapshot.pin_tags = Some(doc.pin_tags.clone());
            snapshot.ink_strokes = Some(doc.ink_strokes.clone());
        }
        StageKind::Mindmap => {
            snapshot.mindmap = Some(doc.mindmap.clone());
            snapshot.pin_tags = Some(doc.pin_tags.clone());
        }
        StageKind::Math => snapshot.math_board = doc.math_board.clone(),
        StageKind::Slide => {
            snapshot.slide_deck = Some(doc.slide_deck.clone());
            snapshot.pin_tags = Some(doc.pin_tags.clone());
        }
        StageKind::Flashcard => snapshot.flashcard_deck = doc.flashcard_deck.clone(),
        _ => {}
    }
    snapshot
}

/// Let the model pick a same-type sibling file of the active stage by its id
/// (the full catalog is injected in `canvas:state`). Mirrors the frontend
/// `switchSessionFile` same-kind branch: archive the current file with its
/// own Steps, load the chosen snapshot, never delete or merge any file.
pub(super) async fn study_file_select(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    if ctx.prefetch {
        return Err(ToolError::ExecutionFailed(
            "PREFETCH_BLOCKED: 预取回合不切换当前文件，请在正式回合调用。".into(),
        ));
    }
    let file_id = req_str(args, "fileId")?;
    let mut doc = ctx.document.write().await;
    let sid = match doc.active_session_id.clone() {
        Some(id) => id,
        None => {
            return Ok(DispatchOutput::step(
                "当前没有活跃学习会话，无法选择文件。",
                None,
            ))
        }
    };
    let (session_stage, session_title, session_stage_files, session_active_ids, session_active_names) =
        match doc.sessions.iter().find(|s| s.id == sid) {
            Some(sess) => (
                sess.active_stage,
                sess.title.clone(),
                sess.stage_data.as_ref().and_then(|s| s.stage_files.clone()),
                sess.stage_data.as_ref().and_then(|s| s.stage_file_active_ids.clone()),
                sess.stage_data.as_ref().and_then(|s| s.stage_file_active_names.clone()),
            ),
            None => {
                return Ok(DispatchOutput::step(
                    "当前会话不存在，无法选择文件。",
                    None,
                ))
            }
        };
    // The registry is normally mirrored in both the top-level working copy and
    // session.stageData. Backfill from the latter when an older/partial turn
    // snapshot omitted it so a successful switch cannot wipe the registry.
    if doc.stage_files.is_none() {
        doc.stage_files = session_stage_files;
    }
    if doc.stage_file_active_ids.is_none() {
        doc.stage_file_active_ids = session_active_ids;
    }
    if doc.stage_file_active_names.is_none() {
        doc.stage_file_active_names = session_active_names;
    }
    let current_kind = match session_stage {
        StageKind::Canvas
        | StageKind::Mindmap
        | StageKind::Math
        | StageKind::Slide
        | StageKind::Flashcard => session_stage,
        _ => {
            return Ok(DispatchOutput::step(
                "当前不在可编辑的画布/导图/画板/幻灯片/知识小卡文件舞台；若要编辑某类文件，请先调用 open_teaching_stage(stage=\"canvas|mindmap|math|slide|flashcard\") 切到该舞台，再用 study_file_select 选择具体 fileId。Markdown 笔记请使用 markdown_note_upsert 的 noteId 参数。",
                None,
            ))
        }
    };
    let key = stage_file_key(current_kind);
    let active_id = doc
        .stage_file_active_ids
        .as_ref()
        .and_then(|ids| ids.get(key))
        .cloned();
    let Some(current_id) = active_id else {
        return Ok(DispatchOutput::step(
            "当前活动文件缺少 id 注册，无法按 fileId 选择。请先让用户重新打开会话以完成迁移。",
            None,
        ));
    };
    if current_id == file_id {
        return Ok(DispatchOutput::step(
            format!("当前已经打开目标文件 `{file_id}`，无需再次切换。"),
            None,
        ));
    }
    let target_pos = doc
        .stage_files
        .as_ref()
        .and_then(|archive| archive.iter().position(|file| file.id == file_id));
    let Some(target_pos) = target_pos else {
        let ids = doc
            .stage_files
            .as_ref()
            .map(|archive| {
                archive
                    .iter()
                    .filter(|file| file.kind == current_kind)
                    .map(|file| format!("{}({})", file.id, file.file_name))
                    .collect::<Vec<_>>()
                    .join("、")
            })
            .unwrap_or_default();
        return Ok(DispatchOutput::step(
            format!(
                "找不到 fileId `{file_id}`。当前舞台 `{}` 的可选文件：当前文件 `{}`{}。请从上下文“当前会话文件目录”复制有效 id。",
                key,
                current_id,
                if ids.is_empty() { String::new() } else { format!("；其它文件：{ids}") }
            ),
            None,
        ));
    };
    // Locate before taking: a mistyped id above must leave the archive intact.
    let target = {
        let mut archive = doc.stage_files.take().unwrap_or_default();
        let target = archive.remove(target_pos);
        doc.stage_files = Some(archive);
        target
    };
    if target.kind != current_kind {
        if let Some(archive) = doc.stage_files.as_mut() {
            archive.insert(target_pos, target);
        }
        let target = doc
            .stage_files
            .as_ref()
            .and_then(|archive| archive.iter().find(|file| file.id == file_id));
        let target_name = target.map(|file| file.file_name.clone()).unwrap_or_default();
        let target_key = target.map(|file| stage_file_key(file.kind)).unwrap_or("none");
        return Ok(DispatchOutput::step(
            format!(
                "文件 `{}` 属于 `{target_key}` 舞台，当前是 `{key}` 舞台，不能直接切换。请先调用 open_teaching_stage(stage=\"{target_key}\", reason=\"选择要编辑的文件\", title=\"{}\")，进入该舞台后再调用 study_file_select(fileId=\"{file_id}\")。",
                target_name, target_name
            ),
            None,
        ));
    }
    let payload_complete = match target.kind {
        StageKind::Canvas => target.cards.is_some() && target.edges.is_some(),
        StageKind::Mindmap => target.mindmap.is_some(),
        StageKind::Math => target.math_board.is_some(),
        StageKind::Slide => target.slide_deck.is_some(),
        StageKind::Flashcard => true,
        _ => false,
    };
    if !payload_complete {
        if let Some(archive) = doc.stage_files.as_mut() {
            archive.insert(target_pos, target);
        }
        return Ok(DispatchOutput::step(
            format!(
                "文件快照 `{file_id}` 缺少完整内容（可能来自旧版或损坏数据），已取消切换且未改动任何文件。请选择其它 fileId 或让用户重新打开该归档文件。"
            ),
            None,
        ));
    }
    let archived_steps = doc.steps.clone();
    let snapshot = snapshot_active_stage_file(&doc, &session_title, current_kind, current_id.clone(), archived_steps);
    if let Some(archive) = doc.stage_files.as_mut() {
        archive.push(snapshot);
    }
    doc.steps = target.steps.clone();
    match target.kind {
        StageKind::Canvas => {
            doc.cards = target.cards.clone().unwrap_or_default();
            doc.edges = target.edges.clone().unwrap_or_default();
            doc.pin_tags = target.pin_tags.clone().unwrap_or_default();
            doc.ink_strokes = target.ink_strokes.clone().unwrap_or_default();
        }
        StageKind::Mindmap => {
            if let Some(mindmap) = target.mindmap.clone() {
                doc.mindmap = mindmap;
            }
            doc.pin_tags = target.pin_tags.clone().unwrap_or_default();
        }
        StageKind::Math => {
            if let Some(board) = target.math_board.clone() {
                doc.math_board = Some(board);
            }
        }
        StageKind::Slide => {
            if let Some(deck) = target.slide_deck.clone() {
                doc.slide_deck = deck;
            }
            doc.pin_tags = target.pin_tags.clone().unwrap_or_default();
        }
        StageKind::Flashcard => doc.flashcard_deck = target.flashcard_deck.clone(),
        _ => {}
    }
    doc.stage_file_active_ids
        .get_or_insert_with(Default::default)
        .insert(key.to_string(), target.id.clone());
    doc.stage_file_active_names
        .get_or_insert_with(Default::default)
        .insert(key.to_string(), target.file_name.clone());
    if let Some(histories) = doc.step_histories.as_mut() {
        histories.remove(key);
        // The outgoing active file is archived in stage_files with its Steps.
        // Its canonical file-id entry (and any legacy kind alias) would be a
        // stale second history if left behind; bind the now-active target.
        histories.remove(&current_id);
        if target.steps.is_empty() {
            histories.remove(&target.id);
        } else {
            histories.insert(target.id.clone(), target.steps.clone());
        }
    }
    // Clear the persisted Step/focus view for the selected file so a later
    // reopen cannot show the previous sibling's activeStep/focus on this file.
    if let Some(sess) = doc.sessions.iter_mut().find(|s| s.id == sid) {
        if let Some(Value::Object(view)) = sess.view_state.as_mut() {
            view.insert("stepMode".into(), Value::Bool(false));
            view.insert("activeStepIndex".into(), Value::from(0));
            view.insert("focusTargetCardId".into(), Value::Null);
            view.insert("focusPose".into(), Value::String("idle".into()));
            view.insert("focusBubble".into(), Value::Null);
            view.insert("lessonCompleted".into(), Value::Bool(false));
            view.insert("lessonNextSuggestions".into(), Value::Array(vec![]));
        }
    }
    doc.revision += 1;
    doc.sync_active_session_stage();
    let snapshot_doc = doc.clone();
    drop(doc);
    {
        let mut focus = ctx.current_focus.write().await;
        *focus = FocusState {
            tts_bubble: None,
            tts_bubble_signature: None,
            narration_beats: Vec::new(),
            target_card_id: None,
            pose: CompanionPose::Idle,
            bubble: None,
            highlighted_edge_id: None,
            handover: false,
        };
    }
    ctx.cards_inserted_this_step.store(0, Ordering::SeqCst);
    ctx.new_canvas_cards_this_step
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clear();
    ctx.nodes_inserted_this_step.store(0, Ordering::SeqCst);
    *ctx.new_mindmap_node_this_step
        .lock()
        .unwrap_or_else(|e| e.into_inner()) = None;
    Ok(DispatchOutput::step(
        format!(
            "已切换到当前会话的 `{}` 文件 `{}`（fileId `{}`）。原活动文件已带各自的 Step 安全归档，未被删除或合并。之后请只编辑/引用这个新文件（继续用同一类文件的读写工具）；不要混用旧文件的卡片/节点/对象 id。",
            key, target.file_name, target.id
        ),
        Some(StudyUiEffect::CanvasMutated {
            document: snapshot_doc,
            focus_target_id: None,
        }),
    ))
}

/// Create a fresh, isolated same-type working file for a NEW topic and switch
/// the current session to it. Existing files (including their Steps/content)
/// are archived untouched; callers must never reuse an unrelated topic's file.
pub(super) async fn study_file_create(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    if ctx.prefetch {
        return Err(ToolError::ExecutionFailed(
            "PREFETCH_BLOCKED: 预取回合不创建或切换文件，请在正式回合调用。".into(),
        ));
    }
    let title = req_str(args, "title")?.trim().to_string();
    if title.is_empty() || title.chars().count() > 80 {
        return Err(ToolError::InvalidArgs(
            "title 必须是 1~80 字的清晰主题名（用作新文件名，不沿用旧主题）。".into(),
        ));
    }
    let mut doc = ctx.document.write().await;
    let sid = match doc.active_session_id.clone() {
        Some(id) => id,
        None => return Ok(DispatchOutput::step("当前没有活跃学习会话，无法创建文件。", None)),
    };
    let (session_stage, session_title, session_stage_files, session_active_ids, session_active_names) =
        match doc.sessions.iter().find(|s| s.id == sid) {
            Some(sess) => (
                sess.active_stage,
                sess.title.clone(),
                sess.stage_data.as_ref().and_then(|s| s.stage_files.clone()),
                sess.stage_data.as_ref().and_then(|s| s.stage_file_active_ids.clone()),
                sess.stage_data.as_ref().and_then(|s| s.stage_file_active_names.clone()),
            ),
            None => return Ok(DispatchOutput::step("当前会话不存在，无法创建文件。", None)),
        };
    if doc.stage_files.is_none() { doc.stage_files = session_stage_files; }
    if doc.stage_file_active_ids.is_none() { doc.stage_file_active_ids = session_active_ids; }
    if doc.stage_file_active_names.is_none() { doc.stage_file_active_names = session_active_names; }
    let kind = match session_stage {
        StageKind::Canvas | StageKind::Mindmap | StageKind::Math | StageKind::Slide | StageKind::Flashcard => session_stage,
        _ => {
            return Ok(DispatchOutput::step(
                "当前不在可创建文件的画布/导图/数学画板/幻灯片/知识小卡舞台。请先 open_teaching_stage 到目标类型，再用 study_file_create(title=\"新主题\") 创建独立新文件。",
                None,
            ))
        }
    };
    let key = stage_file_key(kind);
    let Some(current_id) = doc.stage_file_active_ids.as_ref().and_then(|ids| ids.get(key)).cloned() else {
        return Ok(DispatchOutput::step(
            "当前活动文件缺少 id 注册，无法安全归档并创建新文件。请重新打开会话完成迁移。",
            None,
        ));
    };
    let ext = match kind {
        StageKind::Canvas => ".canvas",
        StageKind::Mindmap => ".mindmap",
        StageKind::Math => ".mathboard",
        StageKind::Slide => ".slides",
        StageKind::Flashcard => ".flashcards",
        _ => ".txt",
    };
    let base = clean_stage_file_base(&title, "新主题");
    let mut used: Vec<String> = doc.stage_file_active_names.as_ref().map(|n| n.values().cloned().collect()).unwrap_or_default();
    if let Some(archive) = doc.stage_files.as_ref() {
        used.extend(archive.iter().map(|f| f.file_name.clone()));
    }
    let mut file_name = format!("{base}{ext}");
    let mut suffix = 2u32;
    while used.iter().any(|name| name == &file_name) {
        file_name = format!("{base} ({suffix}){ext}");
        suffix += 1;
    }
    let file_id = format!("sf-ai-{}", uuid::Uuid::new_v4().simple());
    let now = Utc::now().to_rfc3339();
    let current_steps = doc.steps.clone();
    let archived = snapshot_active_stage_file(&doc, &session_title, kind, current_id.clone(), current_steps);
    let mut fresh = StageFileSnapshot {
        id: file_id.clone(),
        kind,
        file_name: file_name.clone(),
        updated_at: now.clone(),
        cards: None,
        edges: None,
        pin_tags: None,
        ink_strokes: None,
        mindmap: None,
        math_board: None,
        slide_deck: None,
        flashcard_deck: None,
        steps: Vec::new(),
    };
    match kind {
        StageKind::Canvas => {
            fresh.cards = Some(Vec::new());
            fresh.edges = Some(Vec::new());
            fresh.pin_tags = Some(Vec::new());
            fresh.ink_strokes = Some(Vec::new());
        }
        StageKind::Mindmap => {
            fresh.mindmap = Some(MindmapDoc {
                id: format!("mm-{file_id}"),
                title: title.clone(),
                root: MindmapNode {
                    id: "mm-root".into(),
                    text: title.clone(),
                    note: Some("核心主题根节点".into()),
                    mastery: None,
                    collapsed: false,
                    image_url: None,
                    children: Vec::new(),
                },
            });
            fresh.pin_tags = Some(Vec::new());
        }
        StageKind::Math => {
            fresh.math_board = Some(serde_json::json!({
                "version": 1,
                "title": title,
                "objects": [],
                "viewport": {
                    "xMin": -6.0, "xMax": 6.0, "yMin": -4.0, "yMax": 4.0,
                    "showGrid": true, "showAxes": true
                }
            }));
        }
        StageKind::Slide => {
            fresh.slide_deck = Some(SlideDeck {
                theme: None,
                id: format!("sl-{file_id}"),
                title: title.clone(),
                frames: vec![SlideFrame {
                    hidden: false,
                    animations: None,
                    transition: None,
                    id: "frame-1".into(),
                    title: title.clone(),
                    blocks: Vec::new(),
                    notes: None,
                }],
            });
            fresh.pin_tags = Some(Vec::new());
        }
        StageKind::Flashcard => {
            fresh.flashcard_deck = Some(FlashcardDeck {
                id: format!("fc-{file_id}"),
                title: title.clone(),
                description: None,
                cards: Vec::new(),
                review_plan: Default::default(),
            });
        }
        _ => {}
    }
    doc.stage_files.get_or_insert_with(Vec::new).push(archived);
    // Switch the live working copy to the new blank payload atomically.
    doc.steps.clear();
    match kind {
        StageKind::Canvas => {
            doc.cards.clear();
            doc.edges.clear();
            doc.pin_tags.clear();
            doc.ink_strokes.clear();
        }
        StageKind::Mindmap => {
            if let Some(mm) = fresh.mindmap.clone() { doc.mindmap = mm; }
            doc.pin_tags.clear();
        }
        StageKind::Math => doc.math_board = fresh.math_board.clone(),
        StageKind::Slide => {
            if let Some(deck) = fresh.slide_deck.clone() { doc.slide_deck = deck; }
            doc.pin_tags.clear();
        }
        StageKind::Flashcard => doc.flashcard_deck = fresh.flashcard_deck.clone(),
        _ => {}
    }
    doc.stage_file_active_ids.get_or_insert_with(Default::default).insert(key.to_string(), file_id.clone());
    doc.stage_file_active_names.get_or_insert_with(Default::default).insert(key.to_string(), file_name.clone());
    if let Some(histories) = doc.step_histories.as_mut() {
        // The archived outgoing file now owns its Steps in stage_files. Do not
        // leave either the legacy alias or its canonical file-id key pointing
        // at the previous file after the fresh, blank file becomes active.
        histories.remove(key);
        histories.remove(&current_id);
    }
    if let Some(sess) = doc.sessions.iter_mut().find(|s| s.id == sid) {
        if let Some(Value::Object(view)) = sess.view_state.as_mut() {
            view.insert("stepMode".into(), Value::Bool(false));
            view.insert("activeStepIndex".into(), Value::from(0));
            view.insert("focusTargetCardId".into(), Value::Null);
            view.insert("focusPose".into(), Value::String("idle".into()));
            view.insert("focusBubble".into(), Value::Null);
            view.insert("lessonCompleted".into(), Value::Bool(false));
            view.insert("lessonNextSuggestions".into(), Value::Array(vec![]));
        }
    }
    doc.revision += 1;
    doc.sync_active_session_stage();
    let snapshot_doc = doc.clone();
    drop(doc);
    {
        let mut focus = ctx.current_focus.write().await;
        *focus = FocusState {
            tts_bubble: None,
            tts_bubble_signature: None,
            narration_beats: Vec::new(), target_card_id: None, pose: CompanionPose::Idle,
            bubble: None, highlighted_edge_id: None, handover: false,
        };
    }
    ctx.cards_inserted_this_step.store(0, Ordering::SeqCst);
    ctx.new_canvas_cards_this_step
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clear();
    ctx.nodes_inserted_this_step.store(0, Ordering::SeqCst);
    *ctx.new_mindmap_node_this_step.lock().unwrap_or_else(|e| e.into_inner()) = None;
    Ok(DispatchOutput::step(
        format!(
            "已为不同主题创建并切换到独立空白 `{key}` 文件《{file_name}》（fileId `{file_id}`）。旧文件及其内容/Step 已完整归档，未复用也未覆盖；后续所有写操作只作用于这个新文件。只需继续同一主题时才可 study_file_select 回旧文件；另一个新主题请再次 study_file_create。"
        ),
        Some(StudyUiEffect::CanvasMutated { document: snapshot_doc, focus_target_id: None }),
    ))
}

pub(super) async fn handover_control(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    if ctx.prefetch {
        return Err(ToolError::ExecutionFailed(
            "PREFETCH_BLOCKED: 预取草稿不能触发交权提问".into(),
        ));
    }
    let summary = req_str(args, "summary")?;
    let prompt = args
        .get("prompt")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from)
        .unwrap_or_else(|| summary.clone());
    validate_narration_bubble(&prompt)?;
    let mut focus = ctx.current_focus.write().await;
    ensure_incremental_stage(ctx).await?;
    let target = args.get("targetCardId").and_then(Value::as_str);
    if ctx
        .step_commits_this_turn
        .compare_exchange(0, 1, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err(ToolError::ExecutionFailed(
            "ONE_STEP_PER_TURN: 本回合已提交过一个 Step/交权点；请结束本回合，把后续内容留到下一轮。".into(),
        ));
    }
    let title = args
        .get("title")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from);
    let target_card_id = target.map(str::to_owned);
    let questions = parse_ask_user_questions(args.get("questions"));

    focus.target_card_id = target_card_id.clone();
    focus.pose = CompanionPose::Handover;
    focus.bubble = Some(prompt.clone());
    focus.handover = true;

    let mut doc = ctx.document.write().await;
    doc.revision += 1;
    let step_index = (doc.steps.len() as u32) + 1;
    let snapshot = StepSnapshot {
        slide_frame_id: None,
        step_index,
        summary: summary.clone(),
        canvas_rev: doc.revision,
        cards: doc.cards.clone(),
        edges: doc.edges.clone(),
        focus: focus.clone(),
        is_final: false,
        next_suggestions: vec![],
        created_at: Utc::now(),
        math_board: doc.math_board.clone(),
        mindmap: Some(doc.mindmap.clone()),
    };
    doc.steps.push(snapshot);
    doc.sync_active_session_stage();
    ctx.cards_inserted_this_step.store(0, Ordering::SeqCst);
    ctx.nodes_inserted_this_step.store(0, Ordering::SeqCst);
    *ctx.new_mindmap_node_this_step.lock().unwrap_or_else(|e| e.into_inner()) = None;
    ctx.new_canvas_cards_this_step.lock().unwrap_or_else(|e| e.into_inner()).clear();
    Ok(DispatchOutput {
        content: if questions.is_empty() {
            format!("已交权给用户：{prompt}")
        } else {
            format!("已弹出苏格拉底多题思辨框（共 {} 题）：{prompt}", questions.len())
        },
        concludes_turn: true,
        suppress_prefetch: true,
        lesson_completed: false,
        ui_effect: Some(StudyUiEffect::HandoverControl {
            target_card_id,
            prompt,
            title,
            questions,
        }),
    })
}

fn parse_pose(s: &str) -> CompanionPose {
    match s {
        "thinking" => CompanionPose::Thinking,
        "caution" => CompanionPose::Caution,
        "celebrating" => CompanionPose::Celebrating,
        "idle" => CompanionPose::Idle,
        "writing" => CompanionPose::Writing,
        "handover" => CompanionPose::Handover,
        "curious" => CompanionPose::Curious,
        _ => CompanionPose::Explaining,
    }
}

/// Minimum meaningful spoken bubble length (characters).
const MIN_NARRATION_CHARS: usize = 12;
/// Hard upper bound protects state/persistence/UI from runaway model output.
const MAX_NARRATION_CHARS: usize = 1200;

pub(super) fn is_valid_narration_bubble(text: &str) -> bool {
    let trimmed = text.trim();
    let len = trimmed.chars().count();
    (MIN_NARRATION_CHARS..=MAX_NARRATION_CHARS).contains(&len) && !is_meta_chatter(trimmed)
}

fn validate_narration_bubble(text: &str) -> Result<String, ToolError> {
    let trimmed = text.trim();
    let len = trimmed.chars().count();
    if len < MIN_NARRATION_CHARS {
        return Err(ToolError::InvalidArgs(
            "讲解气泡太短。请填写 120~260 字正式教学讲稿（数学公式用标准 $...$ / $$...$$，不是 TTS 读稿）（不是流程汇报或“已更新气泡”之类的元话语）。".into(),
        ));
    }
    if len > MAX_NARRATION_CHARS {
        return Err(ToolError::InvalidArgs(
            "讲解气泡过长（上限 1200 字）。请只保留本步 120~260 字的正式教学讲稿（数学公式用标准 $...$ / $$...$$，不是 TTS 读稿），把铺垫、资料查看汇报和工具调用过程留在对话正文里。".into(),
        ));
    }
    if is_meta_chatter(trimmed) {
        return Err(ToolError::InvalidArgs(
            "讲解气泡混入了过程铺垫/元话语（如“我先查看资料”“我已读完”“已调用工具”）。请只填写面向学生的正式教学讲稿（数学公式用标准 $...$ / $$...$$，不是 TTS 读稿）：直接讲本步知识点、直觉或易错点。".into(),
        ));
    }
    Ok(trimmed.to_string())
}

/// Heuristic guard against process/status narration and tool meta-chatter.
/// It only classifies narration supplied to the bubble; ordinary assistant prose
/// never enters the bubble pipeline.
fn is_meta_chatter(text: &str) -> bool {
    let t = text.trim();
    if t.is_empty() {
        return true;
    }
    const PREFIXES: &[&str] = &[
        "Step ",
        "已提交",
        "落笔：",
        "落笔:",
        "等待用户",
        "等待学习者",
        "请点击下一步",
        "本步已",
        "继续下一步",
        "我已调用",
        "已调用",
        "我将调用",
        "现在调用",
        "接下来调用",
        "已更新画布",
        "已高亮路径",
        "已更新角色焦点",
        "已为你创建卡片",
        "已更新画布卡片",
        "已拉起",
        "已生成图片",
        "请看渲染图",
        "我先查看",
        "我先确认",
        "我先读取",
        "我先阅读",
        "我先检查",
        "我先打开",
        "我先梳理",
        "我先看看",
        "让我先",
        "我已读完",
        "我已查看",
        "我已阅读",
        "我已确认",
        "我已检查",
        "我已读取",
        "已读完",
        "已查看完",
        "好的，我先",
        "好的,我先",
        "收到，我先",
        "收到,我先",
        "接下来我先",
        "现在我先",
    ];
    if PREFIXES.iter().any(|prefix| t.starts_with(prefix)) {
        return true;
    }
    const PHRASES: &[&str] = &[
        "已调用工具",
        "工具调用",
        "工具返回",
        "已生成图片",
        "请看渲染图",
        "当前笔记本的学习进度",
        "完整目录与正文结构",
    ];
    PHRASES.iter().any(|phrase| t.contains(phrase))
}

#[cfg(test)]
mod narration_tests {
    use super::*;

    #[test]
    fn rejects_preludes_tool_chatter_and_out_of_range_bubbles() {
        assert!(is_meta_chatter(
            "我先查看你这份资料中第1章的内容，并确认当前笔记本的学习进度。我已读完《线性代数与几何》第1章的完整目录与正文结构。"
        ));
        assert!(is_meta_chatter("我已读完资料，下面开始讲解。"));
        assert!(is_meta_chatter("好的，我先检查一下。"));
        assert!(is_meta_chatter("已调用 stage_point_and_say 更新了角色焦点。"));
        assert!(is_meta_chatter("Step 2 已提交，等待用户点击下一步。"));
        assert!(validate_narration_bubble("太短").is_err());
        assert!(validate_narration_bubble(&"讲".repeat(MAX_NARRATION_CHARS + 1)).is_err());
        assert!(validate_narration_bubble("我已读完资料，现在来看二阶行列式的几何意义。").is_err());
    }

    #[test]
    fn accepts_real_teaching_narration() {
        for text in [
            "我们继续看二阶行列式的几何意义：它其实是两个向量张成的平行四边形面积。",
            "先看第一条性质：交换两行，行列式只改变符号，这是因为交换两个向量的次序会翻转定向。",
            "好的，我们来看这个极限为什么存在：分子分母同时除以最高次项，就能看出它趋向于零。",
            "这里的关键是把 $x^2$ 的系数与图像开口方向对应起来：当 $a>0$ 时开口向上，最小值在顶点处取得。",
        ] {
            assert!(is_valid_narration_bubble(text), "should accept: {text}");
            assert_eq!(validate_narration_bubble(text).unwrap(), text);
        }
    }

    #[test]
    fn teaching_branch_first_commit_cannot_finalize_the_lesson() {
        assert_eq!(teaching_branch_commit_finality(true, 0, true), (false, true));
        assert_eq!(teaching_branch_commit_finality(true, 0, false), (false, false));
        assert_eq!(teaching_branch_commit_finality(true, 1, true), (true, false));
        assert_eq!(teaching_branch_commit_finality(false, 0, true), (true, false));
    }

    #[tokio::test]
    async fn first_teaching_branch_commit_is_reopened_and_next_commit_can_finish() {
        let tmp = std::env::temp_dir().join(format!("jj_branch_finality_{}", uuid::Uuid::new_v4()));
        let mut ctx = crate::test_ctx(&tmp, false);
        ctx.is_teaching_branch = true;
        ctx.origin_is_branch = true;
        {
            let mut doc = ctx.document.write().await;
            doc.cards.clear();
            doc.edges.clear();
        }
        let engine = crate::ToolEngine::default();
        let call = |name: &'static str, tc: &'static str, args: serde_json::Value| {
            let engine = &engine;
            let ctx = &ctx;
            async move {
                engine
                    .execute_one_allowed(tc, name, &args.to_string(), ctx, TeachingMode::CanvasStep)
                    .await
            }
        };
        let root = call("canvas_upsert_card", "tf-root", serde_json::json!({
            "id": "root", "title": "定义", "markdown": "先建立定义。"
        })).await;
        assert!(!root.is_error, "{}", root.content);
        let say1 = call("stage_point_and_say", "tf-say1", serde_json::json!({
            "targetCardId": "root", "pose": "explaining",
            "bubble": "先看定义本身：它把研究对象从具体计算里抽象出来，接下来还要用第二个例子说明它为什么成立。"
        })).await;
        assert!(!say1.is_error, "{}", say1.content);
        let before_commit = ctx.document.read().await.revision;
        let first = call("commit_step", "tf-commit1", serde_json::json!({
            "summary": "先认识定义", "isFinal": true, "nextSuggestions": ["不必显示"]
        })).await;
        assert!(!first.is_error, "{}", first.content);
        assert!(first.content.contains("纠正为 false"), "{}", first.content);
        assert!(matches!(first.ui_effect, Some(StudyUiEffect::StepCommitted { .. })));
        assert!(!first.concludes_turn || first.lesson_completed == false);
        {
            let doc = ctx.document.read().await;
            assert_eq!(doc.steps.len(), 1);
            assert_eq!(doc.revision, before_commit + 1);
            assert_eq!(doc.steps[0].canvas_rev, doc.revision);
            assert!(!doc.steps[0].is_final, "first teaching branch Step must stay continuing");
            assert!(doc.steps[0].next_suggestions.is_empty());
            assert_eq!(doc.steps[0].cards.len(), 1);
        }
        ctx.step_commits_this_turn.store(0, Ordering::SeqCst);
        let child = call("canvas_upsert_card", "tf-child", serde_json::json!({
            "id": "child", "title": "例子", "markdown": "再代入一个例子。",
            "connectFrom": "root", "linkLabel": "举例说明"
        })).await;
        assert!(!child.is_error, "{}", child.content);
        let say2 = call("stage_point_and_say", "tf-say2", serde_json::json!({
            "targetCardId": "child", "pose": "explaining",
            "bubble": "现在代入这个例子：每一步都回到刚才的定义，就能看出符号和计算结果为什么正好对应起来。"
        })).await;
        assert!(!say2.is_error, "{}", say2.content);
        let second = call("commit_step", "tf-commit2", serde_json::json!({
            "summary": "例子与收束", "isFinal": true, "nextSuggestions": ["继续练习"]
        })).await;
        assert!(!second.is_error, "{}", second.content);
        assert!(second.content.contains("本节讲解已完成"), "{}", second.content);
        let doc = ctx.document.read().await;
        assert_eq!(doc.steps.len(), 2);
        assert!(!doc.steps[0].is_final);
        assert!(doc.steps[1].is_final, "second Step may explicitly finish");
        assert_eq!(doc.steps[0].cards.len(), 1);
        assert_eq!(doc.steps[1].cards.len(), 2);
        assert_eq!(doc.edges.len(), 1, "the next Step keeps its knowledge graph connection");
        drop(doc);
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[test]
    fn narration_targets_follow_each_new_canvas_card() {
        let cards = vec!["card-a".to_string(), "card-b".to_string(), "card-c".to_string()];
        // The model repeats card-a for every call: each beat still lands on a distinct new card.
        assert_eq!(resolve_beat_target(Some("card-a"), &cards, &[], false).as_deref(), Some("card-a"));
        assert_eq!(resolve_beat_target(Some("card-a"), &cards, &["card-a".into()], false).as_deref(), Some("card-b"));
        assert_eq!(resolve_beat_target(Some("card-a"), &cards, &["card-a".into(), "card-b".into()], false).as_deref(), Some("card-c"));
        // Missing / hallucinated ids fall back to the next unrevealed new card.
        assert_eq!(resolve_beat_target(None, &cards, &[], false).as_deref(), Some("card-a"));
        assert_eq!(resolve_beat_target(Some("missing"), &cards, &["card-a".into()], false).as_deref(), Some("card-b"));
        // An explicitly targeted existing card outside this Step is preserved.
        assert_eq!(resolve_beat_target(Some("old-card"), &cards, &[], true).as_deref(), Some("old-card"));
        // No new cards in this Step: explicit targets (including legacy ones) are untouched.
        assert_eq!(resolve_beat_target(Some("old-card"), &[], &[], true).as_deref(), Some("old-card"));
    }
}

#[cfg(test)]
mod file_history_cleanup_tests {
    use super::*;
    use serde_json::json;
    use std::collections::BTreeMap;

    #[tokio::test]
    async fn lab_is_not_a_stage_and_cannot_fall_back_to_canvas() {
        let tmp = std::env::temp_dir().join(format!("jj_lab_stage_{}", uuid::Uuid::new_v4()));
        let ctx = crate::test_ctx(&tmp, false);
        let args = json!({"stage":"lab","reason":"矩阵求逆交互演示"});
        assert!(matches!(open_teaching_stage(&args, &ctx).await,
            Err(ToolError::InvalidArgs(hint)) if hint.contains("lab_upsert")));
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn create_and_select_remove_legacy_and_outgoing_file_id_step_history_keys() {
        let tmp = std::env::temp_dir().join(format!("jj_stage_file_history_{}", uuid::Uuid::new_v4()));
        let ctx = crate::test_ctx(&tmp, false);
        let created_session = crate::dispatch_notebook::create_session(
            &json!({
                "title": "文件历史隔离",
                "initialPrompt": "围绕函数性质建立学习路径，整理图像变换与典型例题。",
                "autoOpen": false
            }),
            &ctx,
        ).await.expect("create empty session");
        assert!(matches!(created_session.ui_effect, Some(StudyUiEffect::SessionCreated { .. })));
        let old_id;
        {
            let mut doc = ctx.document.write().await;
            let sid = doc.sessions[0].id.clone();
            doc.active_session_id = Some(sid.clone());
            doc.stage_files = Some(Vec::new());
            doc.stage_file_active_ids = Some(BTreeMap::new());
            doc.stage_file_active_names = Some(BTreeMap::new());
            doc.sessions[0].active_stage = StageKind::Math;
            doc.sessions[0].teaching_mode = TeachingMode::MathStep;
            ensure_opened_stage_file(&mut doc, &sid, StageKind::Math);
            old_id = format!("sf-{sid}-math-primary");
            assert_eq!(doc.stage_file_active_ids.as_ref().unwrap()["math"], old_id);
            assert_eq!(doc.stage_file_active_names.as_ref().unwrap()["math"], "文件历史隔离.mathboard");
            doc.steps.clear();
            doc.math_board = Some(json!({
                "version": 1,
                "title": "文件历史隔离",
                "objects": [],
                "viewport": { "xMin": -6.0, "xMax": 6.0, "yMin": -4.0, "yMax": 4.0, "showGrid": true, "showAxes": true }
            }));
            doc.step_histories = Some(BTreeMap::from([
                ("math".to_string(), Vec::new()),
                (old_id.clone(), Vec::new()),
            ]));
        }
        let created = study_file_create(&json!({"title": "新主题文件历史"}), &ctx)
            .await.expect("create fresh stage file");
        assert!(created.content.contains("已为不同主题创建并切换到独立空白 `math` 文件"), "{}", created.content);
        let fresh_id = {
            let doc = ctx.document.read().await;
            let fresh = doc.stage_file_active_ids.as_ref().unwrap().get("math").unwrap().clone();
            assert_ne!(fresh, old_id);
            let histories = doc.step_histories.as_ref().expect("step histories preserved");
            assert!(!histories.contains_key("math"), "legacy kind alias must be consumed");
            assert!(!histories.contains_key(&old_id), "outgoing active file-id history must be consumed");
            fresh
        };
        {
            let mut doc = ctx.document.write().await;
            let histories = doc.step_histories.get_or_insert_with(Default::default);
            // Simulate older/rotated state that still has both aliases for
            // the file which is about to become inactive again.
            histories.insert("math".to_string(), Vec::new());
            histories.insert(fresh_id.clone(), Vec::new());
        }
        let selected = study_file_select(&json!({"fileId": old_id}), &ctx)
            .await.expect("select archived math file");
        assert!(matches!(selected.ui_effect, Some(StudyUiEffect::CanvasMutated { .. })), "{}", selected.content);
        let doc = ctx.document.read().await;
        assert_eq!(doc.stage_file_active_ids.as_ref().unwrap().get("math"), Some(&old_id));
        let histories = doc.step_histories.as_ref().expect("step histories preserved");
        assert!(!histories.contains_key("math"), "legacy kind alias must be consumed after select");
        assert!(!histories.contains_key(&fresh_id), "outgoing file-id history must be consumed after select");
        assert!(doc.stage_files.as_ref().unwrap().iter().any(|f| f.id == fresh_id));
        drop(doc);
        let _ = std::fs::remove_dir_all(tmp);
    }
}
