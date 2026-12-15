pub mod edge_tts;
pub mod edge_tts_drm;

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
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

        let (endpoint, headers) = match cfg.asr_provider {
            SpeechProviderKind::DeepseekOfficial | SpeechProviderKind::EdgeTts => {
                let endpoint = format!("{INFERENCE_ORIGIN_DEFAULT}/v1/tools/asr");
                let h = self
                    .auth
                    .authorize_deepseek_tools(&endpoint)
                    .await
                    .map_err(|e| SpeechError::Auth(e.to_string()))?;
                (endpoint, h)
            }
            SpeechProviderKind::LocalApi => {
                let mut h = Vec::new();
                if !cfg.local_api_key.trim().is_empty() {
                    h.push((
                        "authorization".into(),
                        format!("Bearer {}", cfg.local_api_key.trim()),
                    ));
                }
                (cfg.local_asr_url.clone(), h)
            }
        };

        let mut req = self
            .http
            .post(&endpoint)
            .header("content-type", format!("multipart/form-data; boundary={boundary}"));
        for (k, v) in headers {
            req = req.header(k, v);
        }

        let resp = req
            .body(body)
            .send()
            .await
            .map_err(|e| SpeechError::Network(e.to_string()))?;
        let status = resp.status();
        let text_body = resp
            .text()
            .await
            .map_err(|e| SpeechError::Network(e.to_string()))?;
        if !status.is_success() {
            return Err(SpeechError::Service(format!("ASR HTTP {status}: {text_body}")));
        }

        let json: serde_json::Value = serde_json::from_str(&text_body)
            .map_err(|e| SpeechError::Service(format!("Invalid ASR JSON: {e}")))?;
        let transcript = json
            .get("text")
            .and_then(|v| v.as_str())
            .ok_or_else(|| SpeechError::Service("ASR response missing `text` field".into()))?
            .trim()
            .to_string();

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
                let headers = self
                    .auth
                    .authorize_deepseek_tools(&endpoint)
                    .await
                    .map_err(|e| SpeechError::Auth(e.to_string()))?;

                let ds_voice = if voice == "tide" { "tide" } else { "stella" };
                let mut req = self.http.post(&endpoint).json(&serde_json::json!({
                    "text": clean,
                    "voice_id": ds_voice,
                    "format": "pcm",
                    "filter_markdown": false
                }));
                for (k, v) in headers {
                    req = req.header(k, v);
                }

                let resp = req
                    .send()
                    .await
                    .map_err(|e| SpeechError::Network(e.to_string()))?;
                let status = resp.status();
                let ct = resp
                    .headers()
                    .get("content-type")
                    .and_then(|v| v.to_str().ok())
                    .unwrap_or("")
                    .to_string();
                let bytes = resp
                    .bytes()
                    .await
                    .map_err(|e| SpeechError::Network(e.to_string()))?;
                if !status.is_success() || ct.starts_with("application/json") {
                    return Err(SpeechError::Service(format!(
                        "DeepSeek TTS HTTP {status}: {}",
                        String::from_utf8_lossy(&bytes)
                    )));
                }
                let wav = wrap_pcm_s16le_to_wav(&bytes, 24_000, 1);
                (wav, "audio/wav".to_string())
            }
            SpeechProviderKind::LocalApi => {
                let mut req = self.http.post(&cfg.local_tts_url).json(&serde_json::json!({
                    "model": cfg.local_tts_model,
                    "input": clean,
                    "voice": voice,
                    "response_format": "wav"
                }));
                if !cfg.local_api_key.trim().is_empty() {
                    req = req.header("authorization", format!("Bearer {}", cfg.local_api_key.trim()));
                }
                let resp = req
                    .send()
                    .await
                    .map_err(|e| SpeechError::Network(e.to_string()))?;
                let status = resp.status();
                let ct = resp
                    .headers()
                    .get("content-type")
                    .and_then(|v| v.to_str().ok())
                    .unwrap_or("audio/wav")
                    .split(';')
                    .next()
                    .unwrap_or("audio/wav")
                    .to_string();
                let bytes = resp
                    .bytes()
                    .await
                    .map_err(|e| SpeechError::Network(e.to_string()))?;
                if !status.is_success() {
                    return Err(SpeechError::Service(format!(
                        "Local TTS HTTP {status}: {}",
                        String::from_utf8_lossy(&bytes)
                    )));
                }
                (bytes.to_vec(), ct)
            }
            SpeechProviderKind::EdgeTts => {
                let mp3 = edge_tts::synthesize_edge_tts(clean, voice)
                    .await
                    .map_err(SpeechError::Service)?;
                (mp3, "audio/mpeg".to_string())
            }
        };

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
