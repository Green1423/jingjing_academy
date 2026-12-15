use crate::types::HARNESS_VERSION;

pub fn client_platform_header() -> &'static str {
    #[cfg(target_os = "macos")]
    {
        "desktop-mac"
    }
    #[cfg(target_os = "windows")]
    {
        "desktop-win"
    }
    #[cfg(target_os = "linux")]
    {
        "desktop-linux"
    }
    #[cfg(any(target_os = "ios", target_os = "android"))]
    {
        "web"
    }
}

/// Attach the client identity headers shared by DeepSeek platform OAuth calls. The header
/// name `x-client-version` is part of the platform contract; its value follows the crate's
/// real package version instead of a separately maintained literal.
pub(crate) fn with_harness_headers(
    builder: reqwest::RequestBuilder,
) -> reqwest::RequestBuilder {
    builder
        .header("x-client-platform", client_platform_header())
        .header("x-client-version", HARNESS_VERSION)
}

/// Isolate the app process from OS / shell system proxy interference (Windows Registry `ProxyEnable`,
/// Clash/v2rayN/PAC scripts, and inherited `HTTP_PROXY`/`HTTPS_PROXY`/`ALL_PROXY` env vars) so
/// WebView2, OAuth loopback callbacks, local ASR/TTS endpoints, DeepSeek API, OpenCode Go, and
/// Edge TTS always work cleanly regardless of whether a system proxy is turned on, off, or broken.
pub fn ensure_loopback_no_proxy() {
    static INIT: std::sync::Once = std::sync::Once::new();
    INIT.call_once(|| {
        for key in [
            "HTTP_PROXY",
            "HTTPS_PROXY",
            "ALL_PROXY",
            "http_proxy",
            "https_proxy",
            "all_proxy",
        ] {
            std::env::remove_var(key);
        }

        const REQUIRED: &[&str] = &[
            "localhost",
            "127.0.0.1",
            "::1",
            "tauri.localhost",
            ".localhost",
        ];

        let existing = std::env::var("NO_PROXY")
            .or_else(|_| std::env::var("no_proxy"))
            .unwrap_or_default();

        let mut parts: Vec<String> = existing
            .split([',', ';'])
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from)
            .collect();

        for host in REQUIRED {
            if !parts.iter().any(|p| p.eq_ignore_ascii_case(host)) {
                parts.push((*host).to_string());
            }
        }

        let merged = parts.join(",");
        std::env::set_var("NO_PROXY", &merged);
        std::env::set_var("no_proxy", &merged);

        // Also guarantee WebView2 ignores Windows system proxy / PAC auto-detect at launch.
        let existing_wv2 = std::env::var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").unwrap_or_default();
        if !existing_wv2.contains("--no-proxy-server") {
            let updated = if existing_wv2.trim().is_empty() {
                "--no-proxy-server".to_string()
            } else {
                format!("{existing_wv2} --no-proxy-server")
            };
            std::env::set_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", updated);
        }
    });
}

/// Build a direct-connect `reqwest::Client` that strictly ignores Windows/macOS system proxy
/// settings and inherited proxy env vars (`no_proxy()`). An explicit opt-in `JINGJING_PROXY`
/// env var is still respected if an advanced user intentionally configures one.
pub fn build_http_client(
    follow_redirects: bool,
    timeout: Option<std::time::Duration>,
) -> reqwest::Client {
    ensure_loopback_no_proxy();

    let configure = |mut b: reqwest::ClientBuilder| {
        b = b
            .no_proxy()
            .connect_timeout(std::time::Duration::from_secs(20))
            .tcp_keepalive(std::time::Duration::from_secs(30));
        if !follow_redirects {
            b = b.redirect(reqwest::redirect::Policy::none());
        }
        if let Some(t) = timeout {
            b = b.timeout(t);
        }
        b
    };

    if let Ok(explicit_proxy) = std::env::var("JINGJING_PROXY") {
        let trimmed = explicit_proxy.trim();
        if !trimmed.is_empty() {
            if let Ok(proxy) = reqwest::Proxy::all(trimmed) {
                let proxy = proxy.no_proxy(reqwest::NoProxy::from_string(
                    "localhost,127.0.0.1,::1,tauri.localhost,.localhost",
                ));
                if let Ok(client) = configure(reqwest::Client::builder()).proxy(proxy).build() {
                    return client;
                }
            }
        }
    }

    configure(reqwest::Client::builder())
        .build()
        .unwrap_or_else(|_| reqwest::Client::new())
}
