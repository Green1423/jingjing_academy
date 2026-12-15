use std::time::Duration;

use rand::Rng;
use reqwest::{Response, StatusCode};
use tokio_util::sync::CancellationToken;

use crate::types::AuthError;

/// Total attempts allowed for one logical request (first try + two retries).
pub(crate) const MAX_ATTEMPTS: u32 = 3;

/// Backoff before retry 1 and retry 2, before jitter is added.
const BASE_BACKOFF_MS: [u64; 2] = [300, 800];

/// HTTP statuses that are safe to retry for the idempotent calls in this crate.
pub(crate) fn is_retryable_status(status: StatusCode) -> bool {
    matches!(status.as_u16(), 408 | 425 | 429 | 500 | 502 | 503 | 504)
}

/// Transport failures worth another attempt: connection, timeout, and other send failures.
/// Request-construction errors (bad URL / serialization) are deliberately excluded.
pub(crate) fn is_retryable_transport_error(error: &reqwest::Error) -> bool {
    error.is_timeout() || error.is_connect() || error.is_request()
}

/// Delay before retry `retry_number` (1-based), with up to 10% positive jitter.
pub(crate) fn retry_delay(retry_number: u32) -> Duration {
    let base = BASE_BACKOFF_MS
        .get(retry_number.saturating_sub(1) as usize)
        .copied()
        .unwrap_or(800);
    let jitter = rand::rng().random_range(0..=(base / 10).max(1));
    Duration::from_millis(base + jitter)
}

async fn wait_before_retry(
    retry_number: u32,
    cancel: Option<&CancellationToken>,
) -> Result<(), AuthError> {
    let delay = retry_delay(retry_number);
    match cancel {
        Some(token) => tokio::select! {
            _ = token.cancelled() => Err(AuthError::OAuthCancelled),
            _ = tokio::time::sleep(delay) => Ok(()),
        },
        None => {
            tokio::time::sleep(delay).await;
            Ok(())
        }
    }
}

/// Send a request built afresh for every attempt, retrying only transient failures.
///
/// `make_request` must construct the same idempotent request each time. A retryable HTTP
/// status is returned on the final attempt so callers can keep handling error response
/// bodies as before. Cancellation is honored while sending and during backoff.
pub(crate) async fn send_with_retry<F>(
    mut make_request: F,
    cancel: Option<&CancellationToken>,
) -> Result<Response, AuthError>
where
    F: FnMut() -> reqwest::RequestBuilder,
{
    for attempt in 1..=MAX_ATTEMPTS {
        if let Some(token) = cancel {
            if token.is_cancelled() {
                return Err(AuthError::OAuthCancelled);
            }
        }

        let response = {
            let send = make_request().send();
            match cancel {
                Some(token) => tokio::select! {
                    _ = token.cancelled() => return Err(AuthError::OAuthCancelled),
                    response = send => response,
                },
                None => send.await,
            }
        };

        match response {
            Ok(response) => {
                if is_retryable_status(response.status()) && attempt < MAX_ATTEMPTS {
                    drop(response);
                    wait_before_retry(attempt, cancel).await?;
                    continue;
                }
                return Ok(response);
            }
            Err(error) => {
                if is_retryable_transport_error(&error) && attempt < MAX_ATTEMPTS {
                    wait_before_retry(attempt, cancel).await?;
                    continue;
                }
                return Err(AuthError::Network(error.to_string()));
            }
        }
    }

    unreachable!("the retry loop returns on its final attempt")
}
