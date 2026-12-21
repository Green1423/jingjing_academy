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
    super::dispatch_notebook::validate_directive("prompt", Some(&prompt))?;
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
    let user_requested = args
        .get("userRequested")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let requested_source = args
        .get("sourceSessionId")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from);

    let now = Utc::now();
    let next_run_at = now + Duration::minutes(delay_mins);
    let mut doc = ctx.document.write().await;

    // Only trust session ids that actually exist; otherwise fall back to the
    // notebook's active learning session (if any).
    let valid_session = |sid: &str| doc.sessions.iter().any(|s| s.id == sid);
    let source_session_id = requested_source
        .filter(|sid| valid_session(sid))
        .or_else(|| doc.active_session_id.clone().filter(|sid| valid_session(sid)));

    // De-duplicate / update: an enabled task with the same (case-insensitive,
    // trimmed) title, or the same topic + kind, is updated in place instead of
    // adding another schedule.
    let title_key = title.trim().to_lowercase();
    let topic_key = topic.trim();
    let existing_idx = doc.schedules.iter().position(|s| {
        s.enabled
            && (s.title.trim().to_lowercase() == title_key
                || (s.topic.trim() == topic_key && s.kind == kind))
    });
    if let Some(idx) = existing_idx {
        let existing = &mut doc.schedules[idx];
        existing.title = title;
        existing.topic = topic;
        existing.prompt = prompt;
        existing.kind = kind;
        existing.schedule_label = schedule_label;
        existing.interval_minutes = interval_minutes;
        existing.next_run_at = next_run_at;
        existing.enabled = true;
        if source_session_id.is_some() {
            existing.source_session_id = source_session_id;
        }
        let updated_id = existing.id.clone();
        let updated_title = existing.title.clone();
        doc.revision += 1;
        let snapshot_doc = doc.clone();
        return Ok(DispatchOutput::step(
            format!("已更新现有学习任务「{updated_title}」（ID {updated_id}），未重复新增。"),
            Some(StudyUiEffect::CanvasMutated {
                document: snapshot_doc,
                focus_target_id: None,
            }),
        ));
    }

    // Throttle automatic (not explicitly user-requested) additions: never pile
    // up schedules when the notebook already has active tasks or one was created
    // within the last 24 hours. Explicit user requests bypass this limit.
    let enabled_count = doc.schedules.iter().filter(|s| s.enabled).count();
    let has_recent_enabled = doc
        .schedules
        .iter()
        .any(|s| s.enabled && s.created_at > now - Duration::hours(24));
    if !user_requested && (enabled_count >= 2 || has_recent_enabled) {
        return Ok(DispatchOutput::step(
            format!(
                "未新增学习任务：本笔记本已有进行中的学习任务（已启用 {enabled_count} 个{}）。为避免高频重复安排，本次没有新增；只有用户明确要求时才新增；可更新/复用现有任务（传入相同标题，或相同 topic 且相同 kind 即可更新）。",
                if has_recent_enabled {
                    "，且最近 24 小时内新增过任务"
                } else {
                    ""
                }
            ),
            None,
        ));
    }

    let sched = StudySchedule {
        id: format!("sched-{}", &Uuid::new_v4().to_string()[..8]),
        title: title.clone(),
        topic,
        prompt,
        kind,
        schedule_label: schedule_label.clone(),
        interval_minutes,
        next_run_at,
        last_run_at: None,
        enabled: true,
        created_at: now,
        source_session_id,
    };
    let sched_id = sched.id.clone();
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
                let source = s
                    .source_session_id
                    .as_deref()
                    .filter(|v| !v.trim().is_empty())
                    .map(|v| format!(" · 来源会话：`{v}`"))
                    .unwrap_or_default();
                format!(
                    "- `{}` 「{}」({}) · {} · 下次触发：{} · 状态：{}{}",
                    s.id,
                    s.title,
                    s.topic,
                    s.schedule_label,
                    s.next_run_at.format("%m-%d %H:%M"),
                    if s.enabled { "已启用" } else { "已暂停" },
                    source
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
    if doc.schedules.len() < before {
        doc.revision += 1;
        let snapshot_doc = doc.clone();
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

#[cfg(test)]
mod delete_regression_tests {
    use super::*;
    use serde_json::json;

    #[tokio::test]
    async fn missing_schedule_delete_is_a_true_noop_and_existing_delete_advances_revision_once() {
        let tmp = std::env::temp_dir().join(format!("jj_schedule_delete_noop_{}", Uuid::new_v4()));
        let ctx = crate::test_ctx(&tmp, false);
        let (rev, snapshot) = {
            let mut doc = ctx.document.write().await;
            doc.schedules.clear();
            doc.schedules.push(StudySchedule {
                id: "sched-delete-regression".into(),
                title: "复习极限".into(),
                topic: "极限".into(),
                prompt: "围绕极限的定义完成一组针对性练习。".into(),
                kind: "quiz".into(),
                schedule_label: "每天 20:30".into(),
                interval_minutes: None,
                next_run_at: Utc::now() + Duration::hours(1),
                last_run_at: None,
                enabled: true,
                created_at: Utc::now(),
                source_session_id: None,
            });
            (doc.revision, doc.clone())
        };
        let missing = delete_study_schedule(&json!({"scheduleId": "does-not-exist"}), &ctx)
            .await
            .expect("missing delete should report normally");
        assert!(missing.content.contains("未找到定时任务"));
        assert!(missing.ui_effect.is_none());
        {
            let doc = ctx.document.read().await;
            assert_eq!(doc.revision, rev, "missing delete must not dirty revision/save");
            assert_eq!(doc.schedules.len(), 1);
            assert_eq!(doc.schedules[0].id, snapshot.schedules[0].id);
            assert_eq!(doc.schedules[0].next_run_at, snapshot.schedules[0].next_run_at);
        }
        let found = delete_study_schedule(&json!({"scheduleId": "sched-delete-regression"}), &ctx)
            .await
            .expect("existing delete should succeed");
        assert!(found.content.contains("已取消定时任务"));
        assert!(matches!(found.ui_effect, Some(StudyUiEffect::CanvasMutated { .. })));
        {
            let doc = ctx.document.read().await;
            assert_eq!(doc.revision, rev + 1);
            assert!(doc.schedules.is_empty());
        }
        drop(ctx);
        let _ = std::fs::remove_dir_all(tmp);
    }
}
