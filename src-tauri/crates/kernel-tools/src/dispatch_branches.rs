//! Mainline → teaching branch delegation.
//!
//! A mainline with several concrete teaching tasks stays the orchestrator and
//! hands each task to a fresh branch session. The emitted UI effect carries the
//! complete course arrangement plus exactly one task; the frontend creates the
//! branch and starts production when the learner opens it. A classroom with
//! existing branches delegates even a single new teaching task.

use super::{DispatchOutput, StudyToolContext, StudyUiEffect, ToolError};
use serde_json::Value;
use std::sync::atomic::Ordering;
use uuid::Uuid;

const MAX_BRANCHES_PER_TURN: usize = 8;
const MAX_TITLE_CHARS: usize = 80;
const MAX_TASK_CHARS: usize = 4_000;
const MAX_PLAN_CHARS: usize = 12_000;

fn bounded_text(
    value: &str,
    field: &str,
    max_chars: usize,
) -> Result<String, ToolError> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Err(ToolError::InvalidArgs(format!("{field} 不能为空")));
    }
    if trimmed.chars().count() > max_chars {
        return Err(ToolError::InvalidArgs(format!(
            "{field} 过长（最多 {max_chars} 字符）"
        )));
    }
    Ok(trimmed.to_string())
}

fn first_bounded(
    args: &Value,
    keys: &[&str],
    field: &str,
    max_chars: usize,
) -> Result<String, ToolError> {
    for key in keys {
        if let Some(text) = args.get(*key).and_then(Value::as_str) {
            return bounded_text(text, field, max_chars);
        }
    }
    Err(ToolError::InvalidArgs(format!("缺少必填字段 {field}")))
}

fn compose_initial_prompt(course_arrangement: &str, task: &str) -> String {
    format!(
        "【主线的支线教学任务】\n\n【课程安排】\n{course_arrangement}\n\n【本次具体教学任务（只做这一项）】\n{task}\n\n请在本支线直接完成这项任务，按交付要求选择工具。不要再次创建或转交支线，不要把任务退回主线。"
    )
}

pub(super) async fn delegate_teaching_task(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    if ctx.prefetch {
        return Err(ToolError::ExecutionFailed(
            "PREFETCH_BLOCKED: 预取草稿不能创建教学支线".into(),
        ));
    }
    if ctx.origin_is_branch {
        return Err(ToolError::ExecutionFailed(
            "BRANCH_CANNOT_DELEGATE: 当前已是独立分支，只能在当前会话完成分派的任务，不能再次创建支线。".into(),
        ));
    }
    let title = first_bounded(args, &["title"], "title", MAX_TITLE_CHARS)?;
    let task = first_bounded(args, &["task"], "task", MAX_TASK_CHARS)?;
    let course_arrangement = first_bounded(
        args,
        &["courseArrangement", "coursePlan", "arrangement"],
        "courseArrangement",
        MAX_PLAN_CHARS,
    )?;
    // Old model calls may still include stage or skill hints. Only the task
    // text reaches the new classroom, which chooses its own tools on entry.
    let slot = ctx.teaching_branches_this_turn.fetch_add(1, Ordering::SeqCst);
    if slot >= MAX_BRANCHES_PER_TURN {
        ctx.teaching_branches_this_turn.fetch_sub(1, Ordering::SeqCst);
        return Err(ToolError::ExecutionFailed(format!(
            "BRANCH_LIMIT_REACHED: 单次主线回合最多分派 {MAX_BRANCHES_PER_TURN} 项具体教学任务"
        )));
    }

    let session_id = format!("br-{}", &Uuid::new_v4().to_string()[..8]);
    let initial_prompt = compose_initial_prompt(&course_arrangement, &task);
    Ok(DispatchOutput::step(
        format!(
            "已登记待制作支线「{title}」（ID: {session_id}），支持点击进入或后台并行制作。请简要说明分工，不要在主线代做或声称已交付。"
        ),
        Some(StudyUiEffect::TeachingBranchCreated {
            session_id,
            title,
            task,
            course_arrangement,
            initial_prompt,
        }),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ToolEngine;
    use kernel_vault::TeachingMode;
    use serde_json::json;

    fn branch_test_ctx(prefetch: bool) -> StudyToolContext {
        let tmp = std::env::temp_dir().join(format!("jj_branch_test_{}", Uuid::new_v4()));
        crate::test_ctx(&tmp, prefetch)
    }

    #[test]
    fn new_classroom_and_delegation_schemas_only_describe_tasks() {
        let schemas = ToolEngine::default().schemas();
        for (name, expected) in [
            ("delegate_teaching_task", ["title", "courseArrangement", "task"]),
            ("notebook_create_session", ["title", "initialPrompt", "autoOpen"]),
        ] {
            let schema = schemas.iter().find(|s| s.name == name).unwrap();
            let fields = schema.parameters["properties"].as_object().unwrap();
            assert_eq!(fields.len(), expected.len(), "{name}");
            assert!(expected.iter().all(|key| fields.contains_key(*key)));
            assert_eq!(schema.parameters["additionalProperties"], false);
            assert!(schema.description.contains("交互实验室"));
        }
    }

    #[tokio::test]
    async fn delegation_only_passes_the_plan_and_task_even_for_old_stage_arguments() {
        let ctx = branch_test_ctx(false);
        let plan = "第一章复习，结合资料 sourceId=mat1";
        let task = "在交互实验室制作可以逐步点击的矩阵求逆演示。";
        let mut args = json!({"title": "矩阵求逆", "courseArrangement": plan, "task": task});
        for legacy in [false, true] {
            if legacy {
                args["targetStage"] = json!("canvas");
                args["skills"] = json!(["mindmap", "teach-canvas-step"]);
            }
            let out = delegate_teaching_task(&args, &ctx).await.unwrap();
            let Some(StudyUiEffect::TeachingBranchCreated {
                session_id, title, task: actual_task, course_arrangement, initial_prompt,
            }) = out.ui_effect else { panic!("missing queued branch") };
            assert!(session_id.starts_with("br-"));
            assert_eq!(title, "矩阵求逆");
            assert_eq!(actual_task, task);
            assert_eq!(course_arrangement, plan);
            assert!(initial_prompt.contains(plan) && initial_prompt.contains(task));
            assert!(initial_prompt.contains("不要再次创建"));
            for text in [&initial_prompt, &out.content] {
                assert!(!text.contains("建议形态") && !text.contains("自由画布"));
            }
        }
        assert_eq!(ctx.teaching_branches_this_turn.load(Ordering::SeqCst), 2);
    }

    #[tokio::test]
    async fn delegation_rejects_missing_or_oversized_fields_without_consuming_slots() {
        let ctx = branch_test_ctx(false);
        for args in [
            json!({ "courseArrangement": "安排", "task": "任务" }),
            json!({ "title": "标题", "task": "任务" }),
            json!({ "title": "标题", "courseArrangement": "安排" }),
            json!({ "title": "标题", "courseArrangement": "  ", "task": "任务" }),
            json!({ "title": "标题", "courseArrangement": "安排", "task": "x".repeat(MAX_TASK_CHARS + 1) }),
        ] {
            assert!(delegate_teaching_task(&args, &ctx).await.is_err(), "must reject {args}");
        }
        assert_eq!(ctx.teaching_branches_this_turn.load(Ordering::SeqCst), 0);
    }

    #[tokio::test]
    async fn branches_and_speculative_prefetch_cannot_delegate() {
        let mut ctx = branch_test_ctx(true);
        let args = json!({ "title": "标题", "courseArrangement": "安排", "task": "任务" });
        let prefetch = delegate_teaching_task(&args, &ctx)
            .await
            .err()
            .expect("prefetch must be rejected")
            .to_string();
        assert!(prefetch.contains("PREFETCH_BLOCKED"));
        ctx.prefetch = false;
        ctx.origin_is_branch = true;
        let nested = delegate_teaching_task(&args, &ctx)
            .await
            .err()
            .expect("nested branch must be rejected")
            .to_string();
        assert!(nested.contains("BRANCH_CANNOT_DELEGATE"));
        assert_eq!(ctx.teaching_branches_this_turn.load(Ordering::SeqCst), 0);
    }

    #[tokio::test]
    async fn one_turn_delegation_is_bounded() {
        let ctx = branch_test_ctx(false);
        for index in 0..MAX_BRANCHES_PER_TURN {
            let args = json!({
                "title": format!("支线任务 {}", index + 1),
                "courseArrangement": "单元课程安排",
                "task": format!("完成第 {} 个独立作品", index + 1)
            });
            let out = delegate_teaching_task(&args, &ctx).await.expect("within bound");
            assert!(matches!(out.ui_effect, Some(StudyUiEffect::TeachingBranchCreated { .. })));
        }
        let rejected = delegate_teaching_task(
            &json!({ "title": "超限", "courseArrangement": "安排", "task": "任务" }),
            &ctx,
        )
        .await
        .err()
        .expect("ninth delegation must be rejected")
        .to_string();
        assert!(rejected.contains("BRANCH_LIMIT_REACHED"));
        assert_eq!(
            ctx.teaching_branches_this_turn.load(Ordering::SeqCst),
            MAX_BRANCHES_PER_TURN
        );
    }

    #[test]
    fn every_learning_mode_can_delegate_but_concierge_cannot() {
        let engine = ToolEngine::default();
        for mode in [
            TeachingMode::GeneralChat,
            TeachingMode::CanvasStep,
            TeachingMode::MindmapStep,
            TeachingMode::SlideStep,
            TeachingMode::MathStep,
            TeachingMode::SocraticDrill,
            TeachingMode::PaperReading,
            TeachingMode::ExamMode,
            TeachingMode::FlashcardMode,
        ] {
            assert!(mode.allowed_tools().contains(&"delegate_teaching_task"), "{mode:?}");
            assert!(engine.schemas_for_mode(mode).iter().any(|s| s.name == "delegate_teaching_task"), "{mode:?}");
        }
        assert!(!TeachingMode::Concierge.allowed_tools().contains(&"delegate_teaching_task"));
        assert!(!engine
            .schemas_for_mode(TeachingMode::Concierge)
            .iter()
            .any(|s| s.name == "delegate_teaching_task"));
    }
}
