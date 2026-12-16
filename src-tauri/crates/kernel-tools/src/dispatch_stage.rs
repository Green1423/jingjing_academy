//! Stage presentation, step commit and learner handover tools.

use super::dispatch_ask_user::parse_ask_user_questions;
use super::{DispatchOutput, StudyToolContext, StudyUiEffect, ToolError};
use crate::args::req_str;
use chrono::Utc;
use kernel_vault::*;
use serde_json::Value;
use std::sync::atomic::Ordering;

pub(super) async fn open_teaching_stage(
    args: &Value,
    _ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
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
        _ => StageKind::Canvas,
    };
    let next_hint = match stage {
        StageKind::Slide => "请进入备课阶段：先用 slide_create_deck 完成整套多页高质感 PPT，并为每一页写入 frames[].notes 完整口播讲稿（每页 120~260 字，缺失用 slide_set_frame_notes 补齐）；用户点击「开始讲解」前不要调用 stage_point_and_say / commit_step，收到开始指令后再从第 1 页起逐页讲解。",
        StageKind::Math => "请使用数学画板工具：先调用 mathboard_read 查看当前对象与 id，再用 mathboard_upsert 按 id 小步新增/更新对象（每步 1~2 个，整体重画才传 replace:true），需要时用 mathboard_remove 删除；然后调用 stage_point_and_say 讲清这一步的几何关系（targetCardId 可指向刚改动的对象 id），最后调用 commit_step 暂停。不要调用画布/脚本类工具。",
        StageKind::Exam => "请调用 exam_create_paper 将试卷收入本笔记本「试题集」，然后回到对话或让学生到左侧「试题集」作答；试卷不占用讲解舞台。",
        StageKind::Flashcard => "请调用 flashcard_create_deck 一次性生成完整知识小卡组（含音标、SVG配图、干扰项与复习计划）。",
        _ => "现在请严格只新建 1 张核心卡片（或 1~2 个导图节点），调用 stage_point_and_say 输出 120~260 字充实纯讲解口播，最后调用 commit_step。",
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

pub(super) async fn stage_point_and_say(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let pose = parse_pose(args.get("pose").and_then(|v| v.as_str()).unwrap_or("explaining"));
    let bubble = req_str(args, "bubble")?;
    let target_card_id = args
        .get("targetCardId")
        .and_then(|v| v.as_str())
        .map(String::from);
    {
        let mut focus = ctx.current_focus.write().await;
        focus.target_card_id = target_card_id.clone();
        focus.pose = pose;
        focus.bubble = Some(bubble.clone());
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

pub(super) async fn commit_step(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let summary = req_str(args, "summary")?;
    let is_final = args
        .get("isFinal")
        .or_else(|| args.get("completed"))
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let next_suggestions: Vec<String> = args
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

    let mut focus = ctx.current_focus.write().await;
    if let Some(tid) = args.get("targetCardId").and_then(|v| v.as_str()) {
        focus.target_card_id = Some(tid.to_string());
    }
    let incoming_bubble = args
        .get("bubble")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty());

    // Guardrail for final step: prevent `commit_step(isFinal: true)` from terminating
    // the lesson BEFORE any spoken narration was given to the learner!
    let has_existing_narration = focus
        .bubble
        .as_deref()
        .map(|s| !s.trim().is_empty() && !is_meta_chatter(s))
        .unwrap_or(false);
    let has_incoming_narration = incoming_bubble
        .map(|s| !is_meta_chatter(s) && s.chars().count() >= 10)
        .unwrap_or(false);
    if is_final
        && !has_existing_narration
        && !has_incoming_narration
        && summary.chars().count() < 28
    {
        drop(focus);
        return Ok(DispatchOutput::step(
            "【最后一步讲解护栏】你尚未给出最后一步的口语化讲解，直接结课会导致小鲸鱼气泡空白！请先调用 `stage_point_and_say(bubble=...)` 写一段充实的收尾讲解与核心回顾（至少 2~3 句话），然后再调用 `commit_step(isFinal=true)` 正式结课。",
            None,
        ));
    }

    if let Some(b) = incoming_bubble {
        // Preserve rich teaching narration from `stage_point_and_say` in THIS turn —
        // never let a short or meta-chatter `commit_step.bubble` overwrite a richer explanation!
        let keep_existing = focus
            .bubble
            .as_deref()
            .map(|existing| {
                let existing_len = existing.chars().count();
                let next_len = b.chars().count();
                existing_len > next_len + 12 || is_meta_chatter(b)
            })
            .unwrap_or(false);
        if !keep_existing {
            focus.bubble = Some(b.to_string());
        }
    } else if !has_existing_narration && !summary.trim().is_empty() {
        focus.bubble = Some(summary.clone());
    }
    if let Some(p) = args.get("pose").and_then(|v| v.as_str()) {
        focus.pose = parse_pose(p);
    } else if is_final {
        focus.pose = CompanionPose::Celebrating;
    }
    focus.handover = false;
    ctx.cards_inserted_this_step.store(0, Ordering::SeqCst);
    ctx.nodes_inserted_this_step.store(0, Ordering::SeqCst);

    let mut doc = ctx.document.write().await;
    let step_index = (doc.steps.len() as u32) + 1;
    let snapshot = StepSnapshot {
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
    };
    doc.steps.push(snapshot.clone());
    let content = if is_final {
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

pub(super) async fn handover_control(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let summary = req_str(args, "summary")?;
    let prompt = args
        .get("prompt")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from)
        .unwrap_or_else(|| summary.clone());
    let title = args
        .get("title")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from);
    let target_card_id = args
        .get("targetCardId")
        .and_then(|v| v.as_str())
        .map(String::from);
    let questions = parse_ask_user_questions(args.get("questions"));

    let mut focus = ctx.current_focus.write().await;
    focus.target_card_id = target_card_id.clone();
    focus.pose = CompanionPose::Handover;
    focus.bubble = Some(prompt.clone());
    focus.handover = true;

    let mut doc = ctx.document.write().await;
    let step_index = (doc.steps.len() as u32) + 1;
    let snapshot = StepSnapshot {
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
    };
    doc.steps.push(snapshot);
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

fn is_meta_chatter(text: &str) -> bool {
    let t = text.trim();
    t.starts_with("Step ")
        || t.contains("已提交")
        || t.contains("等待用户点击")
        || t.contains("请点击下一步")
        || t.contains("已为你创建卡片")
        || t.contains("已更新画布卡片")
        || t.contains("已拉起")
}
