use crate::edge_tts_drm::{
    compute_sec_ms_gec_v2, CHROMIUM_MAJOR_VERSION, SEC_MS_GEC_VERSION, TRUSTED_CLIENT_TOKEN,
};
use chrono::{DateTime, Utc};
use futures_util::{SinkExt, StreamExt};
use std::net::{IpAddr, SocketAddr};
use std::sync::Once;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::error::Error as WsError;
use tokio_tungstenite::tungstenite::http::HeaderValue;
use tokio_tungstenite::tungstenite::Message as WsMessage;
use url::Url;
use uuid::Uuid;

pub fn compute_sec_ms_gec(unix_secs: i64) -> String {
    compute_sec_ms_gec_v2(unix_secs)
}

pub fn escape_xml(input: &str) -> String {
    input
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

pub fn normalize_edge_voice(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.contains("Neural") {
        trimmed.to_string()
    } else {
        match trimmed.to_ascii_lowercase().as_str() {
            "tide" | "yunxi" | "male" => "zh-CN-YunxiNeural".into(),
            "xiaoyi" => "zh-CN-XiaoyiNeural".into(),
            "yunjian" => "zh-CN-YunjianNeural".into(),
            "aria" => "en-US-AriaNeural".into(),
            "guy" => "en-US-GuyNeural".into(),
            _ => "zh-CN-XiaoxiaoNeural".into(),
        }
    }
}

/// Select the ring-backed rustls provider once per process before opening the
/// Edge WebSocket. reqwest may configure its own provider internally, but
/// tokio-tungstenite calls rustls' process-wide accessor. With both ring and
/// aws-lc-rs enabled transitively, that accessor panics unless installed here;
/// the panic used to cancel synthesis and leave the frontend "speaking" state
/// waiting forever. Installing is idempotent and harmless if already selected.
#[allow(deprecated)] // rustls' ring-only constructor is deprecated for PQ advice, but ring is our explicit provider.
fn ensure_rustls_crypto_provider() {
    static INSTALL: Once = Once::new();
    INSTALL.call_once(|| {
        let _ = rustls::crypto::ring::default_provider().install_default();
    });
}

fn voice_locale(voice: &str) -> String {
    let parts: Vec<&str> = voice.split('-').collect();
    if parts.len() >= 2 {
        format!("{}-{}", parts[0], parts[1])
    } else {
        "zh-CN".into()
    }
}

/// Extracts MP3 audio payload bytes from an Edge TTS binary WebSocket frame.
/// Binary format: `[2-byte big-endian header_len][UTF-8 header lines including Path:audio][MP3 bytes]`
pub fn extract_audio_chunk(frame: &[u8]) -> Option<&[u8]> {
    if frame.len() < 2 {
        return None;
    }
    let header_len = u16::from_be_bytes([frame[0], frame[1]]) as usize;
    let payload_start = 2 + header_len;
    if payload_start > frame.len() {
        return None;
    }
    let header = std::str::from_utf8(&frame[2..payload_start]).ok()?;
    if header.contains("Path:audio") {
        Some(&frame[payload_start..])
    } else {
        None
    }
}

fn parse_proxy_host_port(raw: &str) -> Option<(String, u16)> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    // Windows ProxyServer can be `http=127.0.0.1:28080;https=127.0.0.1:28080` or `127.0.0.1:28080`
    let candidate = if trimmed.contains('=') && trimmed.contains(';') {
        trimmed
            .split(';')
            .find_map(|part| {
                let p = part.trim();
                p.strip_prefix("https=")
                    .or_else(|| p.strip_prefix("http="))
                    .map(|s| s.trim().to_string())
            })
            .unwrap_or_else(|| trimmed.to_string())
    } else {
        trimmed.to_string()
    };
    let normalized = if candidate.contains("://") {
        candidate
    } else {
        format!("http://{candidate}")
    };
    let parsed = Url::parse(&normalized).ok()?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return None;
    }
    let host = parsed.host_str()?.to_string();
    let port = parsed.port_or_known_default().unwrap_or(8080);
    Some((host, port))
}

fn detect_explicit_proxy() -> Option<(String, u16)> {
    // Strictly ignore Windows system proxy and generic HTTP_PROXY/HTTPS_PROXY env vars.
    // Only honor explicit opt-in `JINGJING_PROXY` when intentionally configured.
    std::env::var("JINGJING_PROXY")
        .ok()
        .and_then(|raw| parse_proxy_host_port(&raw))
}

async fn connect_tcp_maybe_via_proxy(
    target_host: &str,
    target_port: u16,
    use_proxy: bool,
) -> Result<TcpStream, String> {
    if use_proxy {
        if let Some((proxy_host, proxy_port)) = detect_explicit_proxy() {
            if let Ok(mut stream) = tokio::time::timeout(
                std::time::Duration::from_secs(10),
                TcpStream::connect((proxy_host.as_str(), proxy_port)),
            )
            .await
            .map_err(|_| "Proxy connect timeout".to_string())
            .and_then(|r| r.map_err(|e| e.to_string()))
            {
                let connect_req = format!(
                    "CONNECT {target_host}:{target_port} HTTP/1.1\r\nHost: {target_host}:{target_port}\r\nProxy-Connection: Keep-Alive\r\n\r\n"
                );
                if stream.write_all(connect_req.as_bytes()).await.is_ok() {
                    let mut buf = [0u8; 1024];
                    if let Ok(Ok(n)) = tokio::time::timeout(
                        std::time::Duration::from_secs(10),
                        stream.read(&mut buf),
                    )
                    .await
                    {
                        let head = String::from_utf8_lossy(&buf[..n]);
                        if head.contains(" 200 ") {
                            return Ok(stream);
                        }
                    }
                }
            }
        }
    }

    // On some Android builds Tokio's blocking `getaddrinfo` lookup reports
    // EAI_NODATA even though Android's own resolver (and WebView/LLM traffic)
    // resolves the public Edge endpoint. Fall back to the system resolver
    // output and connect to the returned literal addresses while preserving
    // the original hostname in the WebSocket URL for TLS SNI/Host validation.
    let mut addrs = match tokio::time::timeout(
        std::time::Duration::from_secs(12),
        tokio::net::lookup_host((target_host, target_port)),
    )
    .await
    {
        Ok(Ok(iter)) => iter.collect::<Vec<_>>(),
        _ => Vec::new(),
    };
    if addrs.is_empty() {
        #[cfg(target_os = "android")]
        {
            addrs = resolve_android_with_ping(target_host, target_port).await;
        }
    }
    if addrs.is_empty() {
        addrs = resolve_via_doh(target_host, target_port).await;
    }
    if addrs.is_empty() {
        return Err("Edge TTS 域名解析失败（DNS 未返回可用地址）".to_string());
    }
    addrs.sort_by_key(|addr| !addr.is_ipv4());
    addrs.dedup();
    let mut last_error = "Edge TTS TCP connect timeout".to_string();
    for addr in addrs {
        match tokio::time::timeout(std::time::Duration::from_secs(15), TcpStream::connect(addr)).await {
            Ok(Ok(stream)) => {
                return Ok(stream);
            }
            Ok(Err(error)) => {
                last_error = format!("Edge TTS TCP connect failed for {addr}: {error}");
            }
            Err(_) => {
                last_error = format!("Edge TTS TCP connect timeout for {addr}");
            }
        }
    }
    Err(last_error)
}

/// Resolve through AliDNS JSON-over-HTTPS by IP literal. This bypasses the
/// failing libc/Tokio resolver entirely; the URL contains no hostname, so even
/// TLS setup cannot re-enter DNS. The literal addresses are only used for TCP;
/// the WebSocket request still carries the original hostname for SNI/Host.
async fn resolve_via_doh(host: &str, port: u16) -> Vec<SocketAddr> {
    let Ok(client) = reqwest::Client::builder()
        .no_proxy()
        .connect_timeout(std::time::Duration::from_secs(4))
        .timeout(std::time::Duration::from_secs(6))
        .build()
    else {
        return Vec::new();
    };
    let url = format!("https://223.5.5.5/resolve?name={host}&type=A");
    let response = match client
        .get(url)
        .header(reqwest::header::ACCEPT, "application/dns-json")
        .send()
        .await
    {
        Ok(response) => response,
        Err(_) => return Vec::new(),
    };
    let Ok(value) = response.json::<serde_json::Value>().await else {
        return Vec::new();
    };
    let mut addresses: Vec<SocketAddr> = Vec::new();
    if let Some(answers) = value.get("Answer").and_then(|answers| answers.as_array()) {
        for answer in answers {
            let record_type = answer.get("type").and_then(|value| value.as_u64());
            if !matches!(record_type, Some(1) | Some(28)) {
                continue;
            }
            if let Some(ip) = answer
                .get("data")
                .and_then(|value| value.as_str())
                .and_then(|value| value.parse::<IpAddr>().ok())
            {
                let addr = SocketAddr::new(ip, port);
                if !addresses.contains(&addr) {
                    addresses.push(addr);
                }
            }
        }
    }
    addresses
}

/// Parse literal IPv4/IPv6 tokens from standard `ping` output. Android toybox
/// prints the resolved target in parentheses before any echo reply, so this
/// works even where ICMP echo itself is filtered.
#[cfg(any(target_os = "android", test))]
fn parse_resolved_ips_from_ping(output: &str) -> Vec<IpAddr> {
    output
        .split(|c: char| c.is_whitespace() || matches!(c, '(' | ')' | ',' | ';'))
        .filter_map(|token| token.trim_matches(|c: char| !c.is_ascii_hexdigit() && c != '.' && c != ':').parse::<IpAddr>().ok())
        .fold(Vec::new(), |mut unique, addr| {
            if !unique.contains(&addr) {
                unique.push(addr);
            }
            unique
        })
}

#[cfg(target_os = "android")]
async fn resolve_android_with_ping(host: &str, port: u16) -> Vec<SocketAddr> {
    let output = tokio::time::timeout(
        std::time::Duration::from_secs(5),
        tokio::process::Command::new("/system/bin/ping")
            .args(["-c", "1", "-W", "2", host])
            .output(),
    )
    .await;
    match output {
        Ok(Ok(out)) => {
            let mut text = String::from_utf8_lossy(&out.stdout).into_owned();
            text.push_str(&String::from_utf8_lossy(&out.stderr));
            parse_resolved_ips_from_ping(&text)
                .into_iter()
                .map(|ip| SocketAddr::new(ip, port))
                .collect()
        }
        _ => Vec::new(),
    }
}

async fn open_edge_ws(
    host: &str,
    unix_secs: i64,
    use_proxy: bool,
) -> Result<
    tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<TcpStream>>,
    (String, Option<i64>),
> {
    let conn_id = Uuid::new_v4().simple().to_string();
    let muid = Uuid::new_v4().simple().to_string().to_uppercase();
    let gec = compute_sec_ms_gec_v2(unix_secs);

    let wss_url = format!(
        "wss://{host}/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken={TRUSTED_CLIENT_TOKEN}&Sec-MS-GEC={gec}&Sec-MS-GEC-Version={SEC_MS_GEC_VERSION}&ConnectionId={conn_id}"
    );

    let mut req = wss_url
        .into_client_request()
        .map_err(|e| (format!("Edge TTS request build failed: {e}"), None))?;
    {
        let headers = req.headers_mut();
        headers.insert(
            "Origin",
            HeaderValue::from_static("chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold"),
        );
        headers.insert(
            "User-Agent",
            HeaderValue::from_str(&format!(
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/{CHROMIUM_MAJOR_VERSION}.0.0.0 Safari/537.36 Edg/{CHROMIUM_MAJOR_VERSION}.0.0.0"
            ))
            .unwrap_or_else(|_| HeaderValue::from_static("Mozilla/5.0")),
        );
        headers.insert("Accept-Language", HeaderValue::from_static("en-US,en;q=0.9"));
        headers.insert("Pragma", HeaderValue::from_static("no-cache"));
        headers.insert("Cache-Control", HeaderValue::from_static("no-cache"));
        if let Ok(cookie) = HeaderValue::from_str(&format!("muid={muid};")) {
            headers.insert("Cookie", cookie);
        }
    }

    let tcp = connect_tcp_maybe_via_proxy(host, 443, use_proxy)
        .await
        .map_err(|e| (e, None))?;
    match tokio::time::timeout(
        std::time::Duration::from_secs(15),
        tokio_tungstenite::client_async_tls(req, tcp),
    )
    .await
    {
        Ok(Ok((ws, _))) => Ok(ws),
        Ok(Err(WsError::Http(resp))) => {
            let server_ts = resp
                .headers()
                .get("date")
                .and_then(|v| v.to_str().ok())
                .and_then(|s| DateTime::parse_from_rfc2822(s).ok())
                .map(|dt| dt.timestamp());
            Err((
                format!("Edge TTS WebSocket HTTP error: {}", resp.status()),
                server_ts,
            ))
        }
        Ok(Err(e)) => Err((format!("Edge TTS WebSocket handshake failed: {e}"), None)),
        Err(_) => Err(("Edge TTS WebSocket TLS handshake timeout".into(), None)),
    }
}

/// Synthesizes text to MP3 bytes (`audio/mpeg`) via Microsoft Edge Neural TTS WebSocket endpoint
/// using the latest `Sec-MS-GEC` v2 protocol + automatic server clock-skew retry + proxy fallback.
///
/// Microsoft's read-aloud endpoint occasionally resets a freshly opened WebSocket
/// (os error 10054) or drops the stream before `Path:turn.end`. Those are transient:
/// retry a few times with a fresh connection and freshly computed GEC token before
/// surfacing an error to the UI.
pub async fn synthesize_edge_tts(text: &str, voice_raw: &str) -> Result<Vec<u8>, String> {
    ensure_rustls_crypto_provider();
    const MAX_ATTEMPTS: u32 = 3;
    let mut last_error = String::new();
    for attempt in 0..MAX_ATTEMPTS {
        let attempt_text = text.to_string();
        let attempt_voice = voice_raw.to_string();
        // Contain any third-party TLS/websocket panic inside this attempt.
        // Without an owned JoinHandle, a panic cancels the command future and
        // leaves the UI awaiting synthesis forever instead of showing retry.
        let outcome = tokio::spawn(async move {
            synthesize_edge_tts_once(&attempt_text, &attempt_voice).await
        })
        .await
        .map_err(|error| format!("Edge TTS 内部任务异常（已安全取消）：{error}"));
        match outcome.and_then(|result| result) {
            Ok(mp3) if !mp3.is_empty() => return Ok(mp3),
            Ok(_) => last_error = "Edge TTS returned empty audio stream".into(),
            Err(e) => last_error = e,
        }
        if attempt + 1 < MAX_ATTEMPTS {
            tokio::time::sleep(std::time::Duration::from_millis(400 * (attempt as u64 + 1))).await;
        }
    }
    Err(format!("{last_error}（已自动重试 {MAX_ATTEMPTS} 次）"))
}

async fn synthesize_edge_tts_once(text: &str, voice_raw: &str) -> Result<Vec<u8>, String> {
    let voice = normalize_edge_voice(voice_raw);
    let lang = voice_locale(&voice);
    let host = "speech.platform.bing.com";
    let now_ts = Utc::now().timestamp();

    let has_explicit_proxy = detect_explicit_proxy().is_some();
    let mut ws = match open_edge_ws(host, now_ts, has_explicit_proxy).await {
        Ok(ws) => ws,
        Err((first_err, maybe_srv_ts)) => {
            // Retry 1: if Microsoft returned HTTP 403 with a Date header, sync to server clock!
            if let Some(srv_ts) = maybe_srv_ts {
                if (srv_ts - now_ts).abs() >= 10 {
                    open_edge_ws(host, srv_ts, false)
                        .await
                        .map_err(|(e2, _)| format!("{first_err} (clock-synced retry: {e2})"))?
                } else if has_explicit_proxy {
                    open_edge_ws(host, now_ts, false)
                        .await
                        .map_err(|(e2, _)| format!("{first_err} (direct fallback: {e2})"))?
                } else {
                    return Err(first_err);
                }
            } else if has_explicit_proxy {
                open_edge_ws(host, now_ts, false)
                    .await
                    .map_err(|(e2, _)| format!("{first_err} (direct fallback: {e2})"))?
            } else {
                return Err(first_err);
            }
        }
    };

    let timestamp = Utc::now().format("%a %b %d %Y %H:%M:%S GMT+0000 (Coordinated Universal Time)");
    let config_msg = format!(
        "X-Timestamp:{timestamp}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n\
         {{\"context\":{{\"synthesis\":{{\"audio\":{{\"metadataoptions\":{{\"sentenceBoundaryEnabled\":\"false\",\"wordBoundaryEnabled\":\"false\"}},\"outputFormat\":\"audio-24khz-48kbitrate-mono-mp3\"}}}}}}}}"
    );
    tokio::time::timeout(
        std::time::Duration::from_secs(10),
        ws.send(WsMessage::Text(config_msg.into())),
    )
        .await
        .map_err(|_| "Edge TTS send config timed out".to_string())?
        .map_err(|e| format!("Edge TTS send config failed: {e}"))?;

    let req_id = Uuid::new_v4().simple().to_string();
    let escaped = escape_xml(text.trim());
    let ssml_msg = format!(
        "X-RequestId:{req_id}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:{timestamp}Z\r\nPath:ssml\r\n\r\n\
         <speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='{lang}'>\
         <voice name='{voice}'><prosody pitch='+0Hz' rate='+0%' volume='+0%'>{escaped}</prosody></voice>\
         </speak>"
    );
    tokio::time::timeout(
        std::time::Duration::from_secs(10),
        ws.send(WsMessage::Text(ssml_msg.into())),
    )
        .await
        .map_err(|_| "Edge TTS send SSML timed out".to_string())?
        .map_err(|e| format!("Edge TTS send SSML failed: {e}"))?;

    let mut mp3_bytes: Vec<u8> = Vec::with_capacity(32_768);
    let mut completed = false;
    let read_res = tokio::time::timeout(std::time::Duration::from_secs(45), async {
        while let Some(msg) = ws.next().await {
            match msg {
                Ok(WsMessage::Binary(bin)) => {
                    if let Some(chunk) = extract_audio_chunk(&bin) {
                        mp3_bytes.extend_from_slice(chunk);
                    }
                }
                Ok(WsMessage::Text(txt)) => {
                    if txt.contains("Path:turn.end") {
                        completed = true;
                        break;
                    }
                }
                Ok(WsMessage::Close(_)) => break,
                Err(e) => return Err(format!("Edge TTS stream error: {e}")),
                _ => {}
            }
        }
        Ok(())
    })
    .await;

    let _ = ws.close(None).await;
    match read_res {
        Ok(Ok(())) => {}
        Ok(Err(e)) => return Err(e),
        Err(_) => return Err("Edge TTS synthesis timed out".into()),
    }

    if !completed {
        return Err("Edge TTS stream ended before Path:turn.end (connection reset or closed early)".into());
    }
    if mp3_bytes.is_empty() {
        return Err("Edge TTS returned empty audio stream".into());
    }
    Ok(mp3_bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn computes_v2_sec_ms_gec_format() {
        let token = compute_sec_ms_gec(1_734_200_000);
        let parts: Vec<&str> = token.split('-').collect();
        assert_eq!(parts.len(), 2);
        assert_eq!(parts[0].len(), 16);
        assert_eq!(parts[1].len(), 64);
        assert!(parts
            .iter()
            .all(|p| p.chars().all(|c| c.is_ascii_hexdigit() && !c.is_ascii_lowercase())));
    }

    #[test]
    fn extracts_binary_audio_payload_from_edge_frame() {
        let header = b"X-RequestId:abc\r\nContent-Type:audio/mpeg\r\nPath:audio\r\n";
        let mut frame = Vec::new();
        frame.extend_from_slice(&(header.len() as u16).to_be_bytes());
        frame.extend_from_slice(header);
        frame.extend_from_slice(&[0xFF, 0xFB, 0x90, 0x64]);
        let audio = extract_audio_chunk(&frame).unwrap();
        assert_eq!(audio, &[0xFF, 0xFB, 0x90, 0x64]);
    }

    #[test]
    fn parses_android_ping_resolution_for_dns_fallback() {
        let output = "PING ax-0001.ax-msedge.net (150.171.28.10) 56(84) bytes of data.\n\
                      64 bytes from 150.171.28.10: icmp_seq=1 ttl=46 time=35.8 ms\n";
        let parsed = parse_resolved_ips_from_ping(output);
        assert_eq!(parsed, vec!["150.171.28.10".parse::<IpAddr>().unwrap()]);
        // Header + reply containing the same IP are deduplicated; punctuation
        // and timing decimals are never mistaken for addresses.
        assert!(parse_resolved_ips_from_ping("PING example.com (2606:2800:220:1:248:1893:25c8:1946) 32 bytes").contains(&"2606:2800:220:1:248:1893:25c8:1946".parse::<IpAddr>().unwrap()));
        assert!(parse_resolved_ips_from_ping("unknown host, ttl=64 time=35.8").is_empty());
    }

    #[test]
    fn installs_rustls_crypto_provider_idempotently_before_websocket_tls() {
        ensure_rustls_crypto_provider();
        ensure_rustls_crypto_provider();
        assert!(rustls::crypto::CryptoProvider::get_default().is_some());
    }

    #[tokio::test]
    #[ignore]
    async fn live_edge_tts_synthesis_returns_mp3() {
        let token = compute_sec_ms_gec(1_734_200_000);
        println!("Sec-MS-GEC(1734200000) = {token}");
        let mp3 = synthesize_edge_tts("你好，欢迎来到鲸鲸大学堂。", "zh-CN-XiaoxiaoNeural")
            .await
            .expect("live Edge TTS should succeed");
        println!("Received {} bytes of MP3, first 8 bytes: {:02X?}", mp3.len(), &mp3[..mp3.len().min(8)]);
        assert!(mp3.len() > 2000);
    }
}
