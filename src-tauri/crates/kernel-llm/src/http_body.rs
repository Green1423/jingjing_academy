use futures_util::StreamExt;

/// Upper bound for remote error diagnostics included in an LlmError. Error
/// bodies are untrusted and can be arbitrarily large; normal SSE success
/// bodies keep their existing line/event limits.
pub(crate) const MAX_ERROR_BODY_BYTES: usize = 64 * 1024;

pub(crate) async fn read_error_body_capped(resp: reqwest::Response, max: usize) -> String {
    let mut stream = resp.bytes_stream();
    let mut bytes = Vec::new();
    let mut truncated = false;
    while let Some(chunk) = stream.next().await {
        let Ok(chunk) = chunk else { break };
        if bytes.len() >= max {
            truncated = true;
            break;
        }
        let take = (max - bytes.len()).min(chunk.len());
        bytes.extend_from_slice(&chunk[..take]);
        if take < chunk.len() {
            truncated = true;
            break;
        }
    }
    let mut text = String::from_utf8_lossy(&bytes).into_owned();
    if truncated {
        text.push_str("\n[错误响应体超过 64 KiB，已截断]");
    }
    text
}
