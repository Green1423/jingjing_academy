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

fn atomic_write_private(path: &std::path::Path, bytes: &[u8]) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let tmp = path.with_file_name(format!(
        ".{}.tmp-{}",
        path.file_name().and_then(|n| n.to_str()).unwrap_or("speech"),
        Uuid::new_v4()
    ));
    let result = (|| {
        use std::io::Write;
        let mut opts = std::fs::OpenOptions::new();
        opts.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            opts.mode(0o600);
        }
        let mut file = opts.open(&tmp)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        drop(file);
        std::fs::rename(&tmp, path)
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    result
}

/// Copy a restored clip without loading it into memory, publishing the final
/// cache name only after a complete fsynced write to a private sibling temp.
fn atomic_copy_private(source: &std::path::Path, destination: &std::path::Path) -> std::io::Result<()> {
    if let Some(parent) = destination.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let tmp = destination.with_file_name(format!(
        ".{}.tmp-{}",
        destination.file_name().and_then(|name| name.to_str()).unwrap_or("speech"),
        Uuid::new_v4()
    ));
    let result = (|| {
        let mut input = std::fs::File::open(source)?;
        let mut opts = std::fs::OpenOptions::new();
        opts.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            opts.mode(0o600);
        }
        let mut output = opts.open(&tmp)?;
        std::io::copy(&mut input, &mut output)?;
        output.sync_all()?;
        drop(output);
        std::fs::rename(&tmp, destination)
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    result
}

/// Metadata for an owned clip. Export streams the immutable content-addressed
/// file from `path`; it never asks the cache for a second in-memory copy.
#[derive(Debug, Clone)]
pub struct CachedTtsFile {
    pub key: String,
    pub mime_type: String,
    pub path: PathBuf,
    pub size_bytes: u64,
}

fn touch_cache_file(path: &std::path::Path) {
    // Do not rewrite cached audio just to refresh LRU; mtime update is enough.
    let _ = std::fs::OpenOptions::new()
        .write(true)
        .open(path)
        .and_then(|file| file.set_modified(std::time::SystemTime::now()));
}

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
    owners_path: PathBuf,
    owners: std::sync::Mutex<std::collections::HashMap<String, Vec<String>>>,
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
        let owners_path = cache_root.join("tts").join("owners.json");
        let owners = std::fs::read_to_string(&owners_path)
            .ok()
            .and_then(|raw| serde_json::from_str(&raw).ok())
            .unwrap_or_default();
        let loaded_cfg: SpeechConfig = std::fs::read_to_string(&config_path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();
        let http = kernel_auth::build_http_client(true, Some(std::time::Duration::from_secs(45)));
        Self {
            auth,
            cache_root,
            owners_path,
            owners: std::sync::Mutex::new(owners),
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

    /// Attach a cached clip to a notebook. Content-addressed audio may be shared
    /// by several notebooks, so ownership is a set and metadata is persisted
    /// atomically in the speech cache directory.
    /// Attach one or many keys in one snapshot and one atomic metadata write.
    /// Restoration uses this to avoid O(N²) serialization of the whole owners map.
    fn record_owners<'a>(&self, keys: impl IntoIterator<Item = &'a str>, notebook_id: &str) {
        if notebook_id.trim().is_empty() || notebook_id.len() > 256 {
            return;
        }
        let snapshot = {
            let mut owners = self.owners.lock().unwrap_or_else(|e| e.into_inner());
            let mut changed = false;
            for key in keys {
                if key.is_empty() || key.len() > 128
                    || !key.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))
                {
                    continue;
                }
                let entry = owners.entry(key.to_string()).or_default();
                if entry.iter().any(|owner| owner == notebook_id) {
                    continue;
                }
                entry.push(notebook_id.to_string());
                entry.sort();
                changed = true;
            }
            if !changed {
                return;
            }
            owners.clone()
        };
        if let Ok(raw) = serde_json::to_vec_pretty(&snapshot) {
            if let Err(error) = atomic_write_private(&self.owners_path, &raw) {
                eprintln!("[speech-cache] 写入音频归属失败：{error}");
            }
        }
    }

    fn record_owner(&self, key: &str, notebook_id: &str) {
        self.record_owners(std::iter::once(key), notebook_id);
    }

    /// Disk-backed ownership manifest for streaming export. Only clips
    /// synthesized for this notebook (or explicitly shared with it) qualify;
    /// never dump the global cache into an unrelated notebook.
    pub async fn cached_tts_files_for_notebook(&self, notebook_id: &str) -> Vec<CachedTtsFile> {
        let cfg = self.config.read().await.clone();
        let default_mime = match cfg.tts_provider {
            SpeechProviderKind::EdgeTts => "audio/mpeg",
            _ => "audio/wav",
        };
        let keys = {
            let owners = self.owners.lock().unwrap_or_else(|e| e.into_inner());
            let mut keys: Vec<String> = owners
                .iter()
                .filter(|(_, names)| names.iter().any(|name| name == notebook_id))
                .map(|(key, _)| key.clone())
                .collect();
            keys.sort();
            keys
        };
        let mut out = Vec::with_capacity(keys.len());
        for key in keys {
            if key.is_empty() || !key.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_')) {
                continue;
            }
            let path = self.cache_root.join("tts").join(format!("{key}.bin"));
            // Content-addressed cache entries must be ordinary, non-symlink files.
            let Ok(meta) = std::fs::symlink_metadata(&path) else { continue };
            if !meta.file_type().is_file() || meta.len() == 0 {
                continue;
            }
            let mime_path = path.with_extension("mime");
            let mime = match std::fs::symlink_metadata(&mime_path) {
                Ok(mime_meta) if mime_meta.file_type().is_file() => std::fs::read_to_string(&mime_path)
                    .ok()
                    .map(|value| value.trim().to_string())
                    .filter(|value| !value.is_empty())
                    .unwrap_or_else(|| default_mime.to_string()),
                _ => default_mime.to_string(),
            };
            out.push(CachedTtsFile { key, mime_type: mime, path, size_bytes: meta.len() });
        }
        out
    }

    /// In-memory adapter retained for small unit tests and legacy callers.
    pub async fn cached_tts_for_notebook(
        &self,
        notebook_id: &str,
    ) -> Vec<(String, String, Vec<u8>)> {
        let mut out = Vec::new();
        for clip in self.cached_tts_files_for_notebook(notebook_id).await {
            let Ok(bytes) = std::fs::read(&clip.path) else { continue };
            if !bytes.is_empty() {
                out.push((clip.key, clip.mime_type, bytes));
            }
        }
        out
    }

    /// Restore audio clips extracted from an imported v3 bundle into the active
    /// global TTS cache so offline playback can reuse them immediately.
    pub fn restore_bundled_tts_cache(&self, voice_dir: &std::path::Path, notebook_id: &str) -> Result<usize, SpeechError> {
        if notebook_id.trim().is_empty() || notebook_id.len() > 256 {
            return Ok(0);
        }
        let read = match std::fs::read_dir(voice_dir) {
            Ok(read) => read,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(0),
            Err(error) => return Err(error.into()),
        };
        let mut restored_keys: Vec<String> = Vec::new();
        let mut seen_keys = std::collections::HashSet::new();
        for entry in read.flatten() {
            let path = entry.path();
            // Never follow a symlink supplied by an archive/import staging dir.
            let Ok(meta) = std::fs::symlink_metadata(&path) else { continue };
            if !meta.file_type().is_file() || meta.len() == 0 {
                continue;
            }
            let Some(key) = path.file_stem().and_then(|stem| stem.to_str()) else { continue };
            if key.is_empty() || !key.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_')) {
                continue;
            }
            let ext = path.extension().and_then(|ext| ext.to_str()).unwrap_or("");
            let fallback_mime = match ext {
                "mp3" => "audio/mpeg",
                "wav" => "audio/wav",
                "ogg" => "audio/ogg",
                "webm" => "audio/webm",
                "aac" => "audio/aac",
                "m4a" => "audio/mp4",
                // Unknown/legacy `.bin` without a sidecar can only use the old
                // default. New exports always carry the real MIME sidecar.
                "bin" => "audio/mpeg",
                _ => continue,
            };
            let sidecar = voice_dir.join(format!("{key}.mime"));
            let mime = match std::fs::symlink_metadata(&sidecar) {
                Ok(side_meta) if side_meta.file_type().is_file() => std::fs::read_to_string(&sidecar)
                    .ok()
                    .map(|value| value.trim().to_string())
                    .filter(|value| value.starts_with("audio/") && value.len() <= 128)
                    .unwrap_or_else(|| fallback_mime.to_string()),
                _ => fallback_mime.to_string(),
            };
            // Multiple extensions for the same content key are one cache entry.
            if !seen_keys.insert(key.to_string()) {
                continue;
            }
            let target = self.cache_root.join("tts").join(format!("{key}.bin"));
            let target_exists = std::fs::symlink_metadata(&target)
                .map(|m| m.file_type().is_file() && m.len() > 0)
                .unwrap_or(false);
            if !target_exists {
                atomic_copy_private(&path, &target)?;
            }
            let mime_path = self.cache_root.join("tts").join(format!("{key}.mime"));
            let existing_mime = std::fs::read_to_string(&mime_path).ok();
            if existing_mime.as_deref().map(str::trim) != Some(mime.as_str()) {
                atomic_write_private(&mime_path, mime.as_bytes())?;
            }
            restored_keys.push(key.to_string());
        }
        self.record_owners(restored_keys.iter().map(String::as_str), notebook_id);
        Ok(restored_keys.len())
    }

    pub async fn update_config(&self, cfg: SpeechConfig) -> Result<(), String> {
        let raw = serde_json::to_string_pretty(&cfg)
            .map_err(|error| format!("语音配置序列化失败：{error}"))?;
        atomic_write_private(&self.config_path, raw.as_bytes())
            .map_err(|error| format!("语音配置保存失败（旧配置仍保留）：{error}"))?;
        *self.config.write().await = cfg;
        Ok(())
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
        // clear_cache removed owners.json from disk; drop the in-memory map too,
        // otherwise the next restored/synthesized clip rewrites ghost ownership.
        self.owners.lock().unwrap_or_else(|e| e.into_inner()).clear();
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
                        touch_cache_file(&cache_file);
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
            if let Err(error) = atomic_write_private(
                &cache_file,
                serde_json::json!({ "text": transcript, "provider": provider_tag }).to_string().as_bytes(),
            ) {
                eprintln!("[speech-cache] 写入 ASR 缓存失败：{error}");
            }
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
        self.synthesize_speech_inner(text, voice_override, None).await
    }

    /// Notebook playback tags its cache entries so exports can include exactly
    /// the clips belonging to that notebook, never the whole global cache.
    pub async fn synthesize_speech_for_notebook(
        &self,
        text: &str,
        voice_override: Option<&str>,
        notebook_id: &str,
    ) -> Result<TtsResult, SpeechError> {
        self.synthesize_speech_inner(text, voice_override, Some(notebook_id)).await
    }

    async fn synthesize_speech_inner(
        &self,
        text: &str,
        voice_override: Option<&str>,
        notebook_id: Option<&str>,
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
                    touch_cache_file(&cache_file);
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
                    if let Some(owner) = notebook_id {
                        self.record_owner(&key, owner);
                    }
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
            match atomic_write_private(&cache_file, &audio_bytes) {
                Ok(()) => {
                    if let Some(owner) = notebook_id {
                        self.record_owner(&key, owner);
                    }
                }
                Err(error) => eprintln!("[speech-cache] 写入 TTS 音频缓存失败：{error}"),
            }
            if let Err(error) = atomic_write_private(&meta_file, mime_type.as_bytes()) {
                eprintln!("[speech-cache] 写入 TTS MIME 缓存失败：{error}");
            }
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
    async fn speech_cache_is_unbounded_but_exports_only_clips_owned_by_requested_notebook_and_is_atomic() {
        let root = std::env::temp_dir().join(format!("jj_speech_bound_{}", Uuid::new_v4()));
        std::fs::create_dir_all(&root).unwrap();
        let auth = Arc::new(CredentialManager::new(root.clone()));
        let service = SpeechService::new(auth, root.clone());
        // 210 MiB across TTS + ASR. This deliberately exceeds the removed
        // 200 MiB budget: no write/hit/stat operation may evict any old entry.
        let chunk = 70 * 1024 * 1024;
        let tts_old = service.cache_root.join("tts").join("old-key.bin");
        let tts_mime = service.cache_root.join("tts").join("old-key.mime");
        let tts_new = service.cache_root.join("tts").join("new-key.bin");
        let tts_new_mime = service.cache_root.join("tts").join("new-key.mime");
        let asr_new = service.cache_root.join("asr").join("new.json");
        for path in [&tts_old, &tts_new, &asr_new] {
            let file = std::fs::File::create(path).unwrap();
            file.set_len(chunk).unwrap();
        }
        std::fs::write(&tts_mime, b"audio/mpeg").unwrap();
        std::fs::write(&tts_new_mime, b"audio/wav").unwrap();
        let stats = service.cache_stats();
        assert_eq!(stats.tts_entries, 2);
        assert!(stats.total_bytes >= chunk * 3);
        assert!(tts_old.exists() && tts_mime.exists() && tts_new.exists() && tts_new_mime.exists() && asr_new.exists());

        // Untagged cache entries must not leak into any notebook.
        service.record_owner("old-key", "notebook-a");
        service.record_owner("new-key", "notebook-b");
        service.record_owner("old-key", "notebook-b");
        service.record_owner("old-key", "notebook-b"); // idempotent duplicate
        let exported_a = service.cached_tts_for_notebook("notebook-a").await;
        assert_eq!(exported_a.len(), 1);
        assert_eq!(exported_a[0].0, "old-key");
        assert_eq!(exported_a[0].1, "audio/mpeg");
        assert_eq!(exported_a[0].2.len() as u64, chunk);
        let exported_b = service.cached_tts_for_notebook("notebook-b").await;
        assert_eq!(exported_b.iter().map(|clip| clip.0.as_str()).collect::<Vec<_>>(), vec!["new-key", "old-key"]);
        assert_eq!(exported_b[0].1, "audio/wav");
        assert!(service.cached_tts_for_notebook("notebook-c").await.is_empty());
        let reloaded = SpeechService::new(Arc::new(CredentialManager::new(root.clone())), root.clone());
        assert_eq!(reloaded.cached_tts_for_notebook("notebook-a").await.len(), 1);
        assert_eq!(reloaded.cached_tts_for_notebook("notebook-b").await.len(), 2);

        let restore_root = root.join("restore");
        let voice_dir = restore_root.join("voice");
        std::fs::create_dir_all(&voice_dir).unwrap();
        std::fs::write(voice_dir.join("restored-key.mp3"), b"clip bytes").unwrap();
        std::fs::write(voice_dir.join("../ignored.txt"), b"not audio").unwrap();
        let restored_service = SpeechService::new(Arc::new(CredentialManager::new(restore_root.clone())), restore_root.clone());
        assert_eq!(restored_service.restore_bundled_tts_cache(&voice_dir, "imported-notebook").unwrap(), 1);
        assert_eq!(std::fs::read(restored_service.cache_root.join("tts").join("restored-key.bin")).unwrap(), b"clip bytes");
        assert_eq!(std::fs::read_to_string(restored_service.cache_root.join("tts").join("restored-key.mime")).unwrap(), "audio/mpeg");
        assert_eq!(restored_service.cached_tts_for_notebook("imported-notebook").await.len(), 1);
        assert!(restored_service.cached_tts_for_notebook("notebook-a").await.is_empty());
        let restored_reloaded = SpeechService::new(Arc::new(CredentialManager::new(restore_root.clone())), restore_root);
        assert_eq!(restored_reloaded.cached_tts_for_notebook("imported-notebook").await.len(), 1);
        // Reload neither duplicates nor evicts restored clips/ownership.
        assert_eq!(restored_reloaded.cache_stats().tts_entries, 1);
        assert_eq!(restored_service.cache_stats().tts_entries, 1);

        let mut cfg = service.get_config().await;
        cfg.tts_voice = "bounded-test-voice".into();
        service.update_config(cfg.clone()).await.unwrap();
        assert_eq!(service.get_config().await.tts_voice, "bounded-test-voice");
        let saved = std::fs::read_to_string(root.join("speech_config.json")).unwrap();
        assert!(saved.contains("bounded-test-voice"));
        let leftovers: Vec<_> = std::fs::read_dir(&root).unwrap().flatten()
            .filter(|e| e.file_name().to_string_lossy().contains(".tmp-"))
            .collect();
        assert!(leftovers.is_empty(), "atomic config must leave no temp file");
        let _ = std::fs::remove_dir_all(&root);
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
