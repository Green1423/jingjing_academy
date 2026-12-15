//! Interactive exam authoring and grading tools.

use super::{DispatchOutput, StudyToolContext, StudyUiEffect, ToolError};
use crate::args::req_str;
use kernel_vault::*;
use serde_json::Value;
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
    let raw_qs = args
        .get("questions")
        .and_then(|v| v.as_array())
        .filter(|a| !a.is_empty())
        .ok_or_else(|| ToolError::InvalidArgs("`questions` must be a non-empty array".into()))?;

    let mut questions = Vec::with_capacity(raw_qs.len());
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

    let paper = ExamPaper {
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
    };
    let q_count = paper.questions.len();
    let mut doc = ctx.document.write().await;
    doc.exam_paper = Some(paper);
    doc.revision += 1;
    let snapshot_doc = doc.clone();
    Ok(DispatchOutput::step(
        format!("已生成互动试卷《{title}》（共 {q_count} 题，满分 {max_score} 分，建议用时 {duration_minutes} 分钟）。学习者现在可以直接在互动试卷舞台作答并交卷评分。"),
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
    let mut doc = ctx.document.write().await;
    let Some(paper) = doc.exam_paper.as_mut() else {
        return Err(ToolError::ExecutionFailed("当前会话尚无试卷可批改".into()));
    };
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
    doc.revision += 1;
    let snapshot_doc = doc.clone();
    Ok(DispatchOutput::step(
        format!("已完成主观题批改！最终得分：{sum:.1} / {max_score}。总评：{overall_feedback}"),
        Some(StudyUiEffect::CanvasMutated {
            document: snapshot_doc,
            focus_target_id: None,
        }),
    ))
}
