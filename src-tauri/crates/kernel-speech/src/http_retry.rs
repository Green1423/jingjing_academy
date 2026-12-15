//! Retry policy for idempotent speech HTTP requests.
//!
//! Only use [`send_idempotent_with_retry`] for ASR transcription and TTS
//! synthesis calls, where replaying the same logical request is safe.

use std::future::Future;
use std::time::Duration;

use crate::SpeechError;

pub(crate) const MAX_HTTP_ATTEMPTS: usize = 3;
/// Backoff after failed attempt 0 and 1. Total backoff is at most 1300 ms.
pub(crate) const HTTP_RETRY_BACKOFF_MS: [u64; MAX_HTTP_ATTEMPTS - 1] = [400, 900];

pub(crate) enum Attempt<T> {
    Success(T),
    Retry(SpeechError),
    Fatal(SpeechError),
}

/// Transient HTTP statuses for idempotent speech requests.
pub(crate) fn is_retryable_status(status: reqwest::StatusCode) -> bool {
    matches!(status.as_u16(), 408 | 425 | 429 | 500 | 502 | 503 | 504)
}

/// Backoff after failed attempt `attempt` (zero-based); `None` after the last attempt.
pub(crate) fn retry_backoff_ms(attempt: usize) -> Option<u64> {
    HTTP_RETRY_BACKOFF_MS.get(attempt).copied()
}

fn is_retryable_send_error(error: &reqwest::Error) -> bool {
    error.is_timeout() || error.is_connect() || error.is_request() || error.is_body()
}

/// Sends an idempotent request with at most three attempts.
///
/// `build_request` runs before every attempt so DeepSeek tool authorization
/// headers can be resolved again (tokens may refresh). It must produce a fresh
/// request for the same logical ASR/TTS operation. `interpret` classifies a
/// fully-read response; transport errors and response-body read failures are
/// retried only when transient. A non-retryable response or a build error
/// (for example an authorization failure) stops immediately.
pub(crate) async fn send_idempotent_with_retry<F, Fut, P, T>(
    mut build_request: F,
    mut interpret: P,
) -> Result<T, SpeechError>
where
    F: FnMut() -> Fut,
    Fut: Future<Output = Result<reqwest::RequestBuilder, SpeechError>>,
    P: FnMut(reqwest::StatusCode, Option<&str>, &[u8]) -> Attempt<T>,
{
    let mut last_error = None;
    for attempt in 0..MAX_HTTP_ATTEMPTS {
        let outcome = match build_request().await {
            Err(error) => Attempt::Fatal(error),
            Ok(request) => match request.send().await {
                Err(error) => {
                    let message = error.to_string();
                    if is_retryable_send_error(&error) {
                        Attempt::Retry(SpeechError::Network(message))
                    } else {
                        Attempt::Fatal(SpeechError::Network(message))
                    }
                }
                Ok(response) => {
                    let status = response.status();
                    let content_type = response
                        .headers()
                        .get("content-type")
                        .and_then(|value| value.to_str().ok())
                        .map(str::to_owned);
                    match response.bytes().await {
                        Ok(body) => interpret(status, content_type.as_deref(), &body),
                        Err(error) => {
                            let message = error.to_string();
                            if status.is_success() || is_retryable_status(status) {
                                Attempt::Retry(SpeechError::Network(message))
                            } else {
                                Attempt::Fatal(SpeechError::Service(format!(
                                    "HTTP {status} response body read failed: {message}"
                                )))
                            }
                        }
                    }
                }
            },
        };
        match outcome {
            Attempt::Success(value) => return Ok(value),
            Attempt::Fatal(error) => return Err(error),
            Attempt::Retry(error) => last_error = Some(error),
        }
        if let Some(delay_ms) = retry_backoff_ms(attempt) {
            tokio::time::sleep(Duration::from_millis(delay_ms)).await;
        }
    }
    Err(last_error.unwrap_or_else(|| SpeechError::Service("HTTP request failed".into())))
}

#[cfg(test)]
mod tests {
    use super::*;
    use reqwest::StatusCode;

    #[test]
    fn retries_only_transient_statuses() {
        for code in [408, 425, 429, 500, 502, 503, 504] {
            let status = StatusCode::from_u16(code).unwrap();
            assert!(is_retryable_status(status), "HTTP {code} should be retryable");
        }
        for code in [200, 201, 204, 301, 400, 401, 403, 404, 409, 422, 501, 505] {
            let status = StatusCode::from_u16(code).unwrap();
            assert!(!is_retryable_status(status), "HTTP {code} should not be retryable");
        }
    }

    #[test]
    fn retry_backoff_is_short_and_bounded() {
        assert_eq!(retry_backoff_ms(0), Some(400));
        assert_eq!(retry_backoff_ms(1), Some(900));
        assert_eq!(retry_backoff_ms(2), None);
        assert_eq!(retry_backoff_ms(3), None);
        assert_eq!(MAX_HTTP_ATTEMPTS, 3);
        assert!(HTTP_RETRY_BACKOFF_MS.iter().all(|ms| *ms <= 900));
        assert!(HTTP_RETRY_BACKOFF_MS.iter().copied().sum::<u64>() <= 1_300);
    }
}
