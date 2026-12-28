use crate::types::*;
use crate::ChunkStream;
use crate::retry;
use futures_util::StreamExt;
use kernel_auth::ResolvedHeaders;
use serde_json::{json, Value};
use std::sync::Arc;
use tokio::sync::mpsc;
use tokio_util::sync::CancellationToken;

pub const THINKING_PREFIX: &str = "deepseek-thinking-prefix";

pub fn supports_thinking_prefix(base_url: &str) -> bool {
    matches!(base_url.trim_end_matches('/'),
        "https://api.deepseek.com/beta" | "https://api.deepseek.com/beta/chat/completions")
}

fn chat_completions_url(base_url: &str) -> String {
    let trimmed = base_url.trim_end_matches('/');
    if trimmed.ends_with("/chat/completions") {
        trimmed.to_string()
    } else {
        format!("{trimmed}/chat/completions")
    }
}

pub fn serialize_openai_request(req: &GenerateRequest) -> Value {
    let mut wire_messages: Vec<Value> = Vec::new();
    for (index, msg) in req.messages.iter().enumerate() {
        match msg.role {
            MessageRole::System => {
                let text = msg.plain_text();
                if !text.trim().is_empty() {
                    wire_messages.push(json!({ "role": "system", "content": text }));
                }
            }
            MessageRole::Developer => {
                let text = msg.plain_text();
                if !text.trim().is_empty() {
                    wire_messages.push(json!({ "role": "system", "content": text }));
                }
            }
            MessageRole::User => {
                let has_image = msg
                    .content
                    .iter()
                    .any(|b| matches!(b, ContentBlock::Image { .. }));
                if has_image {
                    let parts: Vec<Value> = msg
                        .content
                        .iter()
                        .filter_map(|b| match b {
                            ContentBlock::Text { text } => {
                                Some(json!({ "type": "text", "text": text }))
                            }
                            ContentBlock::Image {
                                media_type,
                                base64_data,
                            } => Some(json!({
                                "type": "image_url",
                                "image_url": {
                                    "url": format!("data:{media_type};base64,{base64_data}")
                                }
                            })),
                            _ => None,
                        })
                        .collect();
                    wire_messages.push(json!({ "role": "user", "content": parts }));
                } else {
                    wire_messages.push(json!({ "role": "user", "content": msg.plain_text() }));
                }
            }
            MessageRole::Assistant => {
                let mut text_parts = Vec::new();
                let mut reasoning_parts = Vec::new();
                let mut tool_calls = Vec::new();
                for block in &msg.content {
                    match block {
                        ContentBlock::Text { text } => text_parts.push(text.as_str()),
                        ContentBlock::Reasoning { text, .. } => reasoning_parts.push(text.as_str()),
                        ContentBlock::ToolCall {
                            id,
                            name,
                            arguments,
                        } => {
                            tool_calls.push(json!({
                                "id": id,
                                "type": "function",
                                "function": { "name": name, "arguments": arguments }
                            }));
                        }
                        ContentBlock::Image { .. } => {}
                    }
                }
                let mut obj = json!({
                    "role": "assistant",
                    "content": if text_parts.is_empty() { Value::Null } else { json!(text_parts.join("\n")) }
                });
                if !reasoning_parts.is_empty() {
                    obj["reasoning_content"] = json!(reasoning_parts.join("\n"));
                    if msg.source_kind.as_deref() == Some(THINKING_PREFIX)
                        && index + 1 == req.messages.len() && tool_calls.is_empty() && text_parts.is_empty()
                    {
                        obj["prefix"] = json!(true);
                        obj["content"] = json!("");
                    }
                }
                if !tool_calls.is_empty() {
                    obj["tool_calls"] = Value::Array(tool_calls);
                }
                wire_messages.push(obj);
            }
            MessageRole::Tool => {
                wire_messages.push(json!({
                    "role": "tool",
                    "tool_call_id": msg.tool_call_id.clone().unwrap_or_default(),
                    "content": msg.plain_text()
                }));
            }
        }
    }

    let mut body = json!({
        "model": req.model,
        "max_tokens": req.max_tokens,
        "stream": true,
        "stream_options": { "include_usage": true },
        "messages": wire_messages
    });

    if !req.tools.is_empty() {
        let tools: Vec<Value> = req
            .tools
            .iter()
            .map(|t| {
                json!({
                    "type": "function",
                    "function": {
                        "name": t.name,
                        "description": t.description,
                        "parameters": t.parameters
                    }
                })
            })
            .collect();
        body["tools"] = Value::Array(tools);
    }

    match req.reasoning_effort {
        ReasoningEffort::Off => {}
        ReasoningEffort::Minimal => {
            body["reasoning_effort"] = json!("minimal");
        }
        ReasoningEffort::Low => {
            body["reasoning_effort"] = json!("low");
        }
        ReasoningEffort::Medium => {
            body["reasoning_effort"] = json!("medium");
        }
        ReasoningEffort::High => {
            body["reasoning_effort"] = json!("high");
        }
        ReasoningEffort::Xhigh => {
            body["reasoning_effort"] = json!("xhigh");
        }
        ReasoningEffort::Max => {
            body["reasoning_effort"] = json!("max");
        }
    }

    body
}

pub fn parse_openai_sse_data(data: &str) -> Result<Vec<StreamChunk>, LlmError> {
    if data.trim() == "[DONE]" {
        return Ok(vec![]);
    }
    let val: Value = serde_json::from_str(data)
        .map_err(|e| LlmError::new(LlmFailureCode::InvalidRequest, format!("Bad OpenAI SSE: {e}")))?;

    let mut out = Vec::new();
    // Streaming providers often put usage:null on every reasoning/text delta.
    // A placeholder must never become a zero-valued measurement.
    if let Some(u) = val.get("usage").filter(|u| u.is_object()) {
        let prompt_tokens = u.get("prompt_tokens").and_then(Value::as_u64);
        let cache_read = u
            .pointer("/prompt_tokens_details/cached_tokens")
            .and_then(Value::as_u64)
            .or_else(|| u.get("prompt_cache_hit_tokens").and_then(Value::as_u64))
            .unwrap_or(0)
            .min(prompt_tokens.unwrap_or(u64::MAX));
        let completion_tokens = u
            .get("completion_tokens")
            .and_then(|v| v.as_u64())
            .unwrap_or(0);
        let reasoning_tokens = u
            .pointer("/completion_tokens_details/reasoning_tokens")
            .and_then(|v| v.as_u64())
            .unwrap_or(0);
        let usage = TokenUsage {
            input_tokens: prompt_tokens
                .map(|n| n.saturating_sub(cache_read))
                .or_else(|| u.get("prompt_cache_miss_tokens").and_then(Value::as_u64))
                .unwrap_or(0),
            output_tokens: completion_tokens,
            cache_read_tokens: cache_read,
            cache_write_tokens: 0,
            reasoning_tokens,
        };
        if usage.total_tokens() > 0 {
            out.push(StreamChunk::Usage { usage });
        }
    }

    if let Some(choice) = val.pointer("/choices/0") {
        if let Some(delta) = choice.get("delta") {
            if let Some(r) = delta
                .get("reasoning_content")
                .or_else(|| delta.get("reasoning"))
                .and_then(|v| v.as_str())
            {
                if !r.is_empty() {
                    out.push(StreamChunk::ReasoningDelta {
                        index: 0,
                        delta: r.to_string(),
                    });
                }
            }
            if let Some(c) = delta.get("content").and_then(|v| v.as_str()) {
                if !c.is_empty() {
                    out.push(StreamChunk::TextDelta {
                        index: 1,
                        delta: c.to_string(),
                    });
                }
            }
            if let Some(tcs) = delta.get("tool_calls").and_then(|v| v.as_array()) {
                for (position, tc) in tcs.iter().enumerate() {
                    // Some compatible endpoints send a complete array without
                    // streaming indices. Don't collapse all its calls into slot 0.
                    let idx = 2 + tc.get("index").and_then(|v| v.as_u64()).map_or(position, |n| n as usize);
                    if let (Some(id), Some(name)) = (
                        tc.get("id").and_then(|v| v.as_str()),
                        tc.pointer("/function/name").and_then(|v| v.as_str()),
                    ) {
                        if !id.is_empty() && !name.is_empty() {
                            out.push(StreamChunk::ToolCallStart {
                                index: idx,
                                id: id.to_string(),
                                name: name.to_string(),
                            });
                        }
                    }
                    if let Some(args) = tc.pointer("/function/arguments").and_then(|v| v.as_str()) {
                        if !args.is_empty() {
                            out.push(StreamChunk::ToolCallDelta {
                                index: idx,
                                arguments_delta: args.to_string(),
                            });
                        }
                    }
                }
            }
        }
        if let Some(fr) = choice.get("finish_reason").and_then(|v| v.as_str()) {
            let reason = match fr {
                "tool_calls" => FinishReason::ToolCalls,
                "length" => FinishReason::MaxTokens,
                _ => FinishReason::Stop,
            };
            out.push(StreamChunk::Finish { reason });
        }
    }

    Ok(out)
}

pub async fn stream_openai_completions(
    http: reqwest::Client,
    base_url: String,
    auth: ResolvedHeaders,
    request: GenerateRequest,
    cancel: CancellationToken,
) -> Result<ChunkStream, LlmError> {
    let url = chat_completions_url(&base_url);
    let body = Arc::new(serialize_openai_request(&request));
    let auth_headers = Arc::new(auth.headers);

    // Rebuild the request for every attempt: a POST body cannot be replayed.
    retry::retry_stream(&cancel, retry::MAX_STREAM_ATTEMPTS, {
        let attempt_cancel = cancel.clone();
        move || {
            let http = http.clone();
            let url = url.clone();
            let body = Arc::clone(&body);
            let auth_headers = Arc::clone(&auth_headers);
            let cancel = attempt_cancel.clone();
            async move {
                let mut req = http
                    .post(&url)
                    .header("content-type", "application/json")
                    .header("user-agent", "JingJingAcademy/0.1.0");
                for (k, v) in auth_headers.iter() {
                    req = req.header(k.as_str(), v.as_str());
                }

                let resp = match tokio::select! {
                    _ = cancel.cancelled() => {
                        return Err(retry::AttemptFailure::fatal(LlmError::new(
                            LlmFailureCode::Aborted,
                            "Aborted",
                        )));
                    }
                    res = req.json(&*body).send() => res,
                } {
                    Ok(resp) => resp,
                    Err(e) => {
                        return Err(retry::AttemptFailure::new(
                            LlmError::new(LlmFailureCode::Transport, e.to_string()),
                            retry::is_transient_reqwest_error(&e),
                        ));
                    }
                };

                let status = resp.status();
                if !status.is_success() {
                    let err_text = crate::http_body::read_error_body_capped(resp, crate::http_body::MAX_ERROR_BODY_BYTES).await;
                    let code = classify_openai_http_failure(status.as_u16(), &err_text);
                    return Err(retry::AttemptFailure::new(
                        LlmError::new(code, format!("HTTP {status}: {err_text}")),
                        retry::is_retryable_status(status),
                    ));
                }

                Ok(spawn_openai_stream(resp, cancel))
            }
        }
    })
    .await
}

/// Spawns the SSE reader for one successful response and returns its chunk stream.
fn spawn_openai_stream(resp: reqwest::Response, cancel: CancellationToken) -> ChunkStream {
    let (tx, rx) = mpsc::channel::<Result<StreamChunk, LlmError>>(64);
    let mut byte_stream = resp.bytes_stream();

    tokio::spawn(async move {
        let mut raw_buf: Vec<u8> = Vec::new();
        let mut finished = false;
        loop {
            let next_item = tokio::select! {
                _ = tx.closed() => return,
                _ = cancel.cancelled() => {
                    let _ = tx.send(Err(LlmError::new(LlmFailureCode::Aborted, "Aborted"))).await;
                    break;
                }
                item = tokio::time::timeout(std::time::Duration::from_secs(90), byte_stream.next()) => match item {
                    Ok(item) => item,
                    Err(_) => {
                        let _ = tx.send(Err(LlmError::new(LlmFailureCode::Transport, "SSE 空闲读取超时（90秒）"))).await;
                        break;
                    }
                },
            };
            // Terminate the last partial line on EOF and use the same parser.
            let eof = next_item.is_none();
            match next_item {
                Some(Ok(bytes)) => {
                    if raw_buf.len().saturating_add(bytes.len()) > 4 * 1024 * 1024 {
                        let _ = tx.send(Err(LlmError::new(LlmFailureCode::Transport, "SSE 行缓冲超过 4 MiB 上限"))).await;
                        break;
                    }
                    raw_buf.extend_from_slice(&bytes);
                }
                Some(Err(e)) => {
                    let _ = tx.send(Err(LlmError::new(LlmFailureCode::Transport, e.to_string()))).await;
                    break;
                }
                None => raw_buf.push(b'\n'),
            }
            let mut consumed = 0usize;
            while let Some(rel) = raw_buf[consumed..].iter().position(|&b| b == b'\n') {
                let pos = consumed + rel;
                let line = String::from_utf8_lossy(&raw_buf[consumed..pos]);
                consumed = pos + 1;
                if let Some(rest) = line.trim().strip_prefix("data:") {
                    let data = rest.trim();
                    if data == "[DONE]" {
                        if !finished {
                            let _ = tx
                                .send(Ok(StreamChunk::Finish {
                                    reason: FinishReason::Stop,
                                }))
                                .await;
                        }
                        return;
                    }
                    match parse_openai_sse_data(data) {
                        Ok(chunks) => {
                            for c in chunks {
                                if matches!(c, StreamChunk::Finish { .. }) {
                                    finished = true;
                                }
                                if tx.send(Ok(c)).await.is_err() {
                                    return;
                                }
                            }
                        }
                        Err(e) => {
                            let _ = tx.send(Err(e)).await;
                            return;
                        }
                    }
                }
            }
            raw_buf.drain(..consumed);
            if raw_buf.len() > 2 * 1024 * 1024 {
                let _ = tx.send(Err(LlmError::new(LlmFailureCode::Transport, "SSE 单行超过 2 MiB 上限"))).await;
                break;
            }
            if eof && !finished {
                let _ = tx
                    .send(Err(LlmError::new(
                        LlmFailureCode::Transport,
                        "OpenAI-compatible SSE 在收到 finish_reason/[DONE] 前提前结束；输出可能被截断",
                    )))
                    .await;
            }
            if eof { break; }
        }
    });

    let stream = futures_util::stream::unfold(rx, |mut rx| async move {
        rx.recv().await.map(|item| (item, rx))
    });
    Box::pin(stream)
}

/// Classify non-success OpenAI-compatible HTTP replies. Context overflow is
/// commonly HTTP 400/413/422 (occasionally 429 with a context code), not only
/// provider-specific exceptions; without this mapping auto-compaction never
/// retried.
fn classify_openai_http_failure(status: u16, body: &str) -> LlmFailureCode {
    let lower = body.to_ascii_lowercase();
    let context_exceeded = [
        "context_length_exceeded", "context length", "context window", "maximum context",
        "max context", "prompt is too long", "prompt too long", "too many tokens",
        "reduce the length", "token limit", "input is too long",
    ].iter().any(|needle| lower.contains(needle));
    match status {
        401 | 403 => LlmFailureCode::Auth,
        402 => LlmFailureCode::Quota,
        429 if context_exceeded => LlmFailureCode::ContextWindowExceeded,
        429 => LlmFailureCode::RateLimit,
        400 | 413 | 422 if context_exceeded => LlmFailureCode::ContextWindowExceeded,
        400 | 404 | 409 | 413 | 422 => LlmFailureCode::InvalidRequest,
        s if s >= 500 => LlmFailureCode::Server,
        _ => LlmFailureCode::InvalidRequest,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn thinking_prefix_requires_the_exact_deepseek_beta_endpoint() {
        assert!(supports_thinking_prefix("https://api.deepseek.com/beta/"));
        assert!(supports_thinking_prefix("https://api.deepseek.com/beta/chat/completions"));
        for url in ["https://api.deepseek.com", "https://api.deepseek.com/anthropic",
            "https://opencode.ai/zen/go/v1", "https://example.com/beta"] {
            assert!(!supports_thinking_prefix(url));
        }
    }

    #[test]
    fn a_length_stop_during_thinking_is_recoverable_before_an_answer_or_tool() {
        let mut blocks = BlockAssembler::default();
        for chunk in parse_openai_sse_data(r#"{"choices":[{"delta":{"reasoning_content":"中间结果"},"finish_reason":"length"}]}"#).unwrap() {
            blocks.push(&chunk);
        }
        assert!(blocks.thinking_cut_short());
        blocks.push(&StreamChunk::TextDelta { index: 1, delta: " ".into() });
        assert!(blocks.thinking_cut_short());
        blocks.push(&StreamChunk::TextDelta { index: 1, delta: "正文".into() });
        assert!(!blocks.thinking_cut_short());
    }

    #[test]
    fn usage_placeholders_do_not_reset_the_meter_or_drop_deltas() {
        for placeholder in [json!(null), json!({}), json!({"prompt_tokens":0,"completion_tokens":0})] {
            let frame = json!({"usage":placeholder,"choices":[{"delta":{"reasoning_content":"思考"}}]});
            let chunks = parse_openai_sse_data(&frame.to_string()).unwrap();
            assert!(matches!(chunks.as_slice(), [StreamChunk::ReasoningDelta { delta, .. }] if delta == "思考"));
        }
    }

    #[test]
    fn usage_counts_cache_and_reasoning_once() {
        for data in [
            r#"{"usage":{"prompt_tokens":100,"prompt_tokens_details":{"cached_tokens":75},"prompt_cache_hit_tokens":75,"completion_tokens":20,"completion_tokens_details":{"reasoning_tokens":16}}}"#,
            r#"{"usage":{"prompt_tokens":100,"prompt_cache_hit_tokens":75,"prompt_cache_miss_tokens":25,"completion_tokens":20}}"#,
        ] {
            let chunks = parse_openai_sse_data(data).unwrap();
            let [StreamChunk::Usage { usage }] = chunks.as_slice() else { panic!("{chunks:?}") };
            assert_eq!(usage.total_tokens(), 120);
            assert_eq!(usage.cache_hit_rate(), 75.0);
        }
    }

    #[test]
    fn parses_openai_reasoning_and_tool_calls() {
        let chunks = parse_openai_sse_data(
            r#"{"choices":[{"delta":{"reasoning_content":"思考中","content":"你好","tool_calls":[{"index":0,"id":"tc_1","function":{"name":"commit_step","arguments":"{\"summary\":\"Step 1\"}"}}]}}]}"#,
        )
        .unwrap();
        assert_eq!(chunks.len(), 4);
    }

    #[test]
    fn parallel_calls_keep_separate_arguments_with_missing_indices_and_repeated_headers() {
        let mut blocks = BlockAssembler::default();
        for data in [
            r#"{"choices":[{"delta":{"tool_calls":[{"id":"a","function":{"name":"stage_read_exam","arguments":"{\"paperId\":"}},{"id":"b","function":{"name":"stage_read_exam","arguments":"{\"paperId\":"}}]}}]}"#,
            r#"{"choices":[{"delta":{"tool_calls":[{"index":1,"id":"b","function":{"name":"stage_read_exam","arguments":"\"B\"}"}},{"index":0,"function":{"arguments":"\"A\"}"}}]}}]}"#,
        ] {
            for chunk in parse_openai_sse_data(data).unwrap() {
                blocks.push(&chunk);
            }
        }
        let message = blocks.into_message();
        assert_eq!(message.content.len(), 2);
        for (block, (expected_id, paper)) in message.content.iter().zip([("a", "A"), ("b", "B")]) {
            let ContentBlock::ToolCall { id, arguments, .. } = block else { panic!() };
            assert_eq!(id, expected_id);
            assert_eq!(arguments, &json!({"paperId":paper}).to_string());
        }
    }

    #[test]
    fn classifies_openai_context_overflow_and_keeps_other_errors_distinct() {
        use crate::types::LlmFailureCode;
        for (status, body) in [
            (400u16, r#"{"error":{"code":"context_length_exceeded","message":"too long"}}"#),
            (413, "prompt is too long: maximum context length is 128000 tokens"),
            (422, "Input is too long for requested model"),
            (429, r#"{"error":{"code":"context_length_exceeded"}}"#),
        ] {
            assert_eq!(classify_openai_http_failure(status, body), LlmFailureCode::ContextWindowExceeded);
        }
        assert_eq!(classify_openai_http_failure(400, "invalid JSON field"), LlmFailureCode::InvalidRequest);
        assert_eq!(classify_openai_http_failure(429, "rate limit"), LlmFailureCode::RateLimit);
        assert_eq!(classify_openai_http_failure(503, "overloaded"), LlmFailureCode::Server);
        assert_eq!(classify_openai_http_failure(401, "bad key"), LlmFailureCode::Auth);
    }
}

#[cfg(test)]
pub(crate) mod timing_tests {
    use super::*;
    use std::io::{Read, Write};
    use std::time::Duration;

    // Real HTTP on loopback. Split a UTF-8 scalar across writes, optionally
    // keep the socket open after the last SSE event until the reader drops.
    pub(crate) async fn response(tail: &'static str, linger: bool) -> reqwest::Response {
        let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = server.local_addr().unwrap();
        std::thread::spawn(move || {
            let (mut conn, _) = server.accept().unwrap();
            conn.set_read_timeout(Some(Duration::from_secs(3))).unwrap();
            let mut buf = [0; 1024];
            assert!(conn.read(&mut buf).unwrap() > 0);
            conn.write_all(b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\n").unwrap();
            let split = tail.find('鲸').map_or(1, |i| i + 1);
            conn.write_all(&tail.as_bytes()[..split]).unwrap();
            std::thread::sleep(Duration::from_millis(12));
            conn.write_all(&tail.as_bytes()[split..]).unwrap();
            if linger { let _ = conn.read(&mut buf); }
        });
        reqwest::Client::builder().no_proxy().build().unwrap()
            .get(format!("http://{addr}/")).send().await.unwrap()
    }

    #[tokio::test]
    async fn done_at_eof_and_on_open_connection_finishes_once() {
        for (tail, linger) in [
            ("data: {\"choices\":[{\"delta\":{\"content\":\"鲸\"}}]}\r\n\r\ndata: [DONE]", false),
            ("data: {\"choices\":[{\"delta\":{\"content\":\"鲸\"}}]}\n\ndata: [DONE]\n\n", true),
        ] {
            let stream = spawn_openai_stream(response(tail, linger).await, CancellationToken::new());
            let items = tokio::time::timeout(Duration::from_secs(1), stream.collect::<Vec<_>>()).await.unwrap();
            assert!(matches!(items.as_slice(), [Ok(StreamChunk::TextDelta { delta, .. }), Ok(StreamChunk::Finish { .. })] if delta == "鲸"), "{items:?}");
        }
    }

    #[tokio::test]
    async fn truncation_cancellation_and_usage_after_finish() {
        let resp = response("data: {\"choices\":[{\"finish_reason\":\"stop\"}]}\n\ndata: {\"usage\":{\"completion_tokens\":3}}\n\ndata: [DONE]\n", false).await;
        let chunks = spawn_openai_stream(resp, CancellationToken::new()).collect::<Vec<_>>().await;
        assert!(matches!(chunks.as_slice(), [Ok(StreamChunk::Finish { .. }), Ok(StreamChunk::Usage { .. })]));
        let mut stream = spawn_openai_stream(response(": ping\n\n", false).await, CancellationToken::new());
        assert!(matches!(stream.next().await.unwrap().unwrap_err().code, LlmFailureCode::Transport));
        let cancel = CancellationToken::new();
        let mut stream = spawn_openai_stream(response(": ping\n\n", true).await, cancel.clone());
        cancel.cancel();
        let err = tokio::time::timeout(Duration::from_secs(1), stream.next()).await.unwrap().unwrap().unwrap_err();
        assert!(matches!(err.code, LlmFailureCode::Aborted));
    }
}
