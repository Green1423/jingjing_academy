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

    pub(crate) fn persist_telemetry(&self, stats: &TelemetryStats, usage: Option<&TokenUsage>, notebook_id: Option<&str>) {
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
            });

        persisted.latest = stats.clone();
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
        self.invalidate_prefetch().await;
        self.approval_gate.set_preset(next.permission_preset).await;
        {
            let mut tel = self.telemetry.write().await;
            tel.provider = next.provider.clone();
            tel.model = next.model.clone();
                tel.reasoning_effort = next.reasoning_effort;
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
