//! Interactive exam authoring and grading tools.

use super::{DispatchOutput, StudyToolContext, StudyUiEffect, ToolError};
use crate::args::req_str;
use chrono::Utc;
use kernel_vault::*;
use serde_json::Value;
use std::collections::HashSet;
use uuid::Uuid;

pub(super) async fn create_paper(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let title = req_str(args, "title")?;
    let subtitle = args
        .get("subtitle")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from);
    let duration_minutes = args
        .get("durationMinutes")
        .and_then(|v| v.as_u64())
        .unwrap_or(30)
        .clamp(5, 180) as u32;
    let requested_source = args
        .get("sourceSessionId")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from);
    let raw_qs = args
        .get("questions")
        .and_then(|v| v.as_array())
        .filter(|a| !a.is_empty())
        .ok_or_else(|| ToolError::InvalidArgs("`questions` must be a non-empty array".into()))?;

    let mut questions = Vec::with_capacity(raw_qs.len());
    let mut seen_question_ids = HashSet::new();
    let mut max_score = 0u32;
    for (i, rq) in raw_qs.iter().enumerate() {
        let qid = rq
            .get("id")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from)
            .unwrap_or_else(|| format!("q-{}", i + 1));
        let kind = rq
            .get("kind")
            .and_then(|v| v.as_str())
            .filter(|s| {
                matches!(
                    *s,
                    "single-choice"
                        | "multi-choice"
                        | "true-false"
                        | "fill-blank"
                        | "short-answer"
                )
            })
            .unwrap_or("single-choice")
            .to_string();
        let stem = rq
            .get("stem")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        if stem.is_empty() {
            continue;
        }
        if !seen_question_ids.insert(qid.clone()) {
            return Err(ToolError::InvalidArgs(format!(
                "题目 id `{qid}` 重复：每道题必须有唯一 id，本次未写入试题集。请修改重复 id 后重试。"
            )));
        }
        let mut options: Vec<String> = rq
            .get("options")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|x| x.as_str().map(|s| s.trim().to_string()))
                    .filter(|s| !s.is_empty())
                    .collect()
            })
            .unwrap_or_default();
        if kind == "true-false" && options.is_empty() {
            options = vec!["正确".into(), "错误".into()];
        }
        let correct_answers: Vec<String> = rq
            .get("correctAnswers")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|x| x.as_str().map(|s| s.trim().to_string()))
                    .filter(|s| !s.is_empty())
                    .collect()
            })
            .unwrap_or_default();
        let points = rq.get("points").and_then(|v| v.as_u64()).unwrap_or(10).clamp(1, 100) as u32;
        max_score += points;
        let explanation = rq
            .get("explanation")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        let tags: Vec<String> = rq
            .get("tags")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|x| x.as_str().map(|s| s.trim().to_string()))
                    .filter(|s| !s.is_empty())
                    .collect()
            })
            .unwrap_or_default();
        questions.push(ExamQuestion {
            id: qid,
            kind,
            stem,
            options,
            correct_answers,
            points,
            explanation,
            tags,
            user_answer: None,
            user_selections: vec![],
            earned_points: None,
            ai_feedback: None,
            flagged: false,
        });
    }
    if questions.is_empty() {
        return Err(ToolError::InvalidArgs(
            "没有任何可命制的题目：每道题至少需要非空 stem；本次未写入试题集，也未修改原试卷。".into(),
        ));
    }

    let mut paper = ExamPaper {
        id: format!("exam-{}", &Uuid::new_v4().to_string()[..8]),
        title: title.clone(),
        subtitle,
        duration_minutes,
        questions,
        submitted: false,
        submitted_at: None,
        total_score: None,
        max_score,
        overall_feedback: None,
        source_session_id: None,
        created_at: Some(Utc::now()),
    };
    let q_count = paper.questions.len();
    let mut doc = ctx.document.write().await;
    // Prefer the explicitly supplied originating session, but only if it exists;
    // otherwise fall back to the notebook's active learning session (when it exists).
    let valid_session = |sid: &str| doc.sessions.iter().any(|s| s.id == sid);
    let source_session_id = requested_source
        .filter(|sid| valid_session(sid))
        .or_else(|| doc.active_session_id.clone().filter(|sid| valid_session(sid)));
    paper.source_session_id = source_session_id;
    // Papers always go into the notebook-wide exam bank, never onto the legacy
    // single-paper slot or the teaching stage.
    doc.exam_papers.insert(0, paper);
    doc.revision += 1;
    let snapshot_doc = doc.clone();
    Ok(DispatchOutput::step(
        format!("已命制试卷《{title}》并收入本笔记本「试题集」（共 {q_count} 题，满分 {max_score} 分，建议用时 {duration_minutes} 分钟）。请学生前往左侧「试题集」作答并交卷评分。"),
        Some(StudyUiEffect::CanvasMutated {
            document: snapshot_doc,
            focus_target_id: None,
        }),
    ))
}

pub(super) async fn grade_submission(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let overall_feedback = req_str(args, "overallFeedback")?;
    let grades = args
        .get("grades")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();
    let paper_id = args
        .get("paperId")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from);
    let mut doc = ctx.document.write().await;
    let index = match paper_id.as_deref() {
        Some(pid) => doc.exam_papers.iter().position(|p| p.id == pid).ok_or_else(|| {
            ToolError::ExecutionFailed(format!(
                "未找到试卷 `{pid}`；本次未批改或修改任何试卷。"
            ))
        })?,
        None => doc
            .exam_papers
            .iter()
            .position(|p| p.submitted && p.overall_feedback.is_none())
            .ok_or_else(|| {
                if doc.exam_papers.is_empty() {
                    ToolError::ExecutionFailed(
                        "当前笔记本的试题集中没有可批改的试卷".into(),
                    )
                } else {
                    ToolError::ExecutionFailed(
                        "当前没有已交卷且待批改的试卷；请先让学生交卷或明确指定 paperId，本次未修改任何试卷。".into(),
                    )
                }
            })?,
    };
    let paper = &mut doc.exam_papers[index];
    for g in &grades {
        let Some(qid) = g.get("questionId").and_then(|v| v.as_str()) else {
            continue;
        };
        let earned = g.get("earnedPoints").and_then(|v| v.as_f64()).unwrap_or(0.0) as f32;
        let fb = g.get("feedback").and_then(|v| v.as_str()).unwrap_or("").to_string();
        if let Some(q) = paper.questions.iter_mut().find(|q| q.id == qid) {
            q.earned_points = Some(earned.clamp(0.0, q.points as f32));
            q.ai_feedback = Some(fb);
        }
    }
    let sum: f32 = paper
        .questions
        .iter()
        .map(|q| q.earned_points.unwrap_or(0.0))
        .sum();
    paper.total_score = Some(sum);
    paper.submitted = true;
    paper.overall_feedback = Some(overall_feedback.clone());
    let max_score = paper.max_score;
    let paper_title = paper.title.clone();
    doc.revision += 1;
    let snapshot_doc = doc.clone();
    Ok(DispatchOutput::step(
        format!("已完成《{paper_title}》主观题批改！最终得分：{sum:.1} / {max_score}。总评：{overall_feedback}"),
        Some(StudyUiEffect::CanvasMutated {
            document: snapshot_doc,
            focus_target_id: None,
        }),
    ))
}

#[cfg(test)]
mod exam_integrity_tests {
    use super::*;
    use serde_json::json;

    #[tokio::test]
    async fn invalid_papers_are_rejected_atomically_and_omitted_paper_id_never_auto_grades_unsubmitted() {
        let tmp = std::env::temp_dir().join(format!("jj_exam_integrity_{}", Uuid::new_v4()));
        let ctx = crate::test_ctx(&tmp, false);
        {
            let mut doc = ctx.document.write().await;
            doc.exam_papers.clear();
        }
        let rev = ctx.document.read().await.revision;
        let blank = create_paper(&json!({
            "title": "空卷不得保存",
            "questions": [{"stem": "   "}, {"stem": ""}]
        }), &ctx).await;
        assert!(matches!(blank, Err(ToolError::InvalidArgs(_))), "empty effective paper must be rejected");
        let duplicate = create_paper(&json!({
            "title": "重复ID不得保存",
            "questions": [
                {"id": "same", "stem": "第一题"},
                {"id": "same", "stem": "第二题"}
            ]
        }), &ctx).await;
        assert!(matches!(duplicate, Err(ToolError::InvalidArgs(_))), "duplicate ids must be rejected");
        {
            let doc = ctx.document.read().await;
            assert!(doc.exam_papers.is_empty());
            assert_eq!(doc.revision, rev, "rejected authoring must not dirty the document");
        }

        for title in ["待批改A", "未交卷B"] {
            let created = create_paper(&json!({
                "title": title,
                "questions": [{"stem": format!("{title}的题干"), "kind": "short-answer"}]
            }), &ctx).await;
            assert!(created.is_ok(), "{title} should be saved");
        }
        let before_no_id = ctx.document.read().await.clone();
        let missing = grade_submission(&json!({"overallFeedback": "不错", "grades": []}), &ctx).await;
        assert!(matches!(missing, Err(ToolError::ExecutionFailed(_))), "no submitted paper must not be auto-graded");
        {
            let doc = ctx.document.read().await;
            assert_eq!(doc.revision, before_no_id.revision);
            assert_eq!(doc.exam_papers.len(), 2);
            assert!(doc.exam_papers.iter().all(|p| !p.submitted && p.overall_feedback.is_none()));
        }
        let (target_id, other_id) = {
            let mut doc = ctx.document.write().await;
            let target = doc.exam_papers.iter_mut().find(|p| p.title == "待批改A").expect("A paper");
            target.submitted = true;
            let target_id = target.id.clone();
            let other = doc.exam_papers.iter().find(|p| p.title == "未交卷B").expect("B paper");
            (target_id, other.id.clone())
        };
        let rev_before_grade = ctx.document.read().await.revision;
        let graded = grade_submission(&json!({"overallFeedback": "已认真批改", "grades": []}), &ctx)
            .await.expect("submitted and ungraded paper should be selected");
        assert!(graded.content.contains("待批改A"), "{}", graded.content);
        assert!(matches!(graded.ui_effect, Some(StudyUiEffect::CanvasMutated { .. })));
        let doc = ctx.document.read().await;
        let target = doc.exam_papers.iter().find(|p| p.id == target_id).unwrap();
        let other = doc.exam_papers.iter().find(|p| p.id == other_id).unwrap();
        assert!(target.submitted && target.overall_feedback.as_deref() == Some("已认真批改"));
        assert!(!other.submitted && other.overall_feedback.is_none() && other.total_score.is_none());
        assert_eq!(doc.revision, rev_before_grade + 1);
        drop(doc);
        let _ = std::fs::remove_dir_all(tmp);
    }
}
