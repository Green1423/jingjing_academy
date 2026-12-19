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

    pub(crate) fn persist_telemetry(&self, key: &str, stats: &TelemetryStats, usage: Option<&TokenUsage>, notebook_id: Option<&str>) {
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
            if let Ok(mut f) = std::fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(&self.telemetry_log_path)
            {
                use std::io::Write;
                let _ = writeln!(f, "{entry}");
            }
        }
        if let Ok(json_str) = serde_json::to_string_pretty(&persisted) {
            let _ = std::fs::write(&self.telemetry_path, json_str);
        }
    }

    pub async fn update_config(&self, next: RuntimeConfig) {
        // Read-script model/effort are auxiliary TTS settings. They do not alter
        // the shadow teaching request, so changing only them must not kill an
        // in-flight/completed next-Step prefetch. Every teaching/runtime field
        // retains the previous invalidate-on-change behaviour.
        let previous = self.config.read().await.clone();
        if runtime_affects_prefetch(&previous, &next) {
            self.invalidate_prefetch().await;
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
        *self.config.write().await = next;
    }

    /// Apply a custom heuristic approval preset. Approvals are always one-shot, so
    /// there is no remembered session grant to clear when the preset changes.
    pub async fn set_permission_preset(&self, preset: PermissionPreset) {
        self.approval_gate.set_preset(preset).await;
        let cfg = {
            let mut guard = self.config.write().await;
            guard.permission_preset = preset;
            guard.clone()
        };
        self.persist_config(&cfg);
    }

    fn persist_config(&self, cfg: &RuntimeConfig) {
        if let Some(parent) = self.config_path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        if let Ok(text) = serde_json::to_string_pretty(cfg) {
            let _ = std::fs::write(&self.config_path, text);
        }
    }
}

/// Compare serialized runtime settings with the three auxiliary read-script
/// fields removed. Keeping this allow-list explicit prevents a future TTS knob
/// from accidentally invalidating mainline prefetch again.
fn runtime_affects_prefetch(previous: &RuntimeConfig, next: &RuntimeConfig) -> bool {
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
}

fn zero_session_telemetry(cfg: &RuntimeConfig, notebook_id: &str, session_id: &str) -> TelemetryStats {
    TelemetryStats {
        turn_count: 0, step_count: 0, tokens_per_sec: 0.0, total_tokens: 0,
        cache_hit_pct: 0.0, context_usage_pct: 0.0,
        provider: cfg.provider.clone(), model: cfg.model.clone(), reasoning_effort: cfg.reasoning_effort,
        notebook_id: (!notebook_id.is_empty()).then(|| notebook_id.to_string()),
        session_id: (!session_id.is_empty()).then(|| session_id.to_string()),
    }
}
