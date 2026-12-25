//! Mainline → teaching branch delegation.
//!
//! A mainline with several concrete teaching tasks stays the orchestrator and
//! hands each task to a fresh branch session. The emitted UI effect carries the
//! complete course arrangement plus exactly one task; the frontend creates the
//! branch and starts production when the learner opens it. A classroom with
//! existing branches delegates even a single new teaching task.

use super::{DispatchOutput, StudyToolContext, StudyUiEffect, ToolError};
use kernel_vault::{StageKind, TeachingMode};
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

fn target_from_args(raw: Option<&str>) -> Result<(StageKind, TeachingMode, &'static str), ToolError> {
    match raw.unwrap_or("none").trim() {
        "" | "none" | "general" => Ok((StageKind::None, TeachingMode::GeneralChat, "通用学习会话")),
        "canvas" => Ok((StageKind::Canvas, TeachingMode::CanvasStep, "自由画布")),
        "mindmap" => Ok((StageKind::Mindmap, TeachingMode::MindmapStep, "思维导图")),
        "slide" => Ok((StageKind::Slide, TeachingMode::SlideStep, "Slide 分镜")),
        "math" => Ok((StageKind::Math, TeachingMode::MathStep, "数学画板")),
        "flashcard" => Ok((StageKind::Flashcard, TeachingMode::FlashcardMode, "知识小卡")),
        "note" => Ok((StageKind::Note, TeachingMode::GeneralChat, "Markdown 笔记")),
        "exam" => Ok((StageKind::None, TeachingMode::ExamMode, "互动试题")),
        other => Err(ToolError::InvalidArgs(format!(
            "targetStage 不支持 `{other}`；可选 none/canvas/mindmap/slide/math/flashcard/note/exam"
        ))),
    }
}

fn compose_initial_prompt(
    course_arrangement: &str,
    task: &str,
    target_label: &str,
) -> String {
    format!(
        "【主线的支线教学任务】\n\n【课程安排】\n{course_arrangement}\n\n【本次具体教学任务（只做这一项）】\n{task}\n\n请在本支线会话中直接完成这项教学任务并制作可查看的成果（建议形态：{target_label}）。这是主线按课程安排分派给你的独立工作：不要再次创建或转交其他支线，不要把任务退回主线；缺少会阻塞制作的关键信息时再向用户提问，否则请直接制作并交付。"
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
    let requested_stage = args
        .get("targetStage")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|name| !name.is_empty());
    let target = target_from_args(requested_stage)?;
    let mut inferred_target = None;

    let mut skills = Vec::new();
    if let Some(raw) = args.get("skills") {
        let Some(items) = raw.as_array() else {
            return Err(ToolError::InvalidArgs("skills 必须是字符串数组".into()));
        };
        if items.len() > 2 {
            return Err(ToolError::InvalidArgs("skills 最多指定 2 个".into()));
        }
        let catalog = if items.is_empty() { Vec::new() } else { ctx.skills.read().await.list() };
        for item in items {
            let Some(skill) = item.as_str() else {
                return Err(ToolError::InvalidArgs("skills 必须全部是字符串".into()));
            };
            let skill = skill.trim();
            if skill.is_empty() {
                continue;
            }
            if skill.chars().count() > 64
                || !skill
                    .chars()
                    .all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_')
            {
                return Err(ToolError::InvalidArgs(format!(
                    "非法技能名 `{skill}`（仅允许 kebab-case 标识符）"
                )));
            }
            // Older calls sometimes put the stage in skills. A branch already
            // gets its mode skill on entry. Never forward a stage as an extra
            // or reinterpret a registered (including disabled) custom skill.
            let candidate = match catalog.iter().find(|meta| meta.name == skill) {
                Some(meta) if meta.model_invocable => {
                    if !skills.iter().any(|existing| existing == skill) {
                        skills.push(skill.to_string());
                    }
                    continue;
                }
                Some(_) => None,
                None => target_from_args(Some(skill)).ok(),
            };
            let Some(candidate) = candidate else {
                return Err(ToolError::InvalidArgs(format!(
                    "技能 `{skill}` 不存在或不可由模型调用。请省略 skills，用 targetStage 指定成果形态，支线会自动加载对应技能。"
                )));
            };
            if requested_stage.is_none() {
                if inferred_target.is_some_and(|previous| previous != candidate) {
                    return Err(ToolError::InvalidArgs(
                        "skills 中有多个舞台名，请用 targetStage 指定一个舞台并省略 skills。".into(),
                    ));
                }
                inferred_target = Some(candidate);
            }
        }
    }

    let (target_stage, teaching_mode, target_label) = inferred_target.unwrap_or(target);
    let slot = ctx.teaching_branches_this_turn.fetch_add(1, Ordering::SeqCst);
    if slot >= MAX_BRANCHES_PER_TURN {
        ctx.teaching_branches_this_turn.fetch_sub(1, Ordering::SeqCst);
        return Err(ToolError::ExecutionFailed(format!(
            "BRANCH_LIMIT_REACHED: 单次主线回合最多分派 {MAX_BRANCHES_PER_TURN} 项具体教学任务"
        )));
    }

    let session_id = format!("br-{}", &Uuid::new_v4().to_string()[..8]);
    let initial_prompt = compose_initial_prompt(&course_arrangement, &task, target_label);
    Ok(DispatchOutput::step(
        format!(
            "已把具体教学任务「{title}」交给新支线会话（ID: {session_id}，建议形态：{target_label}）。请告知用户任务已登记为待制作支线；用户点击进入该支线后才会开始制作。主线只在正文中简短说明分工，不要再在主线代做、拆成多个支线或在正文假装已产出成果。"
        ),
        Some(StudyUiEffect::TeachingBranchCreated {
            session_id,
            title,
            task,
            course_arrangement,
            initial_prompt,
            target_stage,
            teaching_mode,
            skills,
        }),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ToolEngine;
    use serde_json::json;
    use std::path::PathBuf;

    fn branch_test_ctx(prefetch: bool) -> StudyToolContext {
        let tmp: PathBuf = std::env::temp_dir().join(format!("jj_branch_test_{}", Uuid::new_v4()));
        let mut ctx = crate::test_ctx(&tmp, prefetch);
        let skills_root = tmp.join("skills");
        let skill_dir = skills_root.join("teach-canvas-step");
        std::fs::create_dir_all(&skill_dir).expect("create skill dir");
        std::fs::write(
            skill_dir.join("SKILL.md"),
            "---\nname: teach-canvas-step\ndescription: test\n---\n# body\n",
        )
        .expect("write skill");
        ctx.skills = std::sync::Arc::new(tokio::sync::RwLock::new(
            kernel_skills::SkillRegistry::new(None, vec![skills_root], None),
        ));
        ctx
    }

    #[tokio::test]
    async fn delegation_payload_carries_full_course_plan_and_exactly_one_task() {
        let ctx = branch_test_ctx(false);
        let out = delegate_teaching_task(
            &json!({
                "title": "函数单调性互动画布",
                "courseArrangement": "课程共三次：第一次函数概念，第二次单调性，第三次应用。",
                "task": "制作单调性互动画布：用两个可调参数展示递增与递减。",
                "targetStage": "canvas",
                "skills": ["teach-canvas-step"]
            }),
            &ctx,
        )
        .await
        .expect("delegation succeeds");
        assert!(out.content.contains("新支线会话"));
        let Some(StudyUiEffect::TeachingBranchCreated {
            session_id,
            title,
            task,
            course_arrangement,
            initial_prompt,
            target_stage,
            teaching_mode,
            skills,
        }) = out.ui_effect
        else {
            panic!("expected TeachingBranchCreated effect");
        };
        assert!(session_id.starts_with("br-"));
        assert_eq!(title, "函数单调性互动画布");
        assert_eq!(task, "制作单调性互动画布：用两个可调参数展示递增与递减。");
        assert_eq!(course_arrangement, "课程共三次：第一次函数概念，第二次单调性，第三次应用。");
        assert_eq!(target_stage, StageKind::Canvas);
        assert_eq!(teaching_mode, TeachingMode::CanvasStep);
        assert_eq!(skills, vec!["teach-canvas-step"]);
        assert!(initial_prompt.contains("【课程安排】"));
        assert!(initial_prompt.contains(&course_arrangement));
        assert!(initial_prompt.contains("【本次具体教学任务（只做这一项）】"));
        assert!(initial_prompt.contains(&task));
        assert!(initial_prompt.contains("不要再次创建或转交其他支线"));
        assert_eq!(ctx.teaching_branches_this_turn.load(Ordering::SeqCst), 1);
    }

    #[tokio::test]
    async fn delegation_accepts_stage_names_without_requesting_extra_skills() {
        let ctx = branch_test_ctx(false);
        for stage in ["mindmap", "canvas", "slide", "math", "flashcard", "note", "exam"] {
            let (expected_stage, expected_mode, label) = target_from_args(Some(stage)).unwrap();
            let out = delegate_teaching_task(
                &json!({
                    "title": "第一章", "courseArrangement": "第一章复习", "task": "梳理知识点",
                    "targetStage": stage, "skills": [stage, stage]
                }),
                &ctx,
            ).await.expect("stage names are redundant, even without a matching skill");
            let Some(StudyUiEffect::TeachingBranchCreated {
                target_stage, teaching_mode, skills, initial_prompt, ..
            }) = out.ui_effect else { panic!("expected one queued branch") };
            assert_eq!((target_stage, teaching_mode), (expected_stage, expected_mode));
            assert!(initial_prompt.contains(label));
            assert!(skills.is_empty());
        }
        assert_eq!(ctx.teaching_branches_this_turn.load(Ordering::SeqCst), 7);
    }

    #[tokio::test]
    async fn delegation_infers_only_an_unambiguous_stage_and_preserves_registered_extras() {
        let ctx = branch_test_ctx(false);
        let mut args = json!({
            "title": "第一章", "courseArrangement": "复习", "task": "梳理知识点",
            "skills": [" mindmap ", "teach-canvas-step"]
        });
        let out = delegate_teaching_task(&args, &ctx).await.unwrap();
        let Some(StudyUiEffect::TeachingBranchCreated {
            target_stage, teaching_mode, skills, initial_prompt, ..
        }) = out.ui_effect else { panic!("missing inferred branch") };
        assert_eq!((target_stage, teaching_mode), (StageKind::Mindmap, TeachingMode::MindmapStep));
        assert!(initial_prompt.contains("思维导图"));
        assert_eq!(skills, ["teach-canvas-step"]);

        args["skills"] = json!(["mindmap", "canvas"]);
        assert!(delegate_teaching_task(&args, &ctx).await.is_err());
        args["targetStage"] = json!("slide");
        let out = delegate_teaching_task(&args, &ctx).await.unwrap();
        assert!(matches!(out.ui_effect, Some(StudyUiEffect::TeachingBranchCreated {
            target_stage: StageKind::Slide, teaching_mode: TeachingMode::SlideStep, skills, ..
        }) if skills.is_empty()));
        assert_eq!(ctx.teaching_branches_this_turn.load(Ordering::SeqCst), 2);
    }

    #[tokio::test]
    async fn registered_skill_names_take_precedence_over_stage_fallback() {
        let ctx = branch_test_ctx(false);
        let root = ctx.workspace_root.join("skills");
        for (name, disabled) in [("mindmap", true), ("slide", false)] {
            std::fs::write(
                root.join(format!("{name}.md")),
                format!("---\nname: {name}\ndescription: test\ndisable-model-invocation: {disabled}\n---\n# body\n"),
            ).unwrap();
        }
        let mut args = json!({
            "title": "第一章", "courseArrangement": "复习", "task": "梳理知识点",
            "targetStage": "mindmap", "skills": ["mindmap"]
        });
        let error = delegate_teaching_task(&args, &ctx).await.err().unwrap().to_string();
        assert!(error.contains("省略 skills") && error.contains("targetStage"));
        assert_eq!(ctx.teaching_branches_this_turn.load(Ordering::SeqCst), 0);
        args["skills"] = json!(["slide", "slide"]);
        let out = delegate_teaching_task(&args, &ctx).await.unwrap();
        assert!(matches!(out.ui_effect, Some(StudyUiEffect::TeachingBranchCreated {
            target_stage: StageKind::Mindmap, skills, ..
        }) if skills == ["slide"]));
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
            json!({ "title": "标题", "courseArrangement": "安排", "task": "任务", "targetStage": "unknown" }),
            json!({ "title": "标题", "courseArrangement": "安排", "task": "任务", "skills": ["a", "b", "c"] }),
            json!({ "title": "标题", "courseArrangement": "安排", "task": "任务", "skills": ["nonexistent-skill"] }),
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
