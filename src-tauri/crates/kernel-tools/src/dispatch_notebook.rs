//! Notebook overview and learning-session lifecycle tools.

use super::{DispatchOutput, StudyToolContext, StudyUiEffect, ToolError};
use crate::args::req_str;
use chrono::Utc;
use kernel_vault::*;
use serde_json::Value;
use std::collections::HashSet;

use uuid::Uuid;

fn normalize_topic_title(title: &str) -> String {
    title
        .chars()
        .filter(|c| !c.is_whitespace())
        .map(|ch| match ch {
            '：' => ':',
            '（' => '(',
            '）' => ')',
            '，' => ',',
            '、' => ',',
            '～' => '~',
            c => c.to_ascii_lowercase(),
        })
        .collect()
}

fn base_topic_title(norm: &str) -> &str {
    norm.split('(').next().unwrap_or(norm)
}

fn next_unique_topic_id(used_ids: &HashSet<String>) -> String {
    let mut n = 1usize;
    loop {
        let candidate = format!("topic-{n}");
        if !used_ids.contains(&candidate) {
            return candidate;
        }
        n += 1;
    }
}

fn resolve_existing_topic_index(
    topics: &[TopicProgress],
    explicit_id: Option<&str>,
    norm_title: Option<&str>,
    incoming_norm_titles: &HashSet<String>,
) -> Option<usize> {
    if let (Some(eid), Some(nt)) = (explicit_id, norm_title) {
        if let Some(idx) = topics
            .iter()
            .position(|t| t.id == eid && normalize_topic_title(&t.title) == nt)
        {
            return Some(idx);
        }
    }
    if let Some(nt) = norm_title {
        if let Some(idx) = topics
            .iter()
            .position(|t| normalize_topic_title(&t.title) == nt)
        {
            return Some(idx);
        }
    }
    if let Some(nt) = norm_title {
        let incoming_base = base_topic_title(nt);
        if incoming_base.chars().count() >= 3 {
            let mut matches = topics.iter().enumerate().filter(|(_, t)| {
                let existing_norm = normalize_topic_title(&t.title);
                base_topic_title(&existing_norm) == incoming_base
            });
            if let (Some((idx, _)), None) = (matches.next(), matches.next()) {
                return Some(idx);
            }
        }
    }
    if let Some(eid) = explicit_id {
        if let Some(idx) = topics.iter().position(|t| t.id == eid) {
            let existing_norm = normalize_topic_title(&topics[idx].title);
            if norm_title.is_none() || !incoming_norm_titles.contains(&existing_norm) {
                return Some(idx);
            }
        }
    }
    None
}

fn build_topic_from_item(
    item: &Value,
    existing: Option<&TopicProgress>,
    id: String,
    title: String,
) -> TopicProgress {
    let total = item
        .get("total")
        .and_then(|v| v.as_u64())
        .map(|v| v.max(1) as u32)
        .unwrap_or_else(|| existing.map(|e| e.total.max(1)).unwrap_or(3));
    let completed = item
        .get("completed")
        .and_then(|v| v.as_u64())
        .map(|v| v.min(total as u64) as u32)
        .unwrap_or_else(|| existing.map(|e| e.completed.min(total)).unwrap_or(0));
    let status = item
        .get("status")
        .and_then(|v| v.as_str())
        .filter(|s| matches!(*s, "strong" | "needs-work" | "not-started"))
        .map(String::from)
        .unwrap_or_else(|| {
            existing
                .map(|e| e.status.clone())
                .unwrap_or_else(|| "not-started".to_string())
        });
    // Explicit `teachingRequirements` updates or clears (empty/null); omitting it
    // preserves the existing module's teaching requirements across progress syncs.
    let teaching_requirements = if item
        .as_object()
        .is_some_and(|obj| obj.contains_key("teachingRequirements"))
    {
        item.get("teachingRequirements")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from)
    } else {
        existing.and_then(|e| e.teaching_requirements.clone())
    };
    TopicProgress {
        id,
        title,
        completed,
        total,
        status,
        teaching_requirements,
    }
}

pub(super) async fn update_overview(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    if let Some(req) = args.get("teachingRequirements").and_then(|v| v.as_str()).map(str::trim) {
        validate_directive("teachingRequirements", Some(req))?;
    }
    if let Some(arr) = args.get("topics").and_then(|v| v.as_array()) {
        for item in arr {
            let req = item
                .get("teachingRequirements")
                .and_then(|v| v.as_str())
                .map(str::trim);
            validate_directive("topics.teachingRequirements", req)?;
        }
    }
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
    if args.as_object().is_some_and(|obj| obj.contains_key("teachingRequirements")) {
        doc.teaching_requirements = args
            .get("teachingRequirements")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from);
    }
    let replace_topics = args
        .get("replaceTopics")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let remove_topic_ids: Vec<String> = args
        .get("removeTopicIds")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().map(str::trim).filter(|s| !s.is_empty()).map(String::from))
                .collect()
        })
        .unwrap_or_default();
    let incoming_topics = args.get("topics").and_then(|v| v.as_array());
    if incoming_topics.is_some() || !remove_topic_ids.is_empty() {
        let existing_topics = doc.topics.clone();
        let incoming_norm_titles: HashSet<String> = incoming_topics
            .map(|arr| {
                arr.iter()
                    .filter_map(|item| {
                        item.get("title")
                            .and_then(|v| v.as_str())
                            .map(str::trim)
                            .filter(|s| !s.is_empty())
                            .map(normalize_topic_title)
                    })
                    .collect()
            })
            .unwrap_or_default();

        let mut next_topics = if replace_topics && incoming_topics.is_some() {
            let arr = incoming_topics.unwrap();
            let mut parsed = Vec::with_capacity(arr.len());
            let mut used_ids: HashSet<String> = HashSet::new();
            for item in arr {
                let explicit_id = item
                    .get("id")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty());
                let raw_title = item
                    .get("title")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty());
                let norm_title = raw_title.map(normalize_topic_title);
                let matched = resolve_existing_topic_index(
                    &existing_topics,
                    explicit_id,
                    norm_title.as_deref(),
                    &incoming_norm_titles,
                )
                .map(|idx| &existing_topics[idx]);
                let Some(title) = raw_title
                    .map(String::from)
                    .or_else(|| matched.map(|e| e.title.clone()))
                else {
                    continue;
                };
                let id = explicit_id
                    .filter(|eid| !used_ids.contains(*eid))
                    .map(String::from)
                    .or_else(|| {
                        matched
                            .map(|e| e.id.as_str())
                            .filter(|eid| !used_ids.contains(*eid))
                            .map(String::from)
                    })
                    .unwrap_or_else(|| next_unique_topic_id(&used_ids));
                used_ids.insert(id.clone());
                parsed.push(build_topic_from_item(item, matched, id, title));
            }
            parsed
        } else {
            // Default incremental merge/upsert: omitted existing topics stay intact so a
            // partial progress sync or LLM copy omission never swallows existing chapters.
            let mut merged = existing_topics;
            let mut used_ids: HashSet<String> = merged.iter().map(|t| t.id.clone()).collect();
            if let Some(arr) = incoming_topics {
                for item in arr {
                    let explicit_id = item
                        .get("id")
                        .and_then(|v| v.as_str())
                        .map(str::trim)
                        .filter(|s| !s.is_empty());
                    let raw_title = item
                        .get("title")
                        .and_then(|v| v.as_str())
                        .map(str::trim)
                        .filter(|s| !s.is_empty());
                    let norm_title = raw_title.map(normalize_topic_title);
                    if let Some(idx) = resolve_existing_topic_index(
                        &merged,
                        explicit_id,
                        norm_title.as_deref(),
                        &incoming_norm_titles,
                    ) {
                        let existing = merged[idx].clone();
                        let title = raw_title
                            .map(String::from)
                            .unwrap_or_else(|| existing.title.clone());
                        merged[idx] = build_topic_from_item(
                            item,
                            Some(&existing),
                            existing.id.clone(),
                            title,
                        );
                    } else if let Some(title) = raw_title {
                        let id = explicit_id
                            .filter(|eid| !used_ids.contains(*eid))
                            .map(String::from)
                            .unwrap_or_else(|| next_unique_topic_id(&used_ids));
                        used_ids.insert(id.clone());
                        merged.push(build_topic_from_item(item, None, id, title.to_string()));
                    }
                }
            }
            merged
        };

        if !remove_topic_ids.is_empty() {
            let remove_norms: HashSet<String> = remove_topic_ids
                .iter()
                .map(|r| normalize_topic_title(r))
                .collect();
            next_topics.retain(|topic| {
                !remove_topic_ids.iter().any(|rid| rid == &topic.id)
                    && !remove_norms.contains(&normalize_topic_title(&topic.title))
            });
        }
        doc.topics = next_topics;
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
    async fn creation_keeps_an_empty_registry_until_the_teacher_opens_a_stage() {
        let tmp = std::env::temp_dir().join(format!("jj_session_registry_{}", Uuid::new_v4()));
        let ctx = crate::test_ctx(&tmp, false);
        let prompt = "在交互实验室制作可点击的消元演示，保留每次行变换。";
        for auto_open in [true, false] {
            let out = create_session(&json!({
                "title": "矩阵求逆", "initialPrompt": prompt, "autoOpen": auto_open,
                "targetStage": "math", "skills": ["teach-math-step"]
            }), &ctx).await.unwrap();
            let Some(StudyUiEffect::SessionCreated {
                session_id, title, initial_prompt, auto_open: opened,
            }) = out.ui_effect else { panic!("missing session") };
            assert_eq!(title, "矩阵求逆");
            assert_eq!(initial_prompt.as_deref(), Some(prompt));
            assert_eq!(opened, auto_open);
            assert!(!out.content.contains("已仅按需注入"));
            let doc = ctx.document.read().await;
            let sess = &doc.sessions[0];
            assert_eq!(sess.id, session_id);
            assert_eq!(sess.active_stage, StageKind::None);
            assert_eq!(sess.teaching_mode, TeachingMode::GeneralChat);
            let data = sess.stage_data.as_ref().unwrap();
            assert!(data.stage_file_active_ids.as_ref().unwrap().is_empty());
            assert!(data.stage_file_active_names.as_ref().unwrap().is_empty());
            assert!(data.stage_files.iter().flatten().next().is_none());
            assert!(data.steps.is_empty() && data.cards.is_empty() && data.notes.is_empty());
        }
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
    // Accept old payloads without using their stage, mode or skill parameters.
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
        doc.sessions.insert(
            0,
            StudySession {
                id: session_id.clone(),
                title: title.clone(),
                teaching_mode: TeachingMode::GeneralChat,
                active_stage: StageKind::None,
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
                    stage_files: Some(Vec::new()),
                    stage_file_active_ids: Some(Default::default()),
                    stage_file_active_names: Some(Default::default()),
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
            "已新建学习会话「{title}」（ID: {session_id}）{}",
            if auto_open { "，将进入课堂并发送任务说明。" } else { "，已加入学习会话列表。" }
        ),
        Some(StudyUiEffect::SessionCreated {
            session_id,
            title,
            initial_prompt: Some(initial_prompt),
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
