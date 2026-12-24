//! Notebook overview and learning-session lifecycle tools.

use super::{DispatchOutput, StudyToolContext, StudyUiEffect, ToolError};
use crate::args::req_str;
use chrono::Utc;
use kernel_vault::*;
use serde_json::Value;
use std::collections::BTreeMap;
use uuid::Uuid;

pub(super) async fn update_overview(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    if let Some(arr) = args.get("focusLessons").and_then(|v| v.as_array()) {
        for item in arr {
            let prompt = item.get("prompt").and_then(|v| v.as_str()).map(str::trim);
            validate_directive("focusLessons.prompt", prompt)?;
        }
    }
    let mut doc = ctx.document.write().await;
    if let Some(new_title) = args.get("title").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) {
        doc.title = new_title.to_string();
    }
    if let Some(arr) = args.get("topics").and_then(|v| v.as_array()) {
        let mut parsed = Vec::new();
        for (idx, item) in arr.iter().enumerate() {
            let Some(title) = item.get("title").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) else {
                continue;
            };
            let id = item
                .get("id")
                .and_then(|v| v.as_str())
                .map(String::from)
                .unwrap_or_else(|| format!("topic-{}", idx + 1));
            let total = item.get("total").and_then(|v| v.as_u64()).unwrap_or(3).max(1) as u32;
            let completed = item.get("completed").and_then(|v| v.as_u64()).unwrap_or(0).min(total as u64) as u32;
            let status = item
                .get("status")
                .and_then(|v| v.as_str())
                .filter(|s| matches!(*s, "strong" | "needs-work" | "not-started"))
                .unwrap_or("not-started")
                .to_string();
            parsed.push(TopicProgress {
                id,
                title: title.to_string(),
                completed,
                total,
                status,
            });
        }
        doc.topics = parsed;
    }
    if let Some(arr) = args.get("focusLessons").and_then(|v| v.as_array()) {
        let mut parsed = Vec::new();
        for (idx, item) in arr.iter().enumerate() {
            let Some(title) = item.get("title").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) else {
                continue;
            };
            let category = item
                .get("category")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or(doc.title.as_str())
                .to_string();
            let prompt = item
                .get("prompt")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(String::from)
                .unwrap_or_else(|| format!("请围绕「{title}」带我一步步学习。"));
            let id = item
                .get("id")
                .and_then(|v| v.as_str())
                .map(String::from)
                .unwrap_or_else(|| format!("lesson-{}", idx + 1));
            parsed.push(FocusLesson {
                id,
                category,
                title: title.to_string(),
                prompt,
            });
        }
        doc.focus_lessons = parsed;
    }
    doc.revision += 1;
    let snapshot_doc = doc.clone();
    Ok(DispatchOutput::step(
        format!(
            "已更新笔记本首页（进度模块 {} 项，重点课程 {} 门）",
            snapshot_doc.topics.len(),
            snapshot_doc.focus_lessons.len()
        ),
        Some(StudyUiEffect::CanvasMutated {
            document: snapshot_doc,
            focus_target_id: None,
        }),
    ))
}

/// 教务处下发的指令只描述学习目标和交付范围，不替会话讲师编排
/// “先讲xx、再讲xx、最后讲xx”式授课顺序。确定性拒绝可保证即使模型
/// 忽略提示词、自行写出台词式指令，也不会写入会话或自动发送。
pub(super) fn directive_prescribes_lecture_order(text: &str) -> bool {
    const BANNED: &[&str] = &[
        "先讲",
        "再讲",
        "接着讲",
        "最后讲",
        "先介绍",
        "再介绍",
        "最后介绍",
        "先讲解",
        "再讲解",
        "最后讲解",
        "先讲授",
        "再讲授",
        "最后讲授",
    ];
    BANNED.iter().any(|needle| text.contains(needle))
}

pub(super) fn validate_directive(label: &str, text: Option<&str>) -> Result<(), ToolError> {
    if text.is_some_and(directive_prescribes_lecture_order) {
        return Err(ToolError::ExecutionFailed(format!(
            "【学习指令护栏】{label} 只需说明主题、范围、学习/转化目标、要求与资料，不得预写「先讲xx/再讲xx/最后讲xx」式讲授顺序或开场白。请改写成中性的任务目标后重试；本次未创建或修改任何会话。"
        )));
    }
    Ok(())
}

#[cfg(test)]
mod directive_guard_tests {
    use super::{directive_prescribes_lecture_order, validate_directive};

    #[test]
    fn rejects_prescribed_lecture_openers_and_sequences() {
        for text in [
            "先讲极限的定义，再讲连续性",
            "请先讲解特征值，再介绍几何意义",
            "先介绍牛顿定律，最后讲授例题",
            "先讲xx",
        ] {
            assert!(
                directive_prescribes_lecture_order(text),
                "must reject scripted directive: {text}"
            );
            let err = validate_directive("initialPrompt", Some(text))
                .expect_err("scripted directive must be rejected");
            assert!(err.to_string().contains("先讲xx"));
            assert!(err.to_string().contains("未创建或修改任何会话"));
        }
    }

    #[test]
    fn accepts_goal_oriented_directives_without_lecture_script() {
        for text in [
            "学习极限与连续性，结合教材例题理解定义，并能判断常见函数的连续性。",
            "复习上一节内容，聚焦特征值的几何意义；准备两页幻灯片梳理方法。",
            "围绕上传的讲义整理知识卡，标出仍不理解的概念，由讲师按教学模式展开。",
        ] {
            assert!(!directive_prescribes_lecture_order(text));
            assert!(validate_directive("initialPrompt", Some(text)).is_ok());
        }
        assert!(validate_directive("followUpPrompt", None).is_ok());
    }
}

#[cfg(test)]
mod session_registry_tests {
    use super::*;
    use serde_json::json;

    #[tokio::test]
    async fn created_math_session_has_primary_file_registered_so_create_and_select_are_not_blocked() {
        let tmp = std::env::temp_dir().join(format!("jj_create_session_registry_{}", Uuid::new_v4()));
        let ctx = crate::test_ctx(&tmp, false);
        let title = "解析几何专项";
        let out = create_session(
            &json!({
                "title": title,
                "initialPrompt": "围绕解析几何建立学习路径，梳理坐标法与几何意义并完成针对性练习。",
                "targetStage": "math",
                "autoOpen": false
            }),
            &ctx,
        )
        .await
        .expect("create_session should succeed");
        assert!(matches!(out.ui_effect, Some(StudyUiEffect::SessionCreated { .. })));
        let (sid, ids, names, stage) = {
            let doc = ctx.document.read().await;
            let sess = doc.sessions.iter().find(|s| s.title == title).expect("new session inserted");
            (
                sess.id.clone(),
                sess.stage_data.as_ref().and_then(|s| s.stage_file_active_ids.clone()),
                sess.stage_data.as_ref().and_then(|s| s.stage_file_active_names.clone()),
                sess.active_stage,
            )
        };
        assert_eq!(stage, StageKind::Math);
        let expected_id = format!("sf-{sid}-math-primary");
        let expected_name = format!("{title}.mathboard");
        assert_eq!(ids.as_ref().and_then(|m| m.get("math")).map(String::as_str), Some(expected_id.as_str()));
        assert_eq!(names.as_ref().and_then(|m| m.get("math")).map(String::as_str), Some(expected_name.as_str()));

        // Opening a session mirrors its registry into the live working copy.
        // Immediately creating another topic must not hit "缺少 id 注册".
        {
            let mut doc = ctx.document.write().await;
            doc.active_session_id = Some(sid);
            doc.stage_files = Some(Vec::new());
            doc.stage_file_active_ids = ids;
            doc.stage_file_active_names = names;
            doc.steps.clear();
        }
        let created = crate::dispatch_stage::study_file_create(&json!({"title": "导数切线专题"}), &ctx)
            .await
            .expect("study_file_create should return a dispatch result");
        assert!(
            created.content.contains("已为不同主题创建并切换到独立空白 `math` 文件"),
            "{}",
            created.content
        );
        assert!(!created.content.contains("缺少 id 注册"), "{}", created.content);
        let doc = ctx.document.read().await;
        assert_ne!(doc.stage_file_active_ids.as_ref().and_then(|m| m.get("math")), Some(&expected_id));
        assert_eq!(doc.stage_files.as_ref().map(Vec::len), Some(1));
        drop(doc);
        let _ = std::fs::remove_dir_all(tmp);
    }
}

pub(super) async fn create_session(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let title = req_str(args, "title")?;
    let initial_prompt = args
        .get("initialPrompt")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from)
        .ok_or_else(|| {
            ToolError::ExecutionFailed(
                "【新会话提示词必填】notebook_create_session 必须由你新写 initialPrompt（交给新会话讲师的独立任务说明），不要留空或省略。请围绕用户本次目标写明要学习/转化什么、范围、交付要求与资料 sourceId，不要原样照抄用户发给教务处的整句，也不要编排「先讲xx/再讲xx」式步骤。请补齐后重试；本次未创建会话。".into(),
            )
        })?;
    validate_directive("initialPrompt", Some(initial_prompt.as_str()))?;
    let target_stage_raw = args
        .get("targetStage")
        .and_then(|v| v.as_str())
        .unwrap_or("none");
    let (target_stage, teaching_mode) = match target_stage_raw {
        "canvas" => (StageKind::Canvas, TeachingMode::CanvasStep),
        "mindmap" => (StageKind::Mindmap, TeachingMode::MindmapStep),
        "slide" => (StageKind::Slide, TeachingMode::SlideStep),
        "math" => (StageKind::Math, TeachingMode::MathStep),
        // Exam authoring no longer occupies the teaching stage: keep the exam tools
        // enabled through ExamMode while leaving active_stage at None.
        "exam" => (StageKind::None, TeachingMode::ExamMode),
        "flashcard" => (StageKind::Flashcard, TeachingMode::FlashcardMode),
        "socratic" => (StageKind::Canvas, TeachingMode::SocraticDrill),
        _ => (StageKind::None, TeachingMode::GeneralChat),
    };
    let skills: Vec<String> = args
        .get("skills")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|x| x.as_str().map(|s| s.trim().to_string()))
                .filter(|s| !s.is_empty())
                .take(2)
                .collect()
        })
        .unwrap_or_default();
    let auto_open = args
        .get("autoOpen")
        .and_then(|v| v.as_bool())
        .unwrap_or(true);
    let session_id = format!("sess-{}", &Uuid::new_v4().to_string()[..8]);
    {
        let mut doc = ctx.document.write().await;
        let welcome_mindmap = MindmapDoc {
            id: format!("mm-{session_id}"),
            title: title.clone(),
            root: MindmapNode {
                id: "mm-root".into(),
                text: title.clone(),
                note: Some("核心主题根节点".into()),
                mastery: Some(DigestionState::AiDraft),
                collapsed: false,
                image_url: None,
                children: vec![],
            },
        };
        let welcome_slide = SlideDeck {
            theme: None,
            id: format!("sl-{session_id}"),
            title: format!("{title} · 演示文稿"),
            frames: vec![SlideFrame {
                hidden: false,
                animations: None,
                transition: None,
                id: "frame-1".into(),
                title: title.clone(),
                blocks: vec![],
                notes: None,
            }],
        };
        // A newly created teaching session starts with one legacy active file
        // for its chosen stage. Initialize the same canonical registry that
        // ensureStageFileRegistry gives frontend-created sessions; leaving
        // these as None (or an empty map with no active id) makes an immediate
        // study_file_select / study_file_create fail with "缺少 id 注册".
        let registry_key = target_stage.step_history_key();
        let safe_title = super::dispatch_stage::clean_stage_file_base(&title, "学习文件");
        let primary_id = registry_key.map(|key| format!("sf-{session_id}-{key}-primary"));
        let primary_name = match target_stage {
            StageKind::Canvas => Some(format!("{safe_title}.canvas")),
            StageKind::Mindmap => Some(format!("{safe_title}.mindmap")),
            StageKind::Math => Some(format!("{safe_title}.mathboard")),
            StageKind::Slide => Some(format!("{safe_title} · 演示文稿.slides")),
            StageKind::Flashcard => Some(format!("{safe_title}.flashcards")),
            _ => None,
        };
        let active_ids: BTreeMap<String, String> = registry_key
            .zip(primary_id.clone())
            .map(|(key, id)| [(key.to_string(), id)])
            .into_iter()
            .flatten()
            .collect();
        let active_names: BTreeMap<String, String> = registry_key
            .zip(primary_name)
            .map(|(key, name)| [(key.to_string(), name)])
            .into_iter()
            .flatten()
            .collect();
        doc.sessions.insert(
            0,
            StudySession {
                id: session_id.clone(),
                title: title.clone(),
                teaching_mode,
                active_stage: target_stage,
                messages: vec![],
                stage_data: Some(SessionStageData {
                    cards: vec![],
                    edges: vec![],
                    mindmap: welcome_mindmap,
                    slide_deck: welcome_slide,
                    exam_paper: None,
                    flashcard_deck: None,
                    notes: vec![],
                    active_note_id: None,
                    steps: vec![],
                    step_histories: Some(Default::default()),
                    stage_files: None,
                    stage_file_active_ids: Some(active_ids),
                    stage_file_active_names: Some(active_names),
                    branches: vec![],
                    pin_tags: vec![],
                    ink_strokes: vec![],
                    math_board: None,
                }),
                view_state: None,
                updated_at: Utc::now(),
            },
        );
        doc.revision += 1;
    }
    Ok(DispatchOutput::step(
        format!(
            "已新建定向学习会话「{title}」（ID: {session_id}，舞台：{target_stage_raw}，已仅按需注入对应 Skill/Tool）{}",
            if auto_open { "，正在为你跳转开讲。" } else { "，已加入学习会话列表。" }
        ),
        Some(StudyUiEffect::SessionCreated {
            session_id,
            title,
            initial_prompt: Some(initial_prompt),
            target_stage,
            teaching_mode,
            skills,
            auto_open,
        }),
    ))
}

pub(super) async fn resume_session(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let query = req_str(args, "sessionId")?;
    let follow_up_prompt = args
        .get("followUpPrompt")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from)
        .ok_or_else(|| {
            ToolError::InvalidArgs(
                "MISSING_FOLLOW_UP_PROMPT: 续学已有会话必须提供非空的 `followUpPrompt`；请写清本次希望该会话继续推进的学习目标或任务，不要留空。".into(),
            )
        })?;
    validate_directive("followUpPrompt", Some(follow_up_prompt.as_str()))?;
    let target_stage = args.get("targetStage").and_then(|v| v.as_str()).map(|s| match s {
        "canvas" | "socratic" => StageKind::Canvas,
        "mindmap" => StageKind::Mindmap,
        "slide" => StageKind::Slide,
        "math" => StageKind::Math,
        "note" => StageKind::Note,
        "flashcard" => StageKind::Flashcard,
        _ => StageKind::None,
    });
    let mut skills: Vec<String> = Vec::new();
    if let Some(arr) = args.get("skills").and_then(|v| v.as_array()) {
        for raw in arr.iter().take(2) {
            if let Some(skill) = raw.as_str().map(str::trim).filter(|s| !s.is_empty()) {
                if !ctx.skills.read().await.list().iter().any(|meta| meta.name == skill && meta.model_invocable) {
                    return Err(ToolError::InvalidArgs(format!(
                        "技能 `{skill}` 不存在或不可由模型调用；请先核对可用技能目录。"
                    )));
                }
                if !skills.iter().any(|existing| existing == skill) {
                    skills.push(skill.to_string());
                }
            }
        }
    }
    let auto_open = args
        .get("autoOpen")
        .and_then(|v| v.as_bool())
        .unwrap_or(true);

    let found = {
        let doc = ctx.document.read().await;
        let q_lower = query.to_lowercase();
        let is_hidden_followup = |s: &StudySession| {
            s.view_state.as_ref().is_some_and(|v| {
                v.get("branchParentSessionId")
                    .and_then(Value::as_str)
                    .is_some_and(|parent| !parent.trim().is_empty())
                    && v.get("branchKind").and_then(Value::as_str) != Some("teaching-task")
            })
        };
        // Prefer exact session id, then exact title, then non-branch title substring.
        doc.sessions
            .iter()
            .find(|s| s.id == query)
            .or_else(|| doc.sessions.iter().find(|s| !is_hidden_followup(s) && s.title.to_lowercase() == q_lower))
            .or_else(|| doc.sessions.iter().find(|s| !is_hidden_followup(s) && s.title.to_lowercase().contains(&q_lower)))
            .map(|s| (s.id.clone(), s.title.clone()))
    };
    let Some((session_id, title)) = found else {
        return Err(ToolError::ExecutionFailed(format!(
            "未找到匹配 `{query}` 的已有会话，请先确认会话列表或改用 notebook_create_session。"
        )));
    };
    Ok(DispatchOutput::step(
        format!("已调取已有学习会话「{title}」（ID: {session_id}），准备继续讲解。"),
        Some(StudyUiEffect::SessionResumed {
            session_id,
            title,
            follow_up_prompt: Some(follow_up_prompt),
            target_stage,
            skills,
            auto_open,
        }),
    ))
}
