pub mod edge_tts;
pub mod edge_tts_drm;
mod http_retry;

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use http_retry::{is_retryable_status, send_idempotent_with_retry, Attempt};
use kernel_auth::{CredentialManager, INFERENCE_ORIGIN_DEFAULT};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::PathBuf;
use std::sync::Arc;
use thiserror::Error;
use tokio::sync::RwLock;
use uuid::Uuid;

#[derive(Debug, Error)]
pub enum SpeechError {
    #[error("Auth error: {0}")]
    Auth(String),
    #[error("Network error: {0}")]
    Network(String),
    #[error("Service error: {0}")]
    Service(String),
    #[error("IO error: {0}")]
    Io(#[from] std::io::Error),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum SpeechProviderKind {
    DeepseekOfficial,
    LocalApi,
    EdgeTts,
    /// OS/browser speech synthesis handled in the frontend; never sent to a backend TTS API.
    System,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpeechConfig {
    pub asr_provider: SpeechProviderKind,
    pub tts_provider: SpeechProviderKind,
    pub tts_voice: String,
    pub local_asr_url: String,
    pub local_asr_model: String,
    pub local_tts_url: String,
    pub local_tts_model: String,
    pub local_api_key: String,
    pub auto_read_step_bubble: bool,
    pub cache_enabled: bool,
}

impl Default for SpeechConfig {
    fn default() -> Self {
        Self {
            asr_provider: SpeechProviderKind::DeepseekOfficial,
            tts_provider: SpeechProviderKind::DeepseekOfficial,
            tts_voice: "stella".into(),
            local_asr_url: "http://127.0.0.1:8080/v1/audio/transcriptions".into(),
            local_asr_model: "whisper-1".into(),
            local_tts_url: "http://127.0.0.1:8880/v1/audio/speech".into(),
            local_tts_model: "tts-1".into(),
            local_api_key: String::new(),
            auto_read_step_bubble: false,
            cache_enabled: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AsrResult {
    pub text: String,
    pub cached: bool,
    pub provider: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TtsResult {
    pub audio_base64: String,
    pub mime_type: String,
    pub cached: bool,
    pub provider: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpeechCacheStats {
    pub asr_entries: usize,
    pub tts_entries: usize,
    pub total_bytes: u64,
}

/// Wraps raw 24kHz mono 16-bit PCM (returned by DeepSeek `/v1/tools/tts`) into a standard RIFF WAV container.
pub fn wrap_pcm_s16le_to_wav(pcm: &[u8], sample_rate: u32, channels: u16) -> Vec<u8> {
    let bits_per_sample: u16 = 16;
    let byte_rate = sample_rate * (channels as u32) * (bits_per_sample as u32 / 8);
    let block_align = channels * (bits_per_sample / 8);
    let data_len = pcm.len() as u32;
    let riff_len = 36u32.saturating_add(data_len);

    let mut wav = Vec::with_capacity(44 + pcm.len());
    wav.extend_from_slice(b"RIFF");
    wav.extend_from_slice(&riff_len.to_le_bytes());
    wav.extend_from_slice(b"WAVE");
    wav.extend_from_slice(b"fmt ");
    wav.extend_from_slice(&16u32.to_le_bytes());
    wav.extend_from_slice(&1u16.to_le_bytes()); // PCM
    wav.extend_from_slice(&channels.to_le_bytes());
    wav.extend_from_slice(&sample_rate.to_le_bytes());
    wav.extend_from_slice(&byte_rate.to_le_bytes());
    wav.extend_from_slice(&block_align.to_le_bytes());
    wav.extend_from_slice(&bits_per_sample.to_le_bytes());
    wav.extend_from_slice(b"data");
    wav.extend_from_slice(&data_len.to_le_bytes());
    wav.extend_from_slice(pcm);
    wav
}

fn classify_asr_http(
    status: reqwest::StatusCode,
    _content_type: Option<&str>,
    body: &[u8],
) -> Attempt<String> {
    if !status.is_success() {
        let error = SpeechError::Service(format!(
            "ASR HTTP {status}: {}",
            String::from_utf8_lossy(body)
        ));
        return if is_retryable_status(status) {
            Attempt::Retry(error)
        } else {
            Attempt::Fatal(error)
        };
    }

    let text_body = String::from_utf8_lossy(body);
    let json: serde_json::Value = match serde_json::from_str(&text_body) {
        Ok(value) => value,
        Err(error) => {
            return Attempt::Fatal(SpeechError::Service(format!(
                "Invalid ASR JSON: {error}"
            )))
        }
    };
    let transcript = match json.get("text").and_then(|v| v.as_str()) {
        Some(text) => text.trim().to_string(),
        None => {
            return Attempt::Fatal(SpeechError::Service(
                "ASR response missing `text` field".into(),
            ))
        }
    };
    Attempt::Success(transcript)
}

fn classify_deepseek_tts_http(
    status: reqwest::StatusCode,
    content_type: Option<&str>,
    body: &[u8],
) -> Attempt<Vec<u8>> {
    let content_type = content_type.unwrap_or("");
    if !status.is_success() || content_type.starts_with("application/json") {
        let error = SpeechError::Service(format!(
            "DeepSeek TTS HTTP {status}: {}",
            String::from_utf8_lossy(body)
        ));
        return if is_retryable_status(status) {
            Attempt::Retry(error)
        } else {
            Attempt::Fatal(error)
        };
    }
    if body.is_empty() {
        return Attempt::Retry(SpeechError::Service(
            "DeepSeek TTS returned empty audio".into(),
        ));
    }
    Attempt::Success(wrap_pcm_s16le_to_wav(body, 24_000, 1))
}

fn classify_local_tts_http(
    status: reqwest::StatusCode,
    content_type: Option<&str>,
    body: &[u8],
) -> Attempt<(Vec<u8>, String)> {
    if !status.is_success() {
        let error = SpeechError::Service(format!(
            "Local TTS HTTP {status}: {}",
            String::from_utf8_lossy(body)
        ));
        return if is_retryable_status(status) {
            Attempt::Retry(error)
        } else {
            Attempt::Fatal(error)
        };
    }
    if body.is_empty() {
        return Attempt::Retry(SpeechError::Service(
            "Local TTS returned empty audio".into(),
        ));
    }
    let mime_type = content_type
        .unwrap_or("audio/wav")
        .split(';')
        .next()
        .unwrap_or("audio/wav")
        .to_string();
    Attempt::Success((body.to_vec(), mime_type))
}

pub struct SpeechService {
    auth: Arc<CredentialManager>,
    cache_root: PathBuf,
    config_path: PathBuf,
    config: Arc<RwLock<SpeechConfig>>,
    http: reqwest::Client,
}

impl SpeechService {
    pub fn new(auth: Arc<CredentialManager>, app_data_dir: PathBuf) -> Self {
        let cache_root = app_data_dir.join("cache").join("speech");
        let _ = std::fs::create_dir_all(cache_root.join("asr"));
        let _ = std::fs::create_dir_all(cache_root.join("tts"));
        let config_path = app_data_dir.join("speech_config.json");
        let loaded_cfg: SpeechConfig = std::fs::read_to_string(&config_path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();
        let http = kernel_auth::build_http_client(true, Some(std::time::Duration::from_secs(45)));
        Self {
            auth,
            cache_root,
            config_path,
            config: Arc::new(RwLock::new(loaded_cfg)),
            http,
        }
    }

    pub async fn get_config(&self) -> SpeechConfig {
        self.config.read().await.clone()
    }

    /// Cached voice clips for exact TTS request texts (no network / no synthesis).
    /// Used by notebook export so generated narration audio can travel with the
    /// notebook without pulling in unrelated cache entries from other notebooks.
    pub async fn cached_tts_for_texts(
        &self,
        texts: &[String],
    ) -> Vec<(String, String, Vec<u8>)> {
        let cfg = self.config.read().await.clone();
        let voice = cfg.tts_voice.as_str();
        let provider_tag = match cfg.tts_provider {
            SpeechProviderKind::DeepseekOfficial => "deepseek-official",
            SpeechProviderKind::LocalApi => "local-api",
            SpeechProviderKind::EdgeTts => "edge-tts",
            SpeechProviderKind::System => "system",
        };
        let default_mime = match cfg.tts_provider {
            SpeechProviderKind::EdgeTts => "audio/mpeg",
            _ => "audio/wav",
        };
        let mut seen = std::collections::HashSet::new();
        let mut out = Vec::new();
        for text in texts {
            let clean = text.trim();
            if clean.is_empty() {
                continue;
            }
            let mut hasher = Sha256::new();
            hasher.update(provider_tag.as_bytes());
            hasher.update(voice.as_bytes());
            hasher.update(cfg.local_tts_model.as_bytes());
            hasher.update(clean.as_bytes());
            let key = format!("{:x}", hasher.finalize());
            if !seen.insert(key.clone()) {
                continue;
            }
            let Ok(bytes) = std::fs::read(self.cache_root.join("tts").join(format!("{key}.bin")))
            else {
                continue;
            };
            if bytes.is_empty() {
                continue;
            }
            let mime = std::fs::read_to_string(
                self.cache_root.join("tts").join(format!("{key}.mime")),
            )
            .ok()
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty())
            .unwrap_or_else(|| default_mime.to_string());
            out.push((key, mime, bytes));
        }
        out
    }

    pub async fn update_config(&self, cfg: SpeechConfig) {
        if let Some(parent) = self.config_path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        if let Ok(raw) = serde_json::to_string_pretty(&cfg) {
            let _ = std::fs::write(&self.config_path, raw);
        }
        *self.config.write().await = cfg;
    }

    pub fn cache_stats(&self) -> SpeechCacheStats {
        let mut asr_entries = 0usize;
        let mut tts_entries = 0usize;
        let mut total_bytes = 0u64;

        if let Ok(rd) = std::fs::read_dir(self.cache_root.join("asr")) {
            for e in rd.flatten() {
                if let Ok(m) = e.metadata() {
                    if m.is_file() {
                        total_bytes += m.len();
                        if e.path().extension().and_then(|s| s.to_str()) == Some("json") {
                            asr_entries += 1;
                        }
                    }
                }
            }
        }
        if let Ok(rd) = std::fs::read_dir(self.cache_root.join("tts")) {
            for e in rd.flatten() {
                if let Ok(m) = e.metadata() {
                    if m.is_file() {
                        total_bytes += m.len();
                        // Audio entries are `<hash>.bin`; `<hash>.mime` is metadata,
                        // not a second cached utterance.
                        if e.path().extension().and_then(|s| s.to_str()) == Some("bin") {
                            tts_entries += 1;
                        }
                    }
                }
            }
        }
        SpeechCacheStats {
            asr_entries,
            tts_entries,
            total_bytes,
        }
    }

    pub fn clear_cache(&self) -> Result<(), SpeechError> {
        for sub in ["asr", "tts"] {
            let dir = self.cache_root.join(sub);
            if dir.is_dir() {
                for entry in std::fs::read_dir(&dir)?.flatten() {
                    let _ = std::fs::remove_file(entry.path());
                }
            }
        }
        Ok(())
    }

    /// Transcribe WAV audio via DeepSeek official `/v1/tools/asr` or local OpenAI-compatible ASR API,
    /// backed by SHA-256 content-addressed disk cache.
    pub async fn transcribe_wav(&self, wav_bytes: &[u8]) -> Result<AsrResult, SpeechError> {
        let cfg = self.config.read().await.clone();
        let provider_tag = match cfg.asr_provider {
            SpeechProviderKind::DeepseekOfficial | SpeechProviderKind::EdgeTts => "deepseek-official",
            SpeechProviderKind::LocalApi => "local-api",
            SpeechProviderKind::System => "system",
        };

        let mut hasher = Sha256::new();
        hasher.update(provider_tag.as_bytes());
        hasher.update(cfg.local_asr_model.as_bytes());
        hasher.update(wav_bytes);
        let key = format!("{:x}", hasher.finalize());
        let cache_file = self.cache_root.join("asr").join(format!("{key}.json"));

        if cfg.cache_enabled && cache_file.is_file() {
            if let Ok(raw) = std::fs::read_to_string(&cache_file) {
                if let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) {
                    if let Some(text) = val.get("text").and_then(|v| v.as_str()) {
                        return Ok(AsrResult {
                            text: text.to_string(),
                            cached: true,
                            provider: provider_tag.into(),
                        });
                    }
                }
            }
        }

        let boundary = format!("jj-speech-{}", Uuid::new_v4());
        let mut body = Vec::with_capacity(wav_bytes.len() + 512);
        body.extend_from_slice(
            format!(
                "--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"recording.wav\"\r\nContent-Type: audio/wav\r\n\r\n"
            )
            .as_bytes(),
        );
        body.extend_from_slice(wav_bytes);
        body.extend_from_slice(b"\r\n");

        if cfg.asr_provider == SpeechProviderKind::LocalApi {
            body.extend_from_slice(
                format!(
                    "--{boundary}\r\nContent-Disposition: form-data; name=\"model\"\r\n\r\n{}\r\n",
                    cfg.local_asr_model
                )
                .as_bytes(),
            );
        }
        body.extend_from_slice(format!("--{boundary}--\r\n").as_bytes());

        let is_local = cfg.asr_provider == SpeechProviderKind::LocalApi;
        let mut local_headers: Vec<(String, String)> = Vec::new();
        let endpoint = if is_local {
            if !cfg.local_api_key.trim().is_empty() {
                local_headers.push((
                    "authorization".into(),
                    format!("Bearer {}", cfg.local_api_key.trim()),
                ));
            }
            cfg.local_asr_url.clone()
        } else {
            format!("{INFERENCE_ORIGIN_DEFAULT}/v1/tools/asr")
        };

        let transcript = send_idempotent_with_retry(
            || async {
                let headers = if is_local {
                    local_headers.clone()
                } else {
                    self.auth
                        .authorize_deepseek_tools(&endpoint)
                        .await
                        .map_err(|e| SpeechError::Auth(e.to_string()))?
                };
                let req = self
                    .http
                    .post(&endpoint)
                    .header("content-type", format!("multipart/form-data; boundary={boundary}"));
                let mut req = req.body(body.clone());
                for (k, v) in headers {
                    req = req.header(k, v);
                }
                Ok(req)
            },
            classify_asr_http,
        )
        .await?;

        if cfg.cache_enabled {
            let _ = std::fs::write(
                &cache_file,
                serde_json::json!({ "text": transcript, "provider": provider_tag }).to_string(),
            );
        }

        Ok(AsrResult {
            text: transcript,
            cached: false,
            provider: provider_tag.into(),
        })
    }

    /// Synthesize speech via DeepSeek official `/v1/tools/tts` (24kHz PCM -> WAV) or local TTS API,
    /// backed by SHA-256 content-addressed disk cache so replaying Step bubbles is instant and free!
    pub async fn synthesize_speech(
        &self,
        text: &str,
        voice_override: Option<&str>,
    ) -> Result<TtsResult, SpeechError> {
        let clean = text.trim();
        if clean.is_empty() {
            return Err(SpeechError::Service("合成文本不能为空".into()));
        }

        let cfg = self.config.read().await.clone();
        let voice = voice_override
            .filter(|v| !v.trim().is_empty())
            .unwrap_or(&cfg.tts_voice);
        let provider_tag = match cfg.tts_provider {
            SpeechProviderKind::DeepseekOfficial => "deepseek-official",
            SpeechProviderKind::LocalApi => "local-api",
            SpeechProviderKind::EdgeTts => "edge-tts",
            SpeechProviderKind::System => "system",
        };

        let mut hasher = Sha256::new();
        hasher.update(provider_tag.as_bytes());
        hasher.update(voice.as_bytes());
        hasher.update(cfg.local_tts_model.as_bytes());
        hasher.update(clean.as_bytes());
        let key = format!("{:x}", hasher.finalize());
        let cache_file = self.cache_root.join("tts").join(format!("{key}.bin"));
        let meta_file = self.cache_root.join("tts").join(format!("{key}.mime"));

        if cfg.cache_enabled && cache_file.is_file() {
            if let Ok(bytes) = std::fs::read(&cache_file) {
                if !bytes.is_empty() {
                    let mime = std::fs::read_to_string(&meta_file)
                        .ok()
                        .map(|s| s.trim().to_string())
                        .filter(|s| !s.is_empty())
                        .unwrap_or_else(|| match cfg.tts_provider {
                            SpeechProviderKind::EdgeTts => "audio/mpeg".to_string(),
                            SpeechProviderKind::DeepseekOfficial | SpeechProviderKind::LocalApi => {
                                "audio/wav".to_string()
                            }
                            SpeechProviderKind::System => "audio/wav".to_string(),
                        });
                    return Ok(TtsResult {
                        audio_base64: STANDARD.encode(bytes),
                        mime_type: mime,
                        cached: true,
                        provider: provider_tag.into(),
                    });
                }
            }
        }

        let (audio_bytes, mime_type) = match cfg.tts_provider {
            SpeechProviderKind::DeepseekOfficial => {
                let endpoint = format!("{INFERENCE_ORIGIN_DEFAULT}/v1/tools/tts");
                let ds_voice = if voice == "tide" { "tide" } else { "stella" };
                let payload = serde_json::json!({
                    "text": clean,
                    "voice_id": ds_voice,
                    "format": "pcm",
                    "filter_markdown": false
                });
                let wav = send_idempotent_with_retry(
                    || async {
                        let headers = self
                            .auth
                            .authorize_deepseek_tools(&endpoint)
                            .await
                            .map_err(|e| SpeechError::Auth(e.to_string()))?;
                        let mut req = self.http.post(&endpoint).json(&payload);
                        for (k, v) in headers {
                            req = req.header(k, v);
                        }
                        Ok(req)
                    },
                    classify_deepseek_tts_http,
                )
                .await?;
                (wav, "audio/wav".to_string())
            }
            SpeechProviderKind::LocalApi => {
                let payload = serde_json::json!({
                    "model": cfg.local_tts_model,
                    "input": clean,
                    "voice": voice,
                    "response_format": "wav"
                });
                let local_api_key = cfg.local_api_key.trim().to_string();
                send_idempotent_with_retry(
                    || async {
                        let mut req = self.http.post(&cfg.local_tts_url).json(&payload);
                        if !local_api_key.is_empty() {
                            req = req.header("authorization", format!("Bearer {local_api_key}"));
                        }
                        Ok(req)
                    },
                    classify_local_tts_http,
                )
                .await?
            }
            SpeechProviderKind::EdgeTts => {
                let mp3 = edge_tts::synthesize_edge_tts(clean, voice)
                    .await
                    .map_err(SpeechError::Service)?;
                (mp3, "audio/mpeg".to_string())
            }
            SpeechProviderKind::System => {
                return Err(SpeechError::Service(
                    "系统语音由前端 Web Speech 直接朗读，无需调用后端 TTS".into(),
                ));
            }
        };

        if audio_bytes.is_empty() {
            return Err(SpeechError::Service("TTS returned empty audio".into()));
        }

        if cfg.cache_enabled {
            let _ = std::fs::write(&cache_file, &audio_bytes);
            let _ = std::fs::write(&meta_file, &mime_type);
        }

        Ok(TtsResult {
            audio_base64: STANDARD.encode(audio_bytes),
            mime_type,
            cached: false,
            provider: provider_tag.into(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wraps_pcm_into_valid_riff_wav() {
        let pcm = vec![0u8; 4800];
        let wav = wrap_pcm_s16le_to_wav(&pcm, 24_000, 1);
        assert_eq!(&wav[0..4], b"RIFF");
        assert_eq!(&wav[8..12], b"WAVE");
        assert_eq!(&wav[36..40], b"data");
        assert_eq!(wav.len(), 44 + pcm.len());
    }

    #[test]
    fn response_classifiers_retry_only_transient_failures() {
        use reqwest::StatusCode;

        let ok = StatusCode::OK;
        let bad_request = StatusCode::BAD_REQUEST;
        let unavailable = StatusCode::SERVICE_UNAVAILABLE;

        assert!(matches!(
            classify_asr_http(unavailable, None, b"busy"),
            Attempt::Retry(_)
        ));
        assert!(matches!(
            classify_asr_http(bad_request, None, b"bad"),
            Attempt::Fatal(_)
        ));
        match classify_asr_http(ok, None, br#"{"text":"  hi  "}"#) {
            Attempt::Success(text) => assert_eq!(text, "hi"),
            _ => panic!("valid ASR response should succeed"),
        }
        assert!(matches!(
            classify_asr_http(ok, None, b"not json"),
            Attempt::Fatal(_)
        ));

        assert!(matches!(
            classify_deepseek_tts_http(ok, Some("audio/wav"), b""),
            Attempt::Retry(_)
        ));
        match classify_deepseek_tts_http(ok, Some("audio/wav"), &[0u8; 8]) {
            Attempt::Success(wav) => {
                assert_eq!(&wav[..4], b"RIFF");
                assert_eq!(wav.len(), 44 + 8);
            }
            _ => panic!("non-empty PCM should be wrapped as WAV"),
        }
        assert!(matches!(
            classify_deepseek_tts_http(ok, Some("application/json"), b"{}"),
            Attempt::Fatal(_)
        ));
        assert!(matches!(
            classify_deepseek_tts_http(unavailable, None, b"busy"),
            Attempt::Retry(_)
        ));

        assert!(matches!(
            classify_local_tts_http(ok, None, b""),
            Attempt::Retry(_)
        ));
        match classify_local_tts_http(ok, Some("audio/mpeg; charset=binary"), b"mp3") {
            Attempt::Success((bytes, mime)) => {
                assert_eq!(bytes, b"mp3".to_vec());
                assert_eq!(mime, "audio/mpeg");
            }
            _ => panic!("non-empty local audio should succeed"),
        }
        assert!(matches!(
            classify_local_tts_http(bad_request, None, b"bad"),
            Attempt::Fatal(_)
        ));
        assert!(matches!(
            classify_local_tts_http(StatusCode::TOO_MANY_REQUESTS, None, b"slow down"),
            Attempt::Retry(_)
        ));
    }

    #[tokio::test]
    #[ignore]
    async fn live_edge_tts_through_speech_service_roundtrip() {
        let tmp = std::env::temp_dir().join(format!("jj_speech_edge_{}", Uuid::new_v4()));
        std::fs::create_dir_all(&tmp).unwrap();
        let cfg = SpeechConfig {
            tts_provider: SpeechProviderKind::EdgeTts,
            tts_voice: "zh-CN-XiaoxiaoNeural".into(),
            cache_enabled: true,
            ..SpeechConfig::default()
        };
        std::fs::write(
            tmp.join("speech_config.json"),
            serde_json::to_string_pretty(&cfg).unwrap(),
        )
        .unwrap();
        let auth = Arc::new(CredentialManager::new(tmp.clone()));
        let service = SpeechService::new(auth, tmp.clone());
        let first = service
            .synthesize_speech("你好呀，我是鲸鲸大学堂的小鲸鱼助教！", Some("zh-CN-XiaoxiaoNeural"))
            .await
            .expect("Edge TTS via SpeechService should succeed");
        assert_eq!(first.mime_type, "audio/mpeg");
        assert!(!first.cached);
        assert!(first.audio_base64.len() > 1000);
        let second = service
            .synthesize_speech("你好呀，我是鲸鲸大学堂的小鲸鱼助教！", Some("zh-CN-XiaoxiaoNeural"))
            .await
            .expect("cached Edge TTS should succeed");
        assert!(second.cached);
        assert_eq!(second.mime_type, "audio/mpeg");
        assert_eq!(second.audio_base64, first.audio_base64);
        let _ = std::fs::remove_dir_all(tmp);
    }
}
