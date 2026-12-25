//! Runtime config + telemetry persistence for `AcademyRuntime`.

use super::*;
use chrono::Utc;
use kernel_llm::types::TokenUsage;
use kernel_tools::PermissionPreset;

impl AcademyRuntime {
    pub async fn get_config(&self) -> RuntimeConfig {
        self.config.read().await.clone()
    }

    pub async fn get_telemetry(&self) -> TelemetryStats {
        self.telemetry.read().await.clone()
    }

    pub async fn get_session_telemetry(&self, notebook_id: &str, session_id: &str) -> TelemetryStats {
        let key = crate::sessions::session_turn_key(notebook_id, Some(session_id));
        let cfg = self.config.read().await.clone();
        self.session_telemetry.read().await.get(&key).cloned().unwrap_or_else(|| zero_session_telemetry(&cfg, notebook_id, session_id))
    }

    pub(crate) async fn session_telemetry_entry(&self, key: &str, cfg: &RuntimeConfig, notebook_id: Option<&str>, session_id: Option<&str>) -> TelemetryStats {
        let mut all = self.session_telemetry.write().await;
        let entry = all.entry(key.to_string()).or_insert_with(|| zero_session_telemetry(cfg, notebook_id.unwrap_or_default(), session_id.unwrap_or_default()));
        entry.provider = cfg.provider.clone();
        entry.model = cfg.model.clone();
        entry.reasoning_effort = cfg.reasoning_effort;
        entry.notebook_id = notebook_id.map(str::to_string);
        entry.session_id = session_id.map(str::to_string);
        entry.clone()
    }

    // A consumed prefetch and another classroom can publish usage concurrently.
    // Serialize the entire read/modify/write, including history rotation.
    pub(crate) async fn persist_telemetry(
        self: &Arc<Self>, key: &str, stats: &TelemetryStats,
        usage: Option<&TokenUsage>, notebook_id: Option<&str>,
    ) {
        let guard = self.telemetry_io.clone().lock_owned().await;
        let runtime = Arc::clone(self);
        let key = key.to_owned();
        let stats = stats.clone();
        let usage = usage.cloned();
        let notebook_id = notebook_id.map(str::to_owned);
        if let Err(error) = tokio::task::spawn_blocking(move || {
            let _guard = guard;
            runtime.write_telemetry(&key, &stats, usage.as_ref(), notebook_id.as_deref());
        }).await {
            eprintln!("[telemetry] persistence task failed: {error}");
        }
    }

    fn write_telemetry(&self, key: &str, stats: &TelemetryStats, usage: Option<&TokenUsage>, notebook_id: Option<&str>) {
        let mut persisted = std::fs::read_to_string(&self.telemetry_path)
            .ok()
            .and_then(|raw| serde_json::from_str::<PersistedTelemetryFile>(&raw).ok())
            .unwrap_or_else(|| PersistedTelemetryFile {
                latest: stats.clone(),
                total_requests: 0,
                cumulative_input_tokens: 0,
                cumulative_cache_read_tokens: 0,
                cumulative_output_tokens: 0,
                updated_at: Utc::now(),
                sessions: HashMap::new(),
            });

        persisted.latest = stats.clone();
        persisted.sessions.insert(key.to_string(), stats.clone());
        persisted.updated_at = Utc::now();
        if let Some(u) = usage {
            persisted.total_requests += 1;
            persisted.cumulative_input_tokens += u.input_tokens;
            persisted.cumulative_cache_read_tokens += u.cache_read_tokens;
            persisted.cumulative_output_tokens += u.output_tokens;

            let entry = serde_json::json!({
                "ts": Utc::now().to_rfc3339(),
                "sessionId": self.session_id,
                "notebookId": notebook_id,
                "aiSessionId": stats.session_id,
                "provider": stats.provider,
                "model": stats.model,
                "reasoningEffort": stats.reasoning_effort,
                "inputTokens": u.input_tokens,
                "outputTokens": u.output_tokens,
                "cacheReadTokens": u.cache_read_tokens,
                "cacheWriteTokens": u.cache_write_tokens,
                "cacheHitPct": stats.cache_hit_pct,
                "tokensPerSec": stats.tokens_per_sec,
                "totalTokens": stats.total_tokens,
                "contextUsagePct": stats.context_usage_pct,
            });
            if let Err(error) = append_rotated_log(
                &self.telemetry_log_path,
                &format!("{entry}\n"),
                TELEMETRY_LOG_MAX_BYTES,
                2,
            ) {
                eprintln!("[telemetry] history append failed: {error}");
            }
        }
        if let Ok(bytes) = serde_json::to_vec_pretty(&persisted) {
            if let Err(error) = atomic_write_persistence(&self.telemetry_path, &bytes) {
                eprintln!("[telemetry] snapshot persist failed: {error}");
            }
        }
    }

    pub async fn update_config(&self, next: RuntimeConfig) {
        // Read-script model/effort are auxiliary TTS settings. They do not alter
        // the shadow teaching request, so changing only them must not kill an
        // in-flight/completed next-Step prefetch. Every teaching/runtime field
        // retains the previous invalidate-on-change behaviour.
        let _serial = self.save_gate.lock().await;
        let previous = self.config.read().await.clone();
        let mut invalidate = runtime_affects_prefetch(&previous, &next);
        // A different classroom can select its own mode and skills. An
        // already detached transcript uses its original frozen configuration.
        // A provider, permission or other settings change still cancels it.
        if invalidate && self.has_detached_prefetch(None).await {
            let mut switched = previous.clone();
            switched.teaching_mode = next.teaching_mode;
            switched.selective_skills.clone_from(&next.selective_skills);
            invalidate = runtime_affects_prefetch(&switched, &next);
        }
        self.approval_gate.set_preset(next.permission_preset).await;
        {
            let mut tel = self.telemetry.write().await;
            tel.provider = next.provider.clone();
            tel.model = next.model.clone();
            tel.reasoning_effort = next.reasoning_effort;
            let mut all = self.session_telemetry.write().await;
            for stats in all.values_mut() {
                stats.provider = next.provider.clone();
                stats.model = next.model.clone();
                stats.reasoning_effort = next.reasoning_effort;
            }
        }
        self.persist_config(&next);
        if invalidate {
            // Publish settings and retire the old job under the same lock as
            // registration so an old-model request cannot slip between them.
            let mut owner = self.prefetch_cancel.write().await;
            *self.config.write().await = next;
            self.retire_prefetch_locked(&mut owner, "config-changed").await;
        } else {
            *self.config.write().await = next;
        }
    }

    /// Apply a custom heuristic approval preset. Approvals are always one-shot, so
    /// there is no remembered session grant to clear when the preset changes.
    pub async fn set_permission_preset(&self, preset: PermissionPreset) {
        let _serial = self.save_gate.lock().await;
        self.approval_gate.set_preset(preset).await;
        let cfg = {
            let mut guard = self.config.write().await;
            if guard.permission_preset == preset { return; }
            guard.permission_preset = preset;
            guard.clone()
        };
        self.invalidate_prefetch_with_reason("config-changed").await;
        self.persist_config(&cfg);
    }

    fn persist_config(&self, cfg: &RuntimeConfig) {
        match serde_json::to_vec_pretty(cfg) {
            Ok(bytes) => {
                if let Err(error) = atomic_write_persistence(&self.config_path, &bytes) {
                    eprintln!("[config] persist failed: {error}");
                }
            }
            Err(error) => eprintln!("[config] serialize failed: {error}"),
        }
    }
}

const TELEMETRY_LOG_MAX_BYTES: u64 = 5 * 1024 * 1024;

/// Write config/telemetry through a sibling temp file and rename so a crash or
/// power loss cannot leave a half-written JSON snapshot.
fn atomic_write_persistence(path: &std::path::Path, bytes: &[u8]) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let name = path
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or("runtime");
    let temporary = path.with_file_name(format!(".{name}.tmp-{}", Uuid::new_v4()));
    if let Err(error) = std::fs::write(&temporary, bytes) {
        let _ = std::fs::remove_file(&temporary);
        return Err(error);
    }
    if let Err(error) = std::fs::rename(&temporary, path) {
        let _ = std::fs::remove_file(&temporary);
        return Err(error);
    }
    Ok(())
}

/// Append a telemetry line, rotating at `max_bytes` and retaining `backups`
/// bounded `.1`, `.2`, … files. A single oversized record is still written
/// whole before the next append rotates it.
fn append_rotated_log(
    path: &std::path::Path,
    line: &str,
    max_bytes: u64,
    backups: usize,
) -> std::io::Result<()> {
    use std::io::Write;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    if backups > 0 && std::fs::metadata(path).map(|meta| meta.len()).unwrap_or(0) >= max_bytes {
        let oldest = path.with_file_name(format!(
            "{}.{backups}",
            path.file_name().and_then(|value| value.to_str()).unwrap_or("telemetry.jsonl")
        ));
        let _ = std::fs::remove_file(&oldest);
        for index in (1..backups).rev() {
            let from = path.with_file_name(format!(
                "{}.{index}",
                path.file_name().and_then(|value| value.to_str()).unwrap_or("telemetry.jsonl")
            ));
            let to = path.with_file_name(format!(
                "{}.{}",
                path.file_name().and_then(|value| value.to_str()).unwrap_or("telemetry.jsonl"),
                index + 1
            ));
            if from.exists() {
                std::fs::rename(&from, &to)?;
            }
        }
        std::fs::rename(path, path.with_file_name(format!(
            "{}.1",
            path.file_name().and_then(|value| value.to_str()).unwrap_or("telemetry.jsonl")
        )))?;
    }
    let mut file = std::fs::OpenOptions::new().create(true).append(true).open(path)?;
    file.write_all(line.as_bytes())?;
    file.flush()
}

/// Compare serialized runtime settings with the three auxiliary read-script
/// fields removed. Keeping this allow-list explicit prevents a future TTS knob
/// from accidentally invalidating mainline prefetch again.
pub(crate) fn runtime_affects_prefetch(previous: &RuntimeConfig, next: &RuntimeConfig) -> bool {
    fn teaching_projection(cfg: &RuntimeConfig) -> serde_json::Value {
        let mut value = serde_json::to_value(cfg).unwrap_or(serde_json::Value::Null);
        if let Some(map) = value.as_object_mut() {
            map.remove("ttsScriptProvider");
            map.remove("ttsScriptModel");
            map.remove("ttsScriptReasoningEffort");
        }
        value
    }
    teaching_projection(previous) != teaching_projection(next)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn auxiliary_tts_model_changes_do_not_invalidate_teaching_prefetch() {
        let base = RuntimeConfig::default();
        let mut tts_only = base.clone();
        tts_only.tts_script_provider = "opencode-go".into();
        tts_only.tts_script_model = "deepseek-v4.1-flash".into();
        tts_only.tts_script_reasoning_effort = ReasoningEffort::High;
        assert!(!runtime_affects_prefetch(&base, &tts_only));

        let mut main_model = base.clone();
        main_model.model = "deepseek-v4-pro".into();
        assert!(runtime_affects_prefetch(&base, &main_model));
        let mut main_effort = base.clone();
        main_effort.reasoning_effort = ReasoningEffort::Low;
        assert!(runtime_affects_prefetch(&base, &main_effort));
        let mut prefetch_switch = base.clone();
        prefetch_switch.prefetch_next_step = false;
        assert!(runtime_affects_prefetch(&base, &prefetch_switch));
        let mut budget = base.clone();
        budget.context_window += 1;
        assert!(runtime_affects_prefetch(&base, &budget));
    }

    #[test]
    fn runtime_config_and_telemetry_replace_atomically() {
        let dir = std::env::temp_dir().join(format!("jj_runtime_persist_{}", Uuid::new_v4()));
        let path = dir.join("runtime_config.json");
        atomic_write_persistence(&path, b"{\"first\":1}").unwrap();
        atomic_write_persistence(&path, b"{\"second\":2}").unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "{\"second\":2}");
        let names: Vec<_> = std::fs::read_dir(&dir)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().to_string())
            .collect();
        assert_eq!(names, vec!["runtime_config.json"]);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn telemetry_history_rotates_with_a_fixed_backup_budget() {
        let dir = std::env::temp_dir().join(format!("jj_runtime_log_{}", Uuid::new_v4()));
        let path = dir.join("telemetry_history.jsonl");
        for index in 0..30 {
            append_rotated_log(&path, &format!("record-{index:02}-payload\n"), 80, 2).unwrap();
        }
        for name in ["telemetry_history.jsonl", "telemetry_history.jsonl.1", "telemetry_history.jsonl.2"] {
            let content = std::fs::read_to_string(dir.join(name)).unwrap();
            assert!(content.ends_with('\n'), "{name}");
            assert!(content.len() <= 104, "{name} grew past rotation bound");
        }
        assert!(!dir.join("telemetry_history.jsonl.3").exists());
        assert!(std::fs::read_to_string(&path).unwrap().contains("record-29-payload"));
        let _ = std::fs::remove_dir_all(dir);
    }
}

fn zero_session_telemetry(cfg: &RuntimeConfig, notebook_id: &str, session_id: &str) -> TelemetryStats {
    TelemetryStats {
        turn_count: 0, step_count: 0, usage_step: None, tokens_per_sec: 0.0, total_tokens: 0,
        cache_hit_pct: 0.0, context_usage_pct: 0.0,
        provider: cfg.provider.clone(), model: cfg.model.clone(), reasoning_effort: cfg.reasoning_effort,
        notebook_id: (!notebook_id.is_empty()).then(|| notebook_id.to_string()),
        session_id: (!session_id.is_empty()).then(|| session_id.to_string()),
    }
}
