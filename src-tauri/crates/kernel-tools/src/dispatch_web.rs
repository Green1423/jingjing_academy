//! Web search and fetch tools (prefetch-guarded and approval gated).

use super::approval::require_tool_approval;
use super::{DispatchOutput, StudyToolContext, ToolError};
use crate::args::req_str;
use crate::web_search;
use serde_json::Value;

pub(super) async fn search(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    if ctx.prefetch {
        return Err(ToolError::ExecutionFailed(
            "PREFETCH_BLOCKED: 预取回合不执行联网搜索，请在正式回合调用。".into(),
        ));
    }
    let query = req_str(args, "query")?;
    let count = args
        .get("maxResults")
        .and_then(|v| v.as_u64())
        .unwrap_or(6)
        .clamp(1, 10);
    let tag = args.get("tag").and_then(|v| v.as_str());
    require_tool_approval(
        ctx,
        "curl https://api.anysearch.com/v1/search",
        &ctx.workspace_root,
    )
    .await?;
    let out = web_search::execute_web_search(ctx, &query, count, tag).await?;
    Ok(DispatchOutput::step(out, None))
}

pub(super) async fn fetch(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    if ctx.prefetch {
        return Err(ToolError::ExecutionFailed(
            "PREFETCH_BLOCKED: 预取回合不抓取网页，请在正式回合调用。".into(),
        ));
    }
    let target_url = req_str(args, "url")?;
    let label: String = target_url.chars().take(600).collect();
    require_tool_approval(ctx, &format!("curl {label}"), &ctx.workspace_root).await?;
    let out = web_search::execute_web_fetch(ctx, &target_url).await?;
    Ok(DispatchOutput::step(out, None))
}
