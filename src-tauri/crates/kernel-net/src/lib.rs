//! Shared HTTP failure classification for outbound network clients.
//!
//! Retry loops and backoff policies deliberately remain per service; only the
//! status allowlist and base reqwest transport classification live here.

use reqwest::{Error, StatusCode};

/// HTTP statuses that are transient for idempotent GET/POST requests.
///
/// 408 Request Timeout, 425 Too Early, 429 Too Many Requests and the usual
/// gateway/server failures. 400/401/403/404 and all other statuses are final.
pub fn is_retryable_status(status: StatusCode) -> bool {
    matches!(status.as_u16(), 408 | 425 | 429 | 500 | 502 | 503 | 504)
}

/// Base transport failures safe to retry: timeout, connect and request errors.
///
/// `include_body` is true for callers whose response body is read separately
/// (speech/search) and false where a mid-body reset cannot be replayed safely.
/// Builder/URL/redirect/decode errors are never classified as transient here.
pub fn is_transient_reqwest_error(error: &Error, include_body: bool) -> bool {
    error.is_timeout()
        || error.is_connect()
        || error.is_request()
        || (include_body && error.is_body())
}

#[cfg(test)]
mod tests {
    use super::is_retryable_status;
    use reqwest::StatusCode;

    #[test]
    fn retryable_statuses_match_shared_policy() {
        for code in [408, 425, 429, 500, 502, 503, 504] {
            assert!(is_retryable_status(StatusCode::from_u16(code).unwrap()), "{code}");
        }
        for code in [200, 301, 400, 401, 403, 404, 409, 422, 501] {
            assert!(!is_retryable_status(StatusCode::from_u16(code).unwrap()), "{code}");
        }
    }
}
