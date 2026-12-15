//! Scheduled review task tools.

use super::{DispatchOutput, StudyToolContext, StudyUiEffect, ToolError};
use crate::args::req_str;
use chrono::{Duration, Utc};
use kernel_vault::*;
use serde_json::Value;
use uuid::Uuid;

pub(super) async fn schedule_study_task(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let title = req_str(args, "title")?;
    let topic = req_str(args, "topic")?;
    let prompt = req_str(args, "prompt")?;
    let schedule_label = req_str(args, "scheduleLabel")?;
    let kind = args
        .get("kind")
        .and_then(|v| v.as_str())
        .filter(|s| {
            matches!(
                *s,
                "quiz" | "flashcard-review" | "socratic-check" | "lesson-reminder"
            )
        })
        .unwrap_or("quiz")
        .to_string();
    let delay_mins = args
        .get("delayMinutes")
        .and_then(|v| v.as_i64())
        .unwrap_or(60)
        .clamp(1, 43_200);
    let interval_minutes = args
        .get("intervalMinutes")
        .and_then(|v| v.as_u64())
        .map(|n| n.clamp(5, 43_200) as u32);

    let sched = StudySchedule {
        id: format!("sched-{}", &Uuid::new_v4().to_string()[..8]),
        title: title.clone(),
        topic,
        prompt,
        kind,
        schedule_label: schedule_label.clone(),
        interval_minutes,
        next_run_at: Utc::now() + Duration::minutes(delay_mins),
        last_run_at: None,
        enabled: true,
        created_at: Utc::now(),
    };
    let sched_id = sched.id.clone();
    let mut doc = ctx.document.write().await;
    doc.schedules.insert(0, sched);
    doc.revision += 1;
    let snapshot_doc = doc.clone();
    Ok(DispatchOutput::step(
        format!("已安排定时抽查任务「{title}」（周期：{schedule_label}，将在 {delay_mins} 分钟后首次提醒，ID: {sched_id}）"),
        Some(StudyUiEffect::CanvasMutated {
            document: snapshot_doc,
            focus_target_id: None,
        }),
    ))
}

pub(super) async fn list_study_schedules(
    _args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let doc = ctx.document.read().await;
    if doc.schedules.is_empty() {
        Ok(DispatchOutput::step("当前笔记本暂无定时抽查任务。", None))
    } else {
        let lines: Vec<String> = doc
            .schedules
            .iter()
            .map(|s| {
                format!(
                    "- `{}` 「{}」({}) · {} · 下次触发：{} · 状态：{}",
                    s.id,
                    s.title,
                    s.topic,
                    s.schedule_label,
                    s.next_run_at.format("%m-%d %H:%M"),
                    if s.enabled { "已启用" } else { "已暂停" }
                )
            })
            .collect();
        Ok(DispatchOutput::step(lines.join("\n"), None))
    }
}

pub(super) async fn delete_study_schedule(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let sid = req_str(args, "scheduleId")?;
    let mut doc = ctx.document.write().await;
    let before = doc.schedules.len();
    doc.schedules.retain(|s| s.id != sid);
    doc.revision += 1;
    let snapshot_doc = doc.clone();
    if snapshot_doc.schedules.len() < before {
        Ok(DispatchOutput::step(
            format!("已取消定时任务 `{sid}`"),
            Some(StudyUiEffect::CanvasMutated {
                document: snapshot_doc,
                focus_target_id: None,
            }),
        ))
    } else {
        Ok(DispatchOutput::step(format!("未找到定时任务 `{sid}`"), None))
    }
}
