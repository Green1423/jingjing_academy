//! Authentication primitives for Jingjing Academy.
//!
//! The crate's public API is the set of items re-exported below; the implementation is
//! split across focused private submodules:
//!
//! - `types`: public data types, errors, shared constants.
//! - `manager`: `CredentialManager` construction, preferences, and status reporting.
//! - `secrets`: keyring storage, plaintext fallback, DSH-compatible credential lookup.
//! - `providers`: custom provider CRUD and per-provider authorization / origin binding.
//! - `oauth`: DeepSeek OAuth PKCE loopback flow, device/user ids, sign-out.
//! - `http`: HTTP client construction and loopback proxy isolation.
//! - `retry`: Shared transient-failure retry helper for outbound requests.

mod http;
mod manager;
mod oauth;
mod providers;
mod retry;
mod secrets;
mod types;

pub use http::{build_http_client, client_platform_header, ensure_loopback_no_proxy};
pub use manager::CredentialManager;
pub use oauth::{constant_time_eq, generate_pkce_pair};
pub use providers::{custom_provider_key_ref, same_endpoint_origin};
pub use secrets::normalize_api_key;
pub use types::{
    AuthError, AuthStartInfo, AuthStatusView, CustomProviderConfig, DeepSeekAccountGrant,
    ResolvedHeaders, ACCOUNT_TOKEN_HEADER, HARNESS_VERSION, INFERENCE_ORIGIN_DEFAULT,
    KEYRING_SERVICE, PLATFORM_ORIGIN_DEFAULT,
};

#[cfg(test)]
mod tests;
