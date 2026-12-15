//! Shared retry policy for every outbound HTTP call in `kernel-llm`.
//!
//! LLM streaming requests and model discovery both retry transient failures
//! with a small exponential backoff. Streaming retries are only allowed before
//! the first item has been handed to the caller: replaying a partially consumed
//! stream would duplicate text/reasoning/tool-call chunks.

use crate::types::{LlmError, LlmFailureCode, StreamChunk};
use crate::ChunkStream;
use futures_util::StreamExt;
use std::time::Duration;
use tokio_util::sync::CancellationToken;

/// Total attempts (initial try + retries) for one LLM inference request.
pub(crate) const MAX_STREAM_ATTEMPTS: usize = 3;
/// Total attempts per candidate URL for `/models` discovery. Discovery already
/// falls back across candidate URLs, so each candidate gets one retry only.
pub(crate) const MAX_DISCOVERY_ATTEMPTS: usize = 2;

/// Delay before retrying after 0-based `attempt` (the attempt that just failed):
/// 400ms / 900ms plus up to 20% jitter.
pub(crate) fn backoff_delay(attempt: usize) -> Duration {
    let base = backoff_base_ms(attempt);
    Duration::from_millis(base + jitter_ms(base / 5))
}

pub(crate) fn backoff_base_ms(attempt: usize) -> u64 {
    match attempt {
        0 => 400,
        1 => 900,
        _ => 900,
    }
}

/// True while another attempt is allowed after 0-based `attempt`.
pub(crate) fn attempts_remain(attempt: usize, max_attempts: usize) -> bool {
    attempt + 1 < max_attempts
}

/// HTTP statuses that a transient gateway/provider failure can produce.
pub(crate) fn is_retryable_status(status: reqwest::StatusCode) -> bool {
    matches!(status.as_u16(), 408 | 425 | 429 | 500 | 502 | 503 | 504)
}

/// Network-level reqwest failures: connect/timeout/request errors. HTTP status
/// errors and builder/redirect errors are not retried here.
pub(crate) fn is_transient_reqwest_error(err: &reqwest::Error) -> bool {
    err.is_timeout() || err.is_connect() || err.is_request()
}

/// Body-read failures on an otherwise successful response (connection reset
/// mid-body, timeout, decode interruption) are transient as well.
pub(crate) fn is_transient_response_error(err: &reqwest::Error) -> bool {
    is_transient_reqwest_error(err) || err.is_body() || err.is_decode()
}

/// Errors produced while reading a streaming response before its first item was
/// handed to the caller. Permanent/parse/auth failures are excluded.
pub(crate) fn is_retryable_stream_error(err: &LlmError) -> bool {
    matches!(
        err.code,
        LlmFailureCode::RateLimit
            | LlmFailureCode::Server
            | LlmFailureCode::Timeout
            | LlmFailureCode::Transport
    )
}

/// Failure of one request attempt, carrying whether retrying it is safe.
pub(crate) struct AttemptFailure {
    pub error: LlmError,
    pub retryable: bool,
}

impl AttemptFailure {
    pub fn new(error: LlmError, retryable: bool) -> Self {
        Self { error, retryable }
    }

    pub fn fatal(error: LlmError) -> Self {
        Self {
            error,
            retryable: false,
        }
    }
}

/// Sleeps for the retry backoff. Returns `false` immediately when `cancel` is
/// already cancelled or fires during the wait.
pub(crate) async fn wait_or_cancel(cancel: &CancellationToken, attempt: usize) -> bool {
    if cancel.is_cancelled() {
        return false;
    }
    tokio::select! {
        _ = cancel.cancelled() => false,
        _ = tokio::time::sleep(backoff_delay(attempt)) => true,
    }
}

/// Puts the first (already observed) stream item back in front of `rest`.
pub(crate) fn prepend_first(
    first: Result<StreamChunk, LlmError>,
    rest: ChunkStream,
) -> ChunkStream {
    Box::pin(futures_util::stream::iter(std::iter::once(first)).chain(rest))
}

/// Runs `start` (one complete HTTP attempt plus stream spawn) with retries.
///
/// The first stream item is awaited here *before* the stream is returned to the
/// caller. While waiting for it nothing has been produced yet, so a transient
/// transport/server failure can restart the attempt. Once an item is committed
/// to the caller this function returns and never touches the stream again:
/// later failures are forwarded as-is, so text/reasoning deltas can never be
/// replayed or duplicated.
pub(crate) async fn retry_stream<F, Fut>(
    cancel: &CancellationToken,
    max_attempts: usize,
    mut start: F,
) -> Result<ChunkStream, LlmError>
where
    F: FnMut() -> Fut,
    Fut: std::future::Future<Output = Result<ChunkStream, AttemptFailure>>,
{
    let mut attempt = 0usize;
    loop {
        if cancel.is_cancelled() {
            return Err(LlmError::new(LlmFailureCode::Aborted, "Aborted"));
        }

        match start().await {
            Ok(mut stream) => {
                // Output guard: this stream has not yielded a single item to
                // the caller yet. Only failures observed here may be retried.
                match stream.next().await {
                    Some(Ok(first)) => return Ok(prepend_first(Ok(first), stream)),
                    Some(Err(e)) => {
                        if is_retryable_stream_error(&e)
                            && attempts_remain(attempt, max_attempts)
                        {
                            if wait_or_cancel(cancel, attempt).await {
                                attempt += 1;
                                continue;
                            }
                            return Err(LlmError::new(LlmFailureCode::Aborted, "Aborted"));
                        }
                        // Preserve upstream semantics: a failure after a 2xx
                        // response is delivered as an in-stream Err item.
                        return Ok(prepend_first(Err(e), stream));
                    }
                    None => return Ok(stream),
                }
            }
            Err(failure) => {
                if failure.retryable && attempts_remain(attempt, max_attempts) {
                    if wait_or_cancel(cancel, attempt).await {
                        attempt += 1;
                        continue;
                    }
                    return Err(LlmError::new(LlmFailureCode::Aborted, "Aborted"));
                }
                return Err(failure.error);
            }
        }
    }
}

fn jitter_ms(max_inclusive: u64) -> u64 {
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::time::{SystemTime, UNIX_EPOCH};

    static COUNTER: AtomicU64 = AtomicU64::new(0);
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| u64::from(d.subsec_nanos()))
        .unwrap_or(0);
    let mut x =
        nanos ^ COUNTER.fetch_add(1, Ordering::Relaxed).wrapping_mul(0x9E37_79B9_7F4A_7C15);
    x ^= x >> 33;
    x = x.wrapping_mul(0xff51_afd7_ed55_8ccd);
    x ^= x >> 33;
    if max_inclusive == 0 {
        0
    } else {
        x % (max_inclusive + 1)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn code(c: u16) -> reqwest::StatusCode {
        reqwest::StatusCode::from_u16(c).expect("valid status code")
    }

    #[test]
    fn retries_only_listed_transient_http_statuses() {
        for status in [408u16, 425, 429, 500, 502, 503, 504] {
            assert!(is_retryable_status(code(status)), "{status} should retry");
        }
        for status in [400u16, 401, 402, 403, 404, 409, 413, 422, 501, 505] {
            assert!(!is_retryable_status(code(status)), "{status} must not retry");
        }
    }

    #[test]
    fn backoff_is_exponential_with_small_bounded_jitter() {
        assert_eq!(backoff_base_ms(0), 400);
        assert_eq!(backoff_base_ms(1), 900);
        for _ in 0..50 {
            let first = backoff_delay(0).as_millis();
            assert!((400..=480).contains(&first), "first retry delay {first}");
            let second = backoff_delay(1).as_millis();
            assert!((900..=1080).contains(&second), "second retry delay {second}");
        }
    }

    #[test]
    fn stream_retry_classifier_excludes_permanent_failures() {
        use LlmFailureCode::*;
        for c in [RateLimit, Server, Timeout, Transport] {
            assert!(is_retryable_stream_error(&LlmError::new(c, "transient")));
        }
        for c in [
            Auth,
            Quota,
            ContextWindowExceeded,
            InvalidRequest,
            Aborted,
            EmptyResponse,
            InvalidToolArguments,
        ] {
            assert!(!is_retryable_stream_error(&LlmError::new(c, "permanent")));
        }
    }

    #[test]
    fn attempt_budget_matches_policy() {
        assert_eq!(MAX_STREAM_ATTEMPTS, 3);
        assert!(attempts_remain(0, MAX_STREAM_ATTEMPTS));
        assert!(attempts_remain(1, MAX_STREAM_ATTEMPTS));
        assert!(!attempts_remain(2, MAX_STREAM_ATTEMPTS));
        assert_eq!(MAX_DISCOVERY_ATTEMPTS, 2);
        assert!(attempts_remain(0, MAX_DISCOVERY_ATTEMPTS));
        assert!(!attempts_remain(1, MAX_DISCOVERY_ATTEMPTS));
    }

    #[tokio::test]
    async fn prepend_first_keeps_order_and_wait_stops_on_cancel() {
        let rest: ChunkStream = Box::pin(futures_util::stream::iter(vec![Ok(
            StreamChunk::Finish {
                reason: crate::types::FinishReason::Stop,
            },
        )]));
        let mut stream = prepend_first(
            Ok(StreamChunk::TextDelta {
                index: 0,
                delta: "a".into(),
            }),
            rest,
        );
        match stream.next().await {
            Some(Ok(StreamChunk::TextDelta { delta, .. })) => assert_eq!(delta, "a"),
            _ => panic!("unexpected first stream item"),
        }
        assert!(matches!(
            stream.next().await,
            Some(Ok(StreamChunk::Finish { .. }))
        ));
        assert!(stream.next().await.is_none());

        let cancel = CancellationToken::new();
        cancel.cancel();
        assert!(!wait_or_cancel(&cancel, 0).await);
    }
}
