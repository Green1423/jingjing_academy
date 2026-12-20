//! Swarm sub-agent dispatch tool (prefetch-guarded).

use super::{DispatchOutput, StudyToolContext, SwarmWorkerSpec, ToolError};
use crate::args::req_str;
use crate::swarm;
use serde_json::Value;
use std::sync::Arc;

pub(super) async fn swarm_dispatch(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    if ctx.prefetch {
        return Err(ToolError::ExecutionFailed(
            "PREFETCH_BLOCKED: 预取回合不启动 Swarm 子代理，请在正式回合调用。".into(),
        ));
    }
    let goal = req_str(args, "goal")?;
    let raw_workers = args
        .get("workers")
        .and_then(|v| v.as_array())
        .filter(|a| !a.is_empty())
        .ok_or_else(|| ToolError::InvalidArgs("`workers` must be a non-empty array".into()))?;
    if raw_workers.len() > 5 {
        return Err(ToolError::InvalidArgs(format!(
            "`workers` 最多 5 个子代理，当前传入 {} 个；请合并或分批后再调用，系统不会静默截断。",
            raw_workers.len()
        )));
    }
    let specs: Vec<SwarmWorkerSpec> = raw_workers
        .iter()
        .filter_map(|w| {
            let role = w.get("role").and_then(|v| v.as_str())?.trim().to_string();
            let task = w.get("task").and_then(|v| v.as_str())?.trim().to_string();
            if role.is_empty() || task.is_empty() {
                return None;
            }
            let focus = w
                .get("focus")
                .and_then(|v| v.as_str())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
            Some(SwarmWorkerSpec { role, task, focus })
        })
        .collect();
    let Some(ref llm) = ctx.llm else {
        return Err(ToolError::ExecutionFailed(
            "SWARM_UNAVAILABLE: 当前上下文未绑定模型注册表".into(),
        ));
    };
    let ctx_summary = {
        let doc = ctx.document.read().await;
        format!(
            "笔记本《{}》，进度模块 {} 个，资料 {} 份",
            doc.title,
            doc.topics.len(),
            doc.sources.len()
        )
    };
    let report = swarm::run_swarm_dispatch(
        Arc::clone(llm),
        ctx.active_provider.clone(),
        ctx.active_model.clone(),
        goal,
        ctx_summary,
        specs,
        ctx.swarm_tx.clone(),
        ctx.cancel.clone().unwrap_or_default(),
    )
    .await
    .map_err(ToolError::ExecutionFailed)?;
    Ok(DispatchOutput::step(report, None))
}
