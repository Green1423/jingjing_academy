use crate::types::*;
use crate::ChunkStream;
use crate::retry;
use futures_util::StreamExt;
use kernel_auth::ResolvedHeaders;
use serde_json::{json, Value};
use std::sync::Arc;
use tokio::sync::mpsc;
use tokio_util::sync::CancellationToken;

fn messages_api_url(base_url: &str) -> String {
    let trimmed = base_url.trim_end_matches('/');
    if trimmed.ends_with("/v1") {
        format!("{trimmed}/messages")
    } else {
        format!("{trimmed}/v1/messages")
    }
}

pub fn serialize_anthropic_request(req: &GenerateRequest, is_deepseek: bool) -> Value {
    let mut leading_system_blocks: Vec<Value> = Vec::new();
    let mut wire_messages: Vec<Value> = Vec::new();
    let mut seen_non_system = false;

    for msg in &req.messages {
        match msg.role {
            MessageRole::System => {
                let text = msg.plain_text();
                if text.trim().is_empty() {
                    continue;
                }
                if !seen_non_system {
                    leading_system_blocks.push(json!({ "type": "text", "text": text }));
                } else if is_deepseek {
                    // Preserve KV-cache prefix: emit incremental system updates in-history
                    wire_messages.push(json!({
                        "role": "system",
                        "content": [{ "type": "text", "text": text }]
                    }));
                } else {
                    // Wrap mid-conversation system updates in <system-reminder> user message
                    wire_messages.push(json!({
                        "role": "user",
                        "content": [{
                            "type": "text",
                            "text": format!("<system-reminder>\n{text}\n</system-reminder>")
                        }]
                    }));
                }
            }
            MessageRole::Developer => {
                seen_non_system = true;
                let text = msg.plain_text();
                if !text.trim().is_empty() {
                    wire_messages.push(json!({
                        "role": "user",
                        "content": [{ "type": "text", "text": text }]
                    }));
                }
            }
            MessageRole::User => {
                seen_non_system = true;
                let blocks: Vec<Value> = msg
                    .content
                    .iter()
                    .filter_map(|b| match b {
                        ContentBlock::Text { text } => Some(json!({ "type": "text", "text": text })),
                        ContentBlock::Image {
                            media_type,
                            base64_data,
                        } => Some(json!({
                            "type": "image",
                            "source": {
                                "type": "base64",
                                "media_type": media_type,
                                "data": base64_data
                            }
                        })),
                        _ => None,
                    })
                    .collect();
                if !blocks.is_empty() {
                    wire_messages.push(json!({ "role": "user", "content": blocks }));
                }
            }
            MessageRole::Assistant => {
                seen_non_system = true;
                let blocks: Vec<Value> = msg
                    .content
                    .iter()
                    .filter_map(|b| match b {
                        ContentBlock::Reasoning { text, signature } => {
                            let mut obj = json!({ "type": "thinking", "thinking": text });
                            if let Some(sig) = signature {
                                obj["signature"] = json!(sig);
                            }
                            Some(obj)
                        }
                        ContentBlock::Text { text } => Some(json!({ "type": "text", "text": text })),
                        ContentBlock::ToolCall {
                            id,
                            name,
                            arguments,
                        } => {
                            let input: Value = serde_json::from_str(arguments)
                                .unwrap_or_else(|_| json!({}));
                            Some(json!({
                                "type": "tool_use",
                                "id": id,
                                "name": name,
                                "input": input
                            }))
                        }
                        ContentBlock::Image { .. } => None,
                    })
                    .collect();
                if !blocks.is_empty() {
                    wire_messages.push(json!({ "role": "assistant", "content": blocks }));
                }
            }
            MessageRole::Tool => {
                seen_non_system = true;
                let tool_use_id = msg.tool_call_id.clone().unwrap_or_default();
                let mut block = json!({
                    "type": "tool_result",
                    "tool_use_id": tool_use_id,
                    "content": msg.plain_text()
                });
                if msg.is_error == Some(true) {
                    block["is_error"] = json!(true);
                }
                // Merge adjacent tool results into one user turn per Anthropic spec
                let should_merge = wire_messages
                    .last()
                    .and_then(|m| m.get("role"))
                    .and_then(|r| r.as_str())
                    == Some("user");
                if should_merge {
                    if let Some(arr) = wire_messages
                        .last_mut()
                        .and_then(|m| m.get_mut("content"))
                        .and_then(|c| c.as_array_mut())
                    {
                        arr.push(block);
                        continue;
                    }
                }
                wire_messages.push(json!({
                    "role": "user",
                    "content": [block]
                }));
            }
        }
    }

    // Defensive sanitizer: guarantees every assistant `tool_use` block is IMMEDIATELY
    // followed by a `user` message whose `tool_result` blocks cover ALL `tool_use` IDs
    // (and places `tool_result` blocks BEFORE any text/reminder blocks in that `user` turn).
    let wire_messages = sanitize_anthropic_wire_messages(wire_messages);

    let mut body = json!({
        "model": req.model,
        "max_tokens": req.max_tokens,
        "stream": true,
        "messages": wire_messages
    });

    if !leading_system_blocks.is_empty() {
        body["system"] = Value::Array(leading_system_blocks);
    }

    if !req.tools.is_empty() {
        let tools: Vec<Value> = req
            .tools
            .iter()
            .map(|t| {
                json!({
                    "name": t.name,
                    "description": t.description,
                    "input_schema": t.parameters
                })
            })
            .collect();
        body["tools"] = Value::Array(tools);
    }
    // Anthropic prompt caching: stable leading system instructions and the
    // final tool schema are safe prefix breakpoints. Do not send this
    // Anthropic-specific field to DeepSeek's compatible endpoint.
    if !is_deepseek {
        if let Some(last_system) = body
            .get_mut("system")
            .and_then(Value::as_array_mut)
            .and_then(|blocks| blocks.last_mut())
        {
            last_system["cache_control"] = json!({ "type": "ephemeral" });
        }
        if let Some(last_tool) = body
            .get_mut("tools")
            .and_then(Value::as_array_mut)
            .and_then(|tools| tools.last_mut())
        {
            last_tool["cache_control"] = json!({ "type": "ephemeral" });
        }
    }

    // Dynamic reasoning effort mapping (supports full provider-reported effort spectrum)
    match req.reasoning_effort {
        ReasoningEffort::Off => {
            if is_deepseek {
                body["thinking"] = json!({ "type": "disabled" });
            }
        }
        effort => {
            if is_deepseek {
                let effort_str = match effort {
                    ReasoningEffort::Minimal | ReasoningEffort::Low => "low",
                    ReasoningEffort::Medium | ReasoningEffort::High => "high",
                    ReasoningEffort::Xhigh | ReasoningEffort::Max => "max",
                    ReasoningEffort::Off => "off",
                };
                body["thinking"] = json!({ "type": "enabled" });
                body["output_config"] = json!({ "effort": effort_str });
            } else {
                let budget = match effort {
                    ReasoningEffort::Minimal => 1024,
                    ReasoningEffort::Low => 2048,
                    ReasoningEffort::Medium => 4096,
                    ReasoningEffort::High => 8192,
                    ReasoningEffort::Xhigh => 12288,
                    ReasoningEffort::Max => 16384,
                    ReasoningEffort::Off => 0,
                };
                // max_tokens is the caller's ceiling. Keep room for the answer
                // without silently exceeding a gateway's advertised limit.
                if req.max_tokens > 1024 {
                    let answer = (req.max_tokens / 4).clamp(1, 4096);
                    let budget = budget.min((req.max_tokens - answer).max(1024));
                    body["thinking"] = json!({ "type": "enabled", "budget_tokens": budget });
                }
            }
        }
    }

    body
}

fn sanitize_anthropic_wire_messages(messages: Vec<Value>) -> Vec<Value> {
    // Pass 1: Merge consecutive `user` messages so split reminder + tool_result turns unify
    let mut merged: Vec<Value> = Vec::with_capacity(messages.len());
    for msg in messages {
        let is_user = msg.get("role").and_then(|r| r.as_str()) == Some("user");
        let prev_is_user = merged
            .last()
            .and_then(|m| m.get("role"))
            .and_then(|r| r.as_str())
            == Some("user");
        if is_user && prev_is_user {
            if let (Some(prev_arr), Some(cur_arr)) = (
                merged
                    .last_mut()
                    .and_then(|m| m.get_mut("content"))
                    .and_then(|c| c.as_array_mut()),
                msg.get("content").and_then(|c| c.as_array()),
            ) {
                prev_arr.extend(cur_arr.iter().cloned());
                continue;
            }
        }
        merged.push(msg);
    }

    // Pass 2: For every assistant message containing `tool_use` IDs, ensure the very next
    // message is a `user` message with `tool_result` blocks FIRST covering every ID.
    let mut out: Vec<Value> = Vec::with_capacity(merged.len());
    let mut i = 0;
    while i < merged.len() {
        let cur = merged[i].clone();
        let is_assistant = cur.get("role").and_then(|r| r.as_str()) == Some("assistant");
        if !is_assistant {
            out.push(cur);
            i += 1;
            continue;
        }

        let tool_use_ids: Vec<String> = cur
            .get("content")
            .and_then(|c| c.as_array())
            .map(|arr| {
                arr.iter()
                    .filter(|b| b.get("type").and_then(|t| t.as_str()) == Some("tool_use"))
                    .filter_map(|b| b.get("id").and_then(|id| id.as_str()).map(String::from))
                    .collect()
            })
            .unwrap_or_default();

        out.push(cur);
        i += 1;

        if tool_use_ids.is_empty() {
            continue;
        }

        let next_is_user = i < merged.len()
            && merged[i].get("role").and_then(|r| r.as_str()) == Some("user");

        if next_is_user {
            let next_msg = merged[i].clone();
            i += 1;
            let blocks = next_msg
                .get("content")
                .and_then(|c| c.as_array())
                .cloned()
                .unwrap_or_default();

            let mut results: Vec<Value> = Vec::new();
            let mut others: Vec<Value> = Vec::new();
            for blk in blocks {
                if blk.get("type").and_then(|t| t.as_str()) == Some("tool_result") {
                    results.push(blk);
                } else {
                    others.push(blk);
                }
            }

            for tid in &tool_use_ids {
                let exists = results.iter().any(|r| {
                    r.get("tool_use_id").and_then(|v| v.as_str()) == Some(tid.as_str())
                });
                if !exists {
                    results.push(json!({
                        "type": "tool_result",
                        "tool_use_id": tid,
                        "content": "Tool execution was interrupted or skipped.",
                        "is_error": true
                    }));
                }
            }

            // Anthropic requires all `tool_result` blocks first, then any trailing user text/reminders
            results.extend(others);
            out.push(json!({ "role": "user", "content": results }));
        } else {
            let synthetic: Vec<Value> = tool_use_ids
                .iter()
                .map(|tid| {
                    json!({
                        "type": "tool_result",
                        "tool_use_id": tid,
                        "content": "Tool execution was interrupted or skipped.",
                        "is_error": true
                    })
                })
                .collect();
            out.push(json!({ "role": "user", "content": synthetic }));
        }
    }

    out
}

pub fn parse_anthropic_sse_event(
    event_type: &str,
    data: &str,
    usage_acc: &mut TokenUsage,
    stop_reason_acc: &mut Option<FinishReason>,
) -> Result<Vec<StreamChunk>, LlmError> {
    let val: Value = serde_json::from_str(data)
        .map_err(|e| LlmError::new(LlmFailureCode::InvalidRequest, format!("Bad SSE JSON: {e}")))?;

    let mut out = Vec::new();
    match event_type {
        "message_start" => {
            if let Some(u) = val.pointer("/message/usage") {
                usage_acc.input_tokens = u.get("input_tokens").and_then(|v| v.as_u64()).unwrap_or(0);
                usage_acc.cache_read_tokens = u
                    .get("cache_read_input_tokens")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(0);
                usage_acc.cache_write_tokens = u
                    .get("cache_creation_input_tokens")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(0);
                out.push(StreamChunk::Usage {
                    usage: usage_acc.clone(),
                });
            }
        }
        "content_block_start" => {
            let idx = val.get("index").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
            if let Some(cb) = val.get("content_block") {
                if cb.get("type").and_then(|v| v.as_str()) == Some("tool_use") {
                    let id = cb
                        .get("id")
                        .and_then(|v| v.as_str())
                        .unwrap_or_default()
                        .to_string();
                    let name = cb
                        .get("name")
                        .and_then(|v| v.as_str())
                        .unwrap_or_default()
                        .to_string();
                    out.push(StreamChunk::ToolCallStart {
                        index: idx,
                        id,
                        name,
                    });
                }
            }
        }
        "content_block_delta" => {
            let idx = val.get("index").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
            if let Some(delta) = val.get("delta") {
                match delta.get("type").and_then(|v| v.as_str()) {
                    Some("text_delta") => {
                        if let Some(t) = delta.get("text").and_then(|v| v.as_str()) {
                            out.push(StreamChunk::TextDelta {
                                index: idx,
                                delta: t.to_string(),
                            });
                        }
                    }
                    Some("thinking_delta") => {
                        if let Some(t) = delta.get("thinking").and_then(|v| v.as_str()) {
                            out.push(StreamChunk::ReasoningDelta {
                                index: idx,
                                delta: t.to_string(),
                            });
                        }
                    }
                    Some("signature_delta") => {
                        if let Some(s) = delta.get("signature").and_then(|v| v.as_str()) {
                            out.push(StreamChunk::SignatureDelta {
                                index: idx,
                                signature: s.to_string(),
                            });
                        }
                    }
                    Some("input_json_delta") => {
                        if let Some(pj) = delta.get("partial_json").and_then(|v| v.as_str()) {
                            out.push(StreamChunk::ToolCallDelta {
                                index: idx,
                                arguments_delta: pj.to_string(),
                            });
                        }
                    }
                    _ => {}
                }
            }
        }
        "message_delta" => {
            if let Some(u) = val.get("usage") {
                if let Some(out_toks) = u.get("output_tokens").and_then(|v| v.as_u64()) {
                    usage_acc.output_tokens = out_toks;
                }
                if let Some(cr) = u.get("cache_read_input_tokens").and_then(|v| v.as_u64()) {
                    usage_acc.cache_read_tokens = cr;
                }
                out.push(StreamChunk::Usage {
                    usage: usage_acc.clone(),
                });
            }
            if let Some(sr) = val.pointer("/delta/stop_reason").and_then(|v| v.as_str()) {
                *stop_reason_acc = Some(match sr {
                    "tool_use" => FinishReason::ToolCalls,
                    "max_tokens" => FinishReason::MaxTokens,
                    _ => FinishReason::Stop,
                });
            }
        }
        "message_stop" => {
            let reason = stop_reason_acc.clone().unwrap_or(FinishReason::Stop);
            out.push(StreamChunk::Finish { reason });
        }
        "error" => {
            let msg = val
                .pointer("/error/message")
                .and_then(|v| v.as_str())
                .unwrap_or("Unknown Anthropic stream error");
            let kind = val
                .pointer("/error/type")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let code = match kind {
                "rate_limit_error" => LlmFailureCode::RateLimit,
                "authentication_error" => LlmFailureCode::Auth,
                "overloaded_error" | "api_error" => LlmFailureCode::Server,
                _ => LlmFailureCode::InvalidRequest,
            };
            return Err(LlmError::new(code, msg));
        }
        _ => {}
    }

    Ok(out)
}

pub async fn stream_anthropic_messages(
    http: reqwest::Client,
    base_url: String,
    auth: ResolvedHeaders,
    request: GenerateRequest,
    is_deepseek: bool,
    cancel: CancellationToken,
) -> Result<ChunkStream, LlmError> {
    let url = messages_api_url(&base_url);
    let body = Arc::new(serialize_anthropic_request(&request, is_deepseek));
    let session_id = request.session_id.clone();
    let auth_headers = Arc::new(auth.headers);
    let revoked = auth.revoked.clone();

    // Rebuild the request for every attempt: a POST body cannot be replayed.
    retry::retry_stream(&cancel, retry::MAX_STREAM_ATTEMPTS, {
        let attempt_cancel = cancel.clone();
        move || {
            let http = http.clone();
            let url = url.clone();
            let body = Arc::clone(&body);
            let session_id = session_id.clone();
            let auth_headers = Arc::clone(&auth_headers);
            let revoked = revoked.clone();
            let cancel = attempt_cancel.clone();
            async move {
                let mut req = http
                    .post(&url)
                    .header("content-type", "application/json")
                    .header("anthropic-version", "2023-06-01")
                    .header("user-agent", "JingJingAcademy/0.1.0");

                if let Some(sid) = &session_id {
                    if is_deepseek {
                        req = req.header("x-deepseek-harness-session-id", sid);
                    }
                }
                for (k, v) in auth_headers.iter() {
                    req = req.header(k.as_str(), v.as_str());
                }

                let resp = match tokio::select! {
                    _ = cancel.cancelled() => {
                        return Err(retry::AttemptFailure::fatal(LlmError::new(
                            LlmFailureCode::Aborted,
                            "Request cancelled",
                        )));
                    }
                    _ = revoked.cancelled() => {
                        return Err(retry::AttemptFailure::fatal(LlmError::new(
                            LlmFailureCode::Auth,
                            "Account signed out",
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
                    let code = match status.as_u16() {
                        401 | 403 => LlmFailureCode::Auth,
                        402 => LlmFailureCode::Quota,
                        429 => LlmFailureCode::RateLimit,
                        400 | 413 => {
                            if err_text.to_lowercase().contains("context") {
                                LlmFailureCode::ContextWindowExceeded
                            } else {
                                LlmFailureCode::InvalidRequest
                            }
                        }
                        s if s >= 500 => LlmFailureCode::Server,
                        _ => LlmFailureCode::Transport,
                    };
                    return Err(retry::AttemptFailure::new(
                        LlmError::new(code, format!("HTTP {status}: {err_text}")),
                        retry::is_retryable_status(status),
                    ));
                }

                Ok(spawn_anthropic_stream(resp, cancel, revoked))
            }
        }
    })
    .await
}

/// Spawns the Anthropic SSE reader for one successful response.
fn spawn_anthropic_stream(
    resp: reqwest::Response,
    cancel: CancellationToken,
    revoked: CancellationToken,
) -> ChunkStream {
    let (tx, rx) = mpsc::channel::<Result<StreamChunk, LlmError>>(64);
    let mut byte_stream = resp.bytes_stream();

    tokio::spawn(async move {
        let mut raw_buf: Vec<u8> = Vec::new();
        let mut current_event = String::new();
        let mut current_data = String::new();
        let mut usage_acc = TokenUsage::default();
        let mut stop_reason = None;
        let mut finished = false;

        loop {
            let next_item = tokio::select! {
                _ = tx.closed() => return,
                _ = cancel.cancelled() => {
                    let _ = tx.send(Err(LlmError::new(LlmFailureCode::Aborted, "Aborted"))).await;
                    break;
                }
                _ = revoked.cancelled() => {
                    let _ = tx.send(Err(LlmError::new(LlmFailureCode::Auth, "Session revoked"))).await;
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

            match next_item {
                Some(Ok(bytes)) => {
                    if raw_buf.len().saturating_add(bytes.len()) > 4 * 1024 * 1024 {
                        let _ = tx.send(Err(LlmError::new(LlmFailureCode::Transport, "SSE 行缓冲超过 4 MiB 上限"))).await;
                        break;
                    }
                    raw_buf.extend_from_slice(&bytes);
                    let mut consumed = 0usize;
                    while let Some(rel) = raw_buf[consumed..].iter().position(|&b| b == b'\n') {
                        let pos = consumed + rel;
                        let mut line_bytes: Vec<u8> = raw_buf[consumed..=pos].to_vec();
                        consumed = pos + 1;
                        if line_bytes.ends_with(b"\n") {
                            line_bytes.pop();
                        }
                        if line_bytes.ends_with(b"\r") {
                            line_bytes.pop();
                        }
                        let line = String::from_utf8_lossy(&line_bytes).into_owned();

                        if line.is_empty() {
                            if !current_data.is_empty() {
                                let ev = if current_event.is_empty() {
                                    "message"
                                } else {
                                    current_event.as_str()
                                };
                                match parse_anthropic_sse_event(
                                    ev,
                                    &current_data,
                                    &mut usage_acc,
                                    &mut stop_reason,
                                ) {
                                    Ok(chunks) => {
                                        for c in chunks {
                                            if matches!(c, StreamChunk::Finish { .. }) { finished = true; }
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
                                if finished { return; }
                                current_event.clear();
                                current_data.clear();
                            }
                        } else if let Some(rest) = line.strip_prefix("event:") {
                            current_event = rest.trim().to_string();
                        } else if let Some(rest) = line.strip_prefix("data:") {
                            if !current_data.is_empty() {
                                current_data.push('\n');
                            }
                            current_data.push_str(rest.trim_start());
                            if current_data.len() > 2 * 1024 * 1024 {
                                let _ = tx.send(Err(LlmError::new(LlmFailureCode::Transport, "SSE 事件数据超过 2 MiB 上限"))).await;
                                return;
                            }
                        }
                    }
                    raw_buf.drain(..consumed);
                    if raw_buf.len() > 2 * 1024 * 1024 {
                        let _ = tx.send(Err(LlmError::new(LlmFailureCode::Transport, "SSE 单行超过 2 MiB 上限"))).await;
                        break;
                    }
                }
                Some(Err(e)) => {
                    let _ = tx
                        .send(Err(LlmError::new(LlmFailureCode::Transport, e.to_string())))
                        .await;
                    break;
                }
                None => {
                    if !raw_buf.is_empty() {
                        let line = String::from_utf8_lossy(&raw_buf).trim_end_matches('\r').to_string();
                        if let Some(rest) = line.strip_prefix("event:") {
                            current_event = rest.trim().to_string();
                        } else if let Some(rest) = line.strip_prefix("data:") {
                            if !current_data.is_empty() {
                                current_data.push('\n');
                            }
                            current_data.push_str(rest.trim_start());
                        }
                    }
                    if !current_data.is_empty() {
                        let ev = if current_event.is_empty() {
                            "message"
                        } else {
                            current_event.as_str()
                        };
                        if let Ok(chunks) = parse_anthropic_sse_event(
                            ev,
                            &current_data,
                            &mut usage_acc,
                            &mut stop_reason,
                        ) {
                            for c in chunks {
                                if matches!(c, StreamChunk::Finish { .. }) { finished = true; }
                                if tx.send(Ok(c)).await.is_err() {
                                    return;
                                }
                            }
                        }
                    }
                    if !finished {
                        let _ = tx
                            .send(Err(LlmError::new(
                                LlmFailureCode::Transport,
                                "Anthropic SSE 在收到 message_stop 前提前结束；输出可能被截断",
                            )))
                            .await;
                    }
                    break;
                }
            }
        }
    });

    let stream = futures_util::stream::unfold(rx, |mut rx| async move {
        rx.recv().await.map(|item| (item, rx))
    });
    Box::pin(stream)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_thinking_text_and_tool_use_sse() {
        let mut usage = TokenUsage::default();
        let mut stop = None;

        let c1 = parse_anthropic_sse_event(
            "message_start",
            r#"{"type":"message_start","message":{"usage":{"input_tokens":1200,"cache_read_input_tokens":800}}}"#,
            &mut usage,
            &mut stop,
        )
        .unwrap();
        assert_eq!(c1.len(), 1);
        assert_eq!(usage.cache_read_tokens, 800);

        let c2 = parse_anthropic_sse_event(
            "content_block_delta",
            r#"{"index":0,"delta":{"type":"thinking_delta","thinking":"先验证方差"}}"#,
            &mut usage,
            &mut stop,
        )
        .unwrap();
        assert!(matches!(&c2[0], StreamChunk::ReasoningDelta { delta, .. } if delta == "先验证方差"));

        let c3 = parse_anthropic_sse_event(
            "content_block_start",
            r#"{"index":1,"content_block":{"type":"tool_use","id":"call_1","name":"commit_step"}}"#,
            &mut usage,
            &mut stop,
        )
        .unwrap();
        assert!(matches!(&c3[0], StreamChunk::ToolCallStart { name, .. } if name == "commit_step"));
    }

    #[test]
    fn sanitizes_interleaved_reminder_and_orphaned_tool_use() {
        let req = GenerateRequest {
            provider: "deepseek-official".into(),
            model: "deepseek-flash".into(),
            messages: vec![
                Message::user("用 PPT 讲讲感知机"),
                Message {
                    role: MessageRole::Assistant,
                    content: vec![
                        ContentBlock::ToolCall {
                            id: "call_stage".into(),
                            name: "open_teaching_stage".into(),
                            arguments: r#"{"stage":"slide","reason":"ppt"}"#.into(),
                        },
                        ContentBlock::ToolCall {
                            id: "call_orphan".into(),
                            name: "web_search".into(),
                            arguments: r#"{"query":"perceptron"}"#.into(),
                        },
                    ],
                    tool_call_id: None,
                    is_error: None,
                    source_kind: None,
                },
                // Buggy order that used to cause HTTP 400: reminder pushed BEFORE tool_result!
                Message::user_reminder("teaching-mode-skill", "<system-reminder>skill</system-reminder>"),
                Message::tool_result("call_stage", "ok", false),
            ],
            tools: vec![],
            max_tokens: 4096,
            reasoning_effort: ReasoningEffort::High,
            session_id: None,
        };

        let body = serialize_anthropic_request(&req, true);
        let msgs = body["messages"].as_array().unwrap();
        // messages[0] = user, messages[1] = assistant(tool_use x2), messages[2] = unified user(tool_result x2 FIRST, reminder text AFTER)
        assert_eq!(msgs.len(), 3);
        let blocks = msgs[2]["content"].as_array().unwrap();
        assert_eq!(blocks[0]["type"], "tool_result");
        assert_eq!(blocks[0]["tool_use_id"], "call_stage");
        assert_eq!(blocks[1]["type"], "tool_result");
        assert_eq!(blocks[1]["tool_use_id"], "call_orphan");
        assert_eq!(blocks[2]["type"], "text");
    }

    #[test]
    fn thinking_budget_leaves_answer_room_without_raising_the_request_limit() {
        for (max_tokens, budget) in [(16_384, 12_288), (8192, 6144), (1025, 1024), (1024, 0)] {
            let req = GenerateRequest {
                provider: "anthropic".into(),
                model: "test".into(),
                messages: vec![Message::user("question")],
                tools: vec![],
                max_tokens,
                reasoning_effort: ReasoningEffort::Max,
                session_id: None,
            };
            let wire = serialize_anthropic_request(&req, false);
            assert_eq!(wire["max_tokens"], max_tokens);
            assert_eq!(wire["thinking"]["budget_tokens"].as_u64().unwrap_or(0), budget);
            let compatible = serialize_anthropic_request(&req, true);
            assert_eq!(compatible["max_tokens"], max_tokens);
            assert_eq!(compatible["output_config"]["effort"], "max");
        }
    }

    #[test]
    fn anthropic_request_marks_only_final_system_and_tool_blocks_for_ephemeral_cache() {
        let req = GenerateRequest {
            provider: "anthropic".into(),
            model: "claude-test".into(),
            messages: vec![
                Message::system("stable system prefix"),
                Message::user("question"),
            ],
            tools: vec![
                ToolSchema {
                    name: "a_tool".into(),
                    description: "first".into(),
                    parameters: json!({ "type": "object" }),
                },
                ToolSchema {
                    name: "b_tool".into(),
                    description: "last".into(),
                    parameters: json!({ "type": "object" }),
                },
            ],
            max_tokens: 4096,
            reasoning_effort: ReasoningEffort::Low,
            session_id: None,
        };
        let native = serialize_anthropic_request(&req, false);
        assert_eq!(native["system"][0]["cache_control"]["type"], "ephemeral");
        assert!(native["tools"][0].get("cache_control").is_none());
        assert_eq!(native["tools"][1]["cache_control"]["type"], "ephemeral");
        let compatible = serialize_anthropic_request(&req, true);
        assert!(compatible["system"][0].get("cache_control").is_none());
        assert!(compatible["tools"][1].get("cache_control").is_none());
    }
}

#[cfg(test)]
#[tokio::test]
async fn message_stop_ends_even_if_http_connection_lingers() {
    let resp = crate::openai::timing_tests::response(
        "event: message_stop\r\ndata: {\"type\":\"message_stop\"}\r\n\r\n", true,
    ).await;
    let stream = spawn_anthropic_stream(resp, CancellationToken::new(), CancellationToken::new());
    let items = tokio::time::timeout(std::time::Duration::from_secs(1), stream.collect::<Vec<_>>()).await.unwrap();
    assert!(matches!(items.as_slice(), [Ok(StreamChunk::Finish { .. })]));
}
