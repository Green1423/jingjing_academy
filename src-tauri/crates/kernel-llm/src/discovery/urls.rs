//! Candidate `/models` listing URL construction for each provider/protocol.

use crate::types::WireProtocol;

/// Builds candidate `GET /models` listing URLs for a provider (aligned with `dsh` `listing.ts` & `discovery.ts`).
pub fn model_listing_urls(provider: &str, base_url: &str, protocol: WireProtocol) -> Vec<String> {
    let trimmed = base_url.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return vec![];
    }
    let mut urls = Vec::new();
    let mut push_unique = |u: String| {
        if !urls.contains(&u) {
            urls.push(u);
        }
    };

    if provider.starts_with("deepseek") {
        // Exact dsh `modelListingURL(baseURL)`: `/models` at the origin of `baseURL`
        if let Ok(parsed) = reqwest::Url::parse(trimmed) {
            let origin = parsed.origin().ascii_serialization();
            if !origin.is_empty() && origin != "null" {
                push_unique(format!("{origin}/models"));
            }
        }
        push_unique(format!("{trimmed}/models"));
        return urls;
    }

    match protocol {
        WireProtocol::AnthropicMessages => {
            let root = trimmed.strip_suffix("/v1").unwrap_or(trimmed);
            push_unique(format!("{root}/v1/models?limit=1000"));
            push_unique(format!("{trimmed}/models"));
        }
        WireProtocol::OpenAiCompletions => {
            push_unique(format!("{trimmed}/models"));
            if !trimmed.ends_with("/v1") {
                push_unique(format!("{trimmed}/v1/models"));
            }
        }
    }
    urls
}
