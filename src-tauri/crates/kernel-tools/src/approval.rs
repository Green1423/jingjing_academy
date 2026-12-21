//! Shared fail-closed approval flow for side-effecting tools.

use super::{
    ApprovalDecision, CommandApprovalRequest, CommandVerdict, StudyToolContext, ToolError,
};
use std::path::Path;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use uuid::Uuid;

/// Backend owns the hard approval deadline. The request carries the same
/// absolute deadline to the UI; the UI only mirrors expiry, it cannot extend it.
pub(super) const COMMAND_APPROVAL_TIMEOUT_SECONDS: u64 = 120;

/// Shared fail-closed approval flow used by every side-effecting tool
/// (`run_command`, `run_python`, `web_search`, `web_fetch`). Evaluates the label
/// through the active custom heuristic preset, asks the learner for one-shot
/// approval when required, and records an audit line. Does not run anything.
pub(super) async fn require_tool_approval(
    ctx: &StudyToolContext,
    command_label: &str,
    cwd: &Path,
) -> Result<(), ToolError> {
    if ctx.cancel.as_ref().is_some_and(|token| token.is_cancelled()) {
        return Err(super::turn_cancelled_error("APPROVAL_CANCELLED"));
    }
    let verdict = ctx
        .approval_gate
        .evaluate(command_label, cwd, &ctx.workspace_root)
        .await;

    match verdict {
        CommandVerdict::Allow => {
            ctx.approval_gate
                .record_audit(command_label, cwd, "auto-allow", None)
                .await;
        }
        CommandVerdict::Deny { reason, matched_rule } => {
            ctx.approval_gate
                .record_audit(command_label, cwd, &format!("deny:{matched_rule}"), None)
                .await;
            return Err(ToolError::ExecutionFailed(format!(
                "PERMISSION_DENIED ({matched_rule}): {reason}"
            )));
        }
        CommandVerdict::RequireApproval {
            risk,
            reason,
            matched_rule,
        } => {
            let Some(ref tx) = ctx.approval_tx else {
                // Fail closed when no interactive answerer is mounted: a missing
                // approval channel must never auto-allow.
                ctx.approval_gate.record_audit(
                    command_label,
                    cwd,
                    "unavailable-fail-closed",
                    None,
                ).await;
                return Err(ToolError::ExecutionFailed(
                    "APPROVAL_UNAVAILABLE: 当前环境没有可用的审批通道，已按 fail-closed 原则拒绝执行。".into(),
                ));
            };
            let request_id = format!("apr-{}", &Uuid::new_v4().to_string()[..8]);
            let approval_timeout = Duration::from_secs(COMMAND_APPROVAL_TIMEOUT_SECONDS);
            let expires_at_ms = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_millis()
                .saturating_add(approval_timeout.as_millis()) as i64;
            let rx = ctx
                .approval_gate
                .register_pending(request_id.clone())
                .await;
            let req = CommandApprovalRequest {
                request_id: request_id.clone(),
                command: command_label.to_string(),
                cwd: cwd.to_string_lossy().into_owned(),
                risk,
                reason: reason.clone(),
                matched_rule: matched_rule.clone(),
                preset: ctx.approval_gate.preset().await,
                expires_at_ms,
            };
            if tx.send(req).await.is_err() {
                ctx.approval_gate.remove_pending(&request_id).await;
                return Err(ToolError::ExecutionFailed(
                    "APPROVAL_UNAVAILABLE: 审批通道已关闭，拒绝执行。".into(),
                ));
            }

            let decision = tokio::select! {
                _ = super::wait_for_turn_cancel(ctx) => {
                    ctx.approval_gate.remove_pending(&request_id).await;
                    ctx.approval_gate
                        .record_audit(command_label, cwd, "approval-cancelled", None)
                        .await;
                    return Err(super::turn_cancelled_error("APPROVAL_CANCELLED"));
                }
                result = tokio::time::timeout(approval_timeout, rx) => match result {
                    Ok(Ok(dec)) => dec,
                    _ => {
                        ctx.approval_gate.remove_pending(&request_id).await;
                        ctx.approval_gate
                            .record_audit(command_label, cwd, "approval-timeout", None)
                            .await;
                        return Err(ToolError::ExecutionFailed(
                            "APPROVAL_TIMEOUT: 等待用户审批超时，已按安全策略拒绝执行。".into(),
                        ));
                    }
                }
            };

            match decision {
                ApprovalDecision::AllowedOnce => {
                    ctx.approval_gate
                        .record_audit(command_label, cwd, "approved-once", None)
                        .await;
                }
                ApprovalDecision::Rejected { reason: note } => {
                    ctx.approval_gate
                        .record_audit(command_label, cwd, "user-rejected", None)
                        .await;
                    let extra = note
                        .as_deref()
                        .filter(|s| !s.trim().is_empty())
                        .map(|s| format!("（用户说明：{s}）"))
                        .unwrap_or_default();
                    return Err(ToolError::ExecutionFailed(format!(
                        "USER_REJECTED: 用户拒绝了该操作的执行{extra}。请不要绕过限制，改用其他方式回答。"
                    )));
                }
            }
        }
    }
    Ok(())
}
