//! Web search and fetch tools (prefetch-guarded and approval gated).

use super::approval::require_tool_approval;
use super::{turn_cancelled_error, DispatchOutput, StudyToolContext, ToolError};
use crate::args::req_str;
use crate::web_search;
use serde_json::Value;
use tokio_util::sync::CancellationToken;

const ANYSEARCH_SEARCH_URL: &str = "https://api.anysearch.com/v1/search";
const ANYSEARCH_EXTRACT_URL: &str = "https://api.anysearch.com/v1/extract";
const DEEPSEEK_SEARCH_URL: &str = concat!("https://api.deepseek.com", "/v1/tools/search");
const DEEPSEEK_FETCH_URL: &str = concat!("https://api.deepseek.com", "/v1/tools/fetch");

/// Approval text must describe the real outgoing request. Keep a stable curl
/// first line for the existing permission classifier, then include the exact
/// search query/count/tag without truncation so the learner can review it.
fn search_approval_label(
    mode: &str,
    active_provider: &str,
    query: &str,
    count: u64,
    tag: Option<&str>,
) -> String {
    let mode = mode.trim().to_ascii_lowercase();
    let (primary, fallback) = if mode == "deepseek-official" {
        (DEEPSEEK_SEARCH_URL, None)
    } else if mode == "anysearch" {
        (ANYSEARCH_SEARCH_URL, None)
    } else if active_provider.starts_with("deepseek") && tag.is_none() {
        (DEEPSEEK_SEARCH_URL, Some(ANYSEARCH_SEARCH_URL))
    } else {
        (ANYSEARCH_SEARCH_URL, None)
    };
    let mut label = format!("curl {primary}\n# web_search 关键词：{query}\n# 返回数量：{count}");
    if let Some(fallback) = fallback {
        label.push_str(&format!(
            "\n# 自动模式：DeepSeek 官方搜索不可用时回退 AnySearch：{fallback}"
        ));
    }
    if let Some(tag) = tag.filter(|tag| !tag.trim().is_empty()) {
        label.push_str(&format!("\n# AnySearch tag：{tag}"));
    }
    label
}

/// The fetch target is never trimmed: a URL over 600 chars must still be
/// reviewable in full. The route note covers provider forwarding and fallback,
/// not merely a direct GET of the destination.
fn fetch_approval_label(mode: &str, active_provider: &str, target_url: &str) -> String {
    let mode = mode.trim().to_ascii_lowercase();
    let mut routes = Vec::new();
    if mode != "anysearch" && (mode == "deepseek-official" || active_provider.starts_with("deepseek")) {
        routes.push(format!("DeepSeek 官方抓取 {DEEPSEEK_FETCH_URL}"));
    }
    if mode != "deepseek-official" {
        routes.push(format!("AnySearch 抓取 {ANYSEARCH_EXTRACT_URL}"));
    }
    routes.push("直连目标 URL".to_string());
    format!(
        "curl {target_url}\n# web_fetch 目标 URL：{target_url}\n# 可能的路由（按配置与回退顺序）：{}",
        routes.join(" → ")
    )
}

/// Run only the network/parse phase under turn cancellation. Dropping this
/// future drops reqwest send/body-stream futures and retry backoff sleeps.
async fn cancellable_web_execution<T, F>(
    cancel: Option<&CancellationToken>,
    future: F,
) -> Result<T, ToolError>
where
    F: std::future::Future<Output = Result<T, ToolError>>,
{
    if let Some(token) = cancel {
        tokio::select! {
            biased;
            _ = token.cancelled() => Err(turn_cancelled_error("WEB_CANCELLED")),
            result = future => result,
        }
    } else {
        future.await
    }
}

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
    let label = search_approval_label(
        &ctx.web_search_provider,
        &ctx.active_provider,
        &query,
        count,
        tag,
    );
    require_tool_approval(ctx, &label, &ctx.workspace_root).await?;
    let out = cancellable_web_execution(
        ctx.cancel.as_ref(),
        web_search::execute_web_search(ctx, &query, count, tag),
    )
    .await?;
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
    let label = fetch_approval_label(
        &ctx.web_search_provider,
        &ctx.active_provider,
        &target_url,
    );
    require_tool_approval(ctx, &label, &ctx.workspace_root).await?;
    let out = cancellable_web_execution(
        ctx.cancel.as_ref(),
        web_search::execute_web_fetch(ctx, &target_url),
    )
    .await?;
    Ok(DispatchOutput::step(out, None))
}

#[cfg(test)]
mod approval_label_tests {
    use super::*;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::Arc;
    use std::time::Duration;

    #[test]
    fn search_label_names_actual_provider_and_preserves_the_exact_query() {
        let query = "量子纠缠 / 贝尔不等式\n以及 rm -rf 示例";
        let deepseek = search_approval_label(
            "deepseek-official",
            "deepseek-official",
            query,
            9,
            Some("physics"),
        );
        assert!(deepseek.starts_with("curl https://api.deepseek.com/v1/tools/search"));
        assert!(deepseek.contains(query));
        assert!(deepseek.contains("返回数量：9"));
        assert!(!deepseek.contains("https://api.anysearch.com/v1/search"));

        let anysearch = search_approval_label("anysearch", "deepseek-official", query, 3, None);
        assert!(anysearch.starts_with("curl https://api.anysearch.com/v1/search"));
        assert!(anysearch.contains(query));
        assert!(!anysearch.contains("api.deepseek.com"));

        let auto = search_approval_label("auto", "deepseek-official", query, 6, None);
        assert!(auto.starts_with("curl https://api.deepseek.com/v1/tools/search"));
        assert!(auto.contains("回退 AnySearch"));
        assert!(auto.contains("https://api.anysearch.com/v1/search"));
        let autotag = search_approval_label("auto", "deepseek-official", query, 6, Some("docs"));
        assert!(autotag.starts_with("curl https://api.anysearch.com/v1/search"));
        assert!(autotag.contains("AnySearch tag：docs"));
    }

    #[test]
    fn fetch_label_keeps_the_entire_long_url_and_describes_provider_routes() {
        let url = format!("https://example.org/article?q={}#section", "字".repeat(900));
        assert!(url.chars().count() > 600);
        let label = fetch_approval_label("auto", "deepseek-official", &url);
        assert!(label.contains(&url), "review text must contain the complete URL");
        assert!(label.contains("web_fetch 目标 URL"));
        assert!(label.contains("DeepSeek 官方抓取 https://api.deepseek.com/v1/tools/fetch"));
        assert!(label.contains("AnySearch 抓取 https://api.anysearch.com/v1/extract"));
        assert!(label.contains("直连目标 URL"));
    }

    #[tokio::test]
    async fn turn_cancel_drops_inflight_web_future_with_a_stable_error() {
        let token = CancellationToken::new();
        let canceller = token.clone();
        let started = Arc::new(AtomicBool::new(false));
        let started_by_future = started.clone();
        let pending = async move {
            started_by_future.store(true, Ordering::SeqCst);
            std::future::pending::<Result<String, ToolError>>().await
        };
        let task = tokio::spawn(async move {
            cancellable_web_execution(Some(&token), pending).await
        });
        tokio::time::sleep(Duration::from_millis(20)).await;
        assert!(started.load(Ordering::SeqCst));
        canceller.cancel();
        let result = tokio::time::timeout(Duration::from_secs(1), task)
            .await
            .expect("cancel must interrupt the in-flight web future")
            .unwrap();
        match result {
            Err(ToolError::ExecutionFailed(message)) => {
                assert!(message.contains("WEB_CANCELLED"), "{message}");
                assert!(message.contains("回合已取消"), "{message}");
            }
            other => panic!("expected WEB_CANCELLED, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn already_cancelled_web_execution_does_not_poll_the_future() {
        let token = CancellationToken::new();
        token.cancel();
        let polled = Arc::new(AtomicBool::new(false));
        let polled_by_future = polled.clone();
        let future = async move {
            polled_by_future.store(true, Ordering::SeqCst);
            Ok::<String, ToolError>("must not run".into())
        };
        let result = cancellable_web_execution(Some(&token), future).await;
        assert!(result.is_err());
        assert!(!polled.load(Ordering::SeqCst));
    }
}
