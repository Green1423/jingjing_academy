mod concierge;
mod prefetch;
pub mod sessions;
mod visual_feedback;

use prefetch::PrefetchBuffer;
use sessions::{session_turn_key, SessionConversationState};
use std::collections::HashMap;
use visual_feedback::strip_visual_inspect_images;
use chrono::Utc;
use futures_util::StreamExt;
use kernel_auth::CredentialManager;
use kernel_llm::types::*;
use kernel_llm::LlmRegistry;
use kernel_prompt::{CommittedSectionsState, PromptAssembler, RuntimeContextSection};
use kernel_skills::SkillRegistry;
use kernel_tools::{
    ApprovalDecision, ApprovalGate, AskUserAnswer, AskUserGate, AskUserRequest,
    CommandApprovalRequest, PermissionPreset, StudyToolContext, StudyUiEffect, SwarmUpdateEvent,
    ToolEngine, ToolOutcome, VisualInspectGate, VisualInspectRequest, VisualInspectResult,
};
use kernel_vault::*;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Instant;
use tokio::sync::{mpsc, RwLock};
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TelemetryStats {
    pub turn_count: u32,
    pub step_count: u32,
    pub tokens_per_sec: f64,
    pub total_tokens: u64,
    pub cache_hit_pct: f64,
    pub context_usage_pct: f64,
    pub provider: String,
    pub model: String,
    pub reasoning_effort: ReasoningEffort,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompactionReport {
    pub shadowed_messages: usize,
    pub remaining_messages: usize,
    pub summary_preview: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TurnImageInput {
    pub media_type: String,
    pub base64_data: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PinAskResult {
    pub pin: PinTag,
    pub document: CanvasDocument,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "kebab-case")]
pub enum RuntimeEvent {
    TurnStarted {
        turn: u32,
    },
    ThinkingStarted,
    ReasoningDelta {
        delta: String,
    },
    TextDelta {
        delta: String,
    },
    ToolStarted {
        id: String,
        name: String,
    },
    ToolFinished {
        outcome: ToolOutcome,
    },
    UiEffect {
        effect: StudyUiEffect,
    },
    Telemetry {
        stats: TelemetryStats,
    },
    PrefetchStatus {
        ready: bool,
    },
    Compacted {
        report: CompactionReport,
    },
    CommandApprovalRequired {
        request: CommandApprovalRequest,
    },
    AskUserRequired {
        request: AskUserRequest,
    },
    VisualInspectRequired {
        request: VisualInspectRequest,
    },
    SwarmUpdate {
        update: SwarmUpdateEvent,
    },
    #[serde(rename_all = "camelCase")]
    TurnFinished {
        step_committed: bool,
        handover: bool,
        lesson_completed: bool,
    },
    Error {
        message: String,
    },
}


fn default_web_search_provider() -> String {
    "auto".into()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[serde(default)]
pub struct RuntimeConfig {
    pub provider: String,
    pub model: String,
    pub reasoning_effort: ReasoningEffort,
    pub prefetch_next_step: bool,
    pub proactivity: String,
    #[serde(default)]
    pub teaching_mode: TeachingMode,
    #[serde(default)]
    pub permission_preset: PermissionPreset,
    #[serde(default)]
    pub selective_skills: Vec<String>,
    /// "auto" (DeepSeek when configured, AnySearch anonymous fallback) | "anysearch" | "deepseek-official"
    #[serde(default = "default_web_search_provider")]
    pub web_search_provider: String,
}

impl Default for RuntimeConfig {
    fn default() -> Self {
        Self {
            provider: "deepseek-official".into(),
            model: "deepseek-flash".into(),
            reasoning_effort: ReasoningEffort::Max,
            prefetch_next_step: true,
            proactivity: "gentle".into(),
            teaching_mode: TeachingMode::GeneralChat,
            permission_preset: PermissionPreset::WorkspaceWrite,
            selective_skills: vec![],
            web_search_provider: default_web_search_provider(),
        }
    }
}

fn max_tokens_for_effort(effort: ReasoningEffort) -> u32 {
    match effort {
        ReasoningEffort::Off => 8_192,
        ReasoningEffort::Minimal => 12_288,
        ReasoningEffort::Low => 16_384,
        ReasoningEffort::Medium => 24_576,
        ReasoningEffort::High => 32_768,
        ReasoningEffort::Xhigh => 49_152,
        ReasoningEffort::Max => 65_536,
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PersistedTelemetryFile {
    latest: TelemetryStats,
    #[serde(default)]
    total_requests: u64,
    #[serde(default)]
    cumulative_input_tokens: u64,
    #[serde(default)]
    cumulative_cache_read_tokens: u64,
    #[serde(default)]
    cumulative_output_tokens: u64,
    updated_at: chrono::DateTime<Utc>,
}

/// Pure-Rust Cordis-free Turn-by-Turn AgentLoop with KV-cache prefix preservation,
/// proactive mode-aware Skill + Tool injection, Compaction, Region Pin Ask, and 1-step Prefetch.
pub struct AcademyRuntime {
    session_id: String,
    session_log_path: PathBuf,
    telemetry_path: PathBuf,
    telemetry_log_path: PathBuf,
    config_path: PathBuf,
    auth: Arc<CredentialManager>,
    http: reqwest::Client,
    llm: Arc<LlmRegistry>,
    vault: Arc<VaultStore>,
    skills: Arc<RwLock<SkillRegistry>>,
    tools: Arc<ToolEngine>,
    approval_gate: Arc<ApprovalGate>,
    ask_user_gate: Arc<AskUserGate>,
    visual_inspect_gate: Arc<VisualInspectGate>,
    config: Arc<RwLock<RuntimeConfig>>,
    document: Arc<RwLock<CanvasDocument>>,
    focus: Arc<RwLock<FocusState>>,
    history: Arc<RwLock<Vec<Message>>>,
    history_epoch: Arc<AtomicU64>,
    committed_prompt: Arc<RwLock<CommittedSectionsState>>,
    last_runtime_ctx: Arc<RwLock<Option<String>>>,
    last_skill_hash: Arc<RwLock<Option<String>>>,
    last_injected_mode_skill: Arc<RwLock<Option<String>>>,
    telemetry: Arc<RwLock<TelemetryStats>>,
    turn_seq: Arc<AtomicU64>,
    turn_cancels: Arc<RwLock<HashMap<String, (u64, CancellationToken)>>>,
    session_states: Arc<RwLock<HashMap<String, SessionConversationState>>>,
    prefetch_cancel: Arc<RwLock<Option<CancellationToken>>>,
    prefetch_slot: Arc<RwLock<Option<PrefetchBuffer>>>,
}

impl AcademyRuntime {
    pub fn new(
        app_data_dir: PathBuf,
        auth: Arc<CredentialManager>,
        llm: Arc<LlmRegistry>,
        vault: Arc<VaultStore>,
        skills: Arc<RwLock<SkillRegistry>>,
        initial_doc: CanvasDocument,
    ) -> Self {
        let session_id = Uuid::new_v4().to_string();
        let sessions_dir = app_data_dir.join("sessions");
        let _ = std::fs::create_dir_all(&sessions_dir);
        let session_log_path = sessions_dir.join(format!("{session_id}.jsonl"));
        let telemetry_path = app_data_dir.join("telemetry.json");
        let telemetry_log_path = app_data_dir.join("telemetry_history.jsonl");
        let config_path = app_data_dir.join("runtime_config.json");
        // Persisted user settings (provider/model/effort/mode/preset/...). Missing or
        // malformed files silently fall back to defaults; unknown fields are ignored.
        let cfg = std::fs::read_to_string(&config_path)
            .ok()
            .and_then(|raw| serde_json::from_str::<RuntimeConfig>(&raw).ok())
            .unwrap_or_default();

        let initial_telemetry = std::fs::read_to_string(&telemetry_path)
            .ok()
            .and_then(|raw| serde_json::from_str::<PersistedTelemetryFile>(&raw).ok())
            .map(|mut p| {
                p.latest.provider = cfg.provider.clone();
                p.latest.model = cfg.model.clone();
                p.latest.reasoning_effort = cfg.reasoning_effort;
                p.latest
            })
            .unwrap_or(TelemetryStats {
                turn_count: 0,
                step_count: 0,
                tokens_per_sec: 0.0,
                total_tokens: 0,
                cache_hit_pct: 0.0,
                context_usage_pct: 0.0,
                provider: cfg.provider.clone(),
                model: cfg.model.clone(),
                reasoning_effort: cfg.reasoning_effort,
            });

        Self {
            session_id,
            session_log_path,
            telemetry_path,
            telemetry_log_path,
            config_path,
            auth,
            http: kernel_auth::build_http_client(true, Some(std::time::Duration::from_secs(30))),
            llm,
            vault,
            skills,
            tools: Arc::new(ToolEngine::default()),
            approval_gate: Arc::new(ApprovalGate::with_preset(
                app_data_dir.join("command_audit.jsonl"),
                cfg.permission_preset,
            )),
            ask_user_gate: Arc::new(AskUserGate::new()),
            visual_inspect_gate: Arc::new(VisualInspectGate::new()),
            telemetry: Arc::new(RwLock::new(initial_telemetry)),
            config: Arc::new(RwLock::new(cfg)),
            document: Arc::new(RwLock::new(initial_doc)),
            focus: Arc::new(RwLock::new(FocusState {
                target_card_id: None,
                pose: CompanionPose::Idle,
                bubble: None,
                highlighted_edge_id: None,
                handover: false,
            })),
            history: Arc::new(RwLock::new(Vec::new())),
            history_epoch: Arc::new(AtomicU64::new(0)),
            committed_prompt: Arc::new(RwLock::new(CommittedSectionsState::default())),
            last_runtime_ctx: Arc::new(RwLock::new(None)),
            last_skill_hash: Arc::new(RwLock::new(None)),
            last_injected_mode_skill: Arc::new(RwLock::new(None)),
            turn_seq: Arc::new(AtomicU64::new(0)),
            turn_cancels: Arc::new(RwLock::new(HashMap::new())),
            session_states: Arc::new(RwLock::new(HashMap::new())),
            prefetch_cancel: Arc::new(RwLock::new(None)),
            prefetch_slot: Arc::new(RwLock::new(None)),
        }
    }

    pub async fn get_config(&self) -> RuntimeConfig {
        self.config.read().await.clone()
    }

    pub async fn get_telemetry(&self) -> TelemetryStats {
        self.telemetry.read().await.clone()
    }

    fn persist_telemetry(&self, stats: &TelemetryStats, usage: Option<&TokenUsage>, notebook_id: Option<&str>) {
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

    pub async fn resolve_command_approval(
        &self,
        request_id: &str,
        decision: ApprovalDecision,
    ) -> Result<(), String> {
        self.approval_gate.resolve(request_id, decision).await
    }

    pub async fn resolve_ask_user(
        &self,
        request_id: &str,
        answer: AskUserAnswer,
    ) -> Result<(), String> {
        self.ask_user_gate.resolve(request_id, answer).await
    }

    pub async fn resolve_visual_inspect(
        &self,
        request_id: &str,
        result: VisualInspectResult,
    ) -> Result<(), String> {
        self.visual_inspect_gate.resolve(request_id, result).await
    }

    pub async fn load_study_material_view(
        &self,
        notebook_id: &str,
        source_id: &str,
    ) -> Result<MaterialViewPayload, String> {
        let doc = self.document.read().await.clone();
        let target_doc = if doc.id == notebook_id {
            doc
        } else {
            self.vault
                .load_notebook(notebook_id)
                .map_err(|e| e.to_string())?
        };
        let src = target_doc
            .sources
            .iter()
            .find(|s| s.id == source_id)
            .cloned()
            .ok_or_else(|| format!("未找到学习资料 `{source_id}`"))?;
        self.vault
            .load_material_view(notebook_id, &src)
            .map_err(|e| e.to_string())
    }

    pub async fn save_study_material_annotations(
        &self,
        notebook_id: &str,
        source_id: &str,
        annotations: MaterialAnnotationFile,
    ) -> Result<(), String> {
        self.vault
            .save_material_annotations(notebook_id, source_id, &annotations)
            .map_err(|e| e.to_string())
    }

    pub async fn import_study_files(
        &self,
        notebook_id: &str,
        paths: Vec<String>,
    ) -> Result<Vec<NotebookSource>, String> {
        let mut imported = Vec::new();
        for p in paths {
            let src = self
                .vault
                .import_study_file(notebook_id, std::path::Path::new(&p))
                .map_err(|e| e.to_string())?;
            imported.push(src);
        }
        // If importing into the currently loaded notebook, append & save immediately
        let mut doc = self.document.write().await;
        if doc.id == notebook_id {
            doc.sources.extend(imported.clone());
            doc.revision += 1;
            let _ = self.vault.save_notebook(&doc);
        } else if let Ok(mut disk_doc) = self.vault.load_notebook(notebook_id) {
            disk_doc.sources.extend(imported.clone());
            disk_doc.revision += 1;
            let _ = self.vault.save_notebook(&disk_doc);
        }
        Ok(imported)
    }

    /// Saves a browser/WebView-uploaded file or photo (base64) into the notebook's Vault `sources/`
    /// directory and appends it to `doc.sources` so it can always be opened in-app!
    pub async fn save_uploaded_study_material(
        &self,
        notebook_id: &str,
        file_name: &str,
        mime_type: Option<String>,
        bytes_base64: String,
    ) -> Result<NotebookSource, String> {
        let src = self
            .vault
            .save_uploaded_base64(notebook_id, file_name, mime_type.as_deref(), &bytes_base64)
            .map_err(|e| e.to_string())?;
        let mut doc = self.document.write().await;
        if doc.id == notebook_id {
            doc.sources.insert(0, src.clone());
            doc.revision += 1;
            let _ = self.vault.save_notebook(&doc);
        } else if let Ok(mut disk_doc) = self.vault.load_notebook(notebook_id) {
            disk_doc.sources.insert(0, src.clone());
            disk_doc.revision += 1;
            let _ = self.vault.save_notebook(&disk_doc);
        }
        Ok(src)
    }

    pub async fn get_document(&self) -> CanvasDocument {
        self.document.read().await.clone()
    }

    pub async fn set_document(&self, mut doc: CanvasDocument) {
        // Switching the visible notebook/session (or saving one from another view) must
        // retire the global prompt/history state just like switch_notebook does, so an
        // in-flight background turn from the previous view can never write its history
        // or focus into the newly-opened session's global runtime state.
        let view_changed = {
            let live = self.document.read().await;
            live.id != doc.id || live.active_session_id != doc.active_session_id
        };
        if view_changed {
            self.history_epoch.fetch_add(1, Ordering::SeqCst);
            self.history.write().await.clear();
            *self.committed_prompt.write().await = CommittedSectionsState::default();
            *self.last_runtime_ctx.write().await = None;
            *self.last_skill_hash.write().await = None;
            *self.last_injected_mode_skill.write().await = None;
        }
        self.invalidate_prefetch().await;
        doc.sync_active_session_stage();
        let _ = self.vault.save_notebook(&doc);
        *self.document.write().await = doc;
    }

    pub async fn reset_conversation(&self) {
        // Switching pages/sessions must NOT abort an in-flight LLM turn;
        // bump history_epoch so any background turn finishes cleanly with its local history.
        self.history_epoch.fetch_add(1, Ordering::SeqCst);
        self.invalidate_prefetch().await;
        self.history.write().await.clear();
        *self.committed_prompt.write().await = CommittedSectionsState::default();
        *self.last_runtime_ctx.write().await = None;
        *self.last_skill_hash.write().await = None;
        *self.last_injected_mode_skill.write().await = None;
    }

    pub async fn switch_notebook(&self, id: &str) -> Result<CanvasDocument, VaultError> {
        // Switching notebooks must NOT abort an in-flight LLM turn either.
        self.history_epoch.fetch_add(1, Ordering::SeqCst);
        self.invalidate_prefetch().await;
        let doc = self.vault.load_notebook(id)?;
        *self.document.write().await = doc.clone();
        self.history.write().await.clear();
        *self.committed_prompt.write().await = CommittedSectionsState::default();
        *self.last_runtime_ctx.write().await = None;
        *self.last_skill_hash.write().await = None;
        *self.last_injected_mode_skill.write().await = None;
        Ok(doc)
    }

    pub async fn delete_notebook(
        &self,
        id: &str,
    ) -> Result<(Vec<NotebookMeta>, Option<CanvasDocument>), VaultError> {
        // Drop cached per-session model history/cancellations belonging to this notebook.
        let session_prefix = format!("session:{id}:");
        let concierge_prefix = format!("concierge:{id}:");
        let belongs = |key: &str| key.starts_with(&session_prefix) || key.starts_with(&concierge_prefix);
        {
            let mut cancels = self.turn_cancels.write().await;
            let stale: Vec<String> = cancels.keys().filter(|k| belongs(k)).cloned().collect();
            for key in stale {
                if let Some((_, token)) = cancels.remove(&key) {
                    token.cancel();
                }
            }
        }
        self.session_states.write().await.retain(|key, _| !belongs(key));
        self.vault.delete_notebook(id)?;
        let remaining = self.vault.list_notebooks()?;
        let is_current = self.document.read().await.id == id;
        if is_current {
            self.history_epoch.fetch_add(1, Ordering::SeqCst);
            self.invalidate_prefetch().await;
            self.history.write().await.clear();
            *self.committed_prompt.write().await = CommittedSectionsState::default();
            *self.last_runtime_ctx.write().await = None;
            *self.last_skill_hash.write().await = None;
            *self.last_injected_mode_skill.write().await = None;
            if let Some(first) = remaining.first() {
                if let Ok(next_doc) = self.vault.load_notebook(&first.id) {
                    *self.document.write().await = next_doc.clone();
                    return Ok((remaining, Some(next_doc)));
                }
            }
        }
        Ok((remaining, None))
    }

    pub async fn cancel_active(&self) {
        self.cancel_turn(None).await;
    }

    pub async fn invalidate_prefetch(&self) {
        if let Some(c) = self.prefetch_cancel.write().await.take() {
            c.cancel();
        }
        *self.prefetch_slot.write().await = None;
    }

    fn append_session_jsonl(&self, kind: &str, payload: &serde_json::Value) {
        let entry = serde_json::json!({
            "ts": Utc::now().to_rfc3339(),
            "kind": kind,
            "data": payload
        });
        if let Ok(mut f) = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&self.session_log_path)
        {
            use std::io::Write;
            let _ = writeln!(f, "{entry}");
        }
    }

    /// Compacts session history strictly scoped to `(notebook_id, session_id)` following `dsh-compaction-basic`:
    /// 1. Prunes oversized historical tool outputs (model-free pass)
    /// 2. Summarizes middle history via LLM while keeping system head + trailing recent turns
    /// 3. Marks THAT session's `committed_prompt.needs_rebuild = true` so next step cleanly rebuilds system head.
    pub async fn compact_session(
        &self,
        notebook_id: Option<&str>,
        session_id: Option<&str>,
    ) -> Result<CompactionReport, String> {
        self.invalidate_prefetch().await;
        let (nb_id, sid) = {
            let doc = self.document.read().await;
            (
                notebook_id.map(str::to_string).unwrap_or_else(|| doc.id.clone()),
                session_id
                    .map(str::to_string)
                    .or_else(|| doc.active_session_id.clone()),
            )
        };
        let turn_key = session_turn_key(&nb_id, sid.as_deref());
        let mut hist = {
            let states = self.session_states.read().await;
            states
                .get(&turn_key)
                .map(|s| s.history.clone())
                .unwrap_or_default()
        };

        // Pass 1: Model-free tool-result pruning (> 4000 chars -> head + tail)
        for msg in hist.iter_mut() {
            if msg.role == MessageRole::Tool {
                for blk in &mut msg.content {
                    if let ContentBlock::Text { text } = blk {
                        if text.chars().count() > 4000 {
                            let head: String = text.chars().take(2000).collect();
                            let tail: String = text
                                .chars()
                                .rev()
                                .take(800)
                                .collect::<String>()
                                .chars()
                                .rev()
                                .collect();
                            *text = format!("{head}\n[... compact 已裁剪过长工具输出 ...]\n{tail}");
                        }
                    }
                }
            }
        }

        if hist.len() <= 6 {
            let mut states = self.session_states.write().await;
            if let Some(st) = states.get_mut(&turn_key) {
                st.history = hist.clone();
            }
            return Ok(CompactionReport {
                shadowed_messages: 0,
                remaining_messages: hist.len(),
                summary_preview: "历史较短，仅完成工具输出裁剪，无需摘要压缩。".into(),
            });
        }

        let has_sys_head = hist
            .first()
            .map(|m| m.role == MessageRole::System)
            .unwrap_or(false);
        let start_idx = if has_sys_head { 1 } else { 0 };
        let keep_tail = 4usize.min(hist.len().saturating_sub(start_idx));
        let mut end_idx = hist.len().saturating_sub(keep_tail);
        // Never start the kept tail at a tool_result: an orphaned tool result without
        // its preceding assistant tool_use gets rejected by Anthropic/OpenAI. Walk the
        // boundary back to the assistant message that issued those tool calls.
        while end_idx > start_idx && hist[end_idx].role == MessageRole::Tool {
            end_idx -= 1;
        }
        if end_idx <= start_idx {
            return Ok(CompactionReport {
                shadowed_messages: 0,
                remaining_messages: hist.len(),
                summary_preview: "当前无更多可压缩历史区间。".into(),
            });
        }

        let to_summarize = hist[start_idx..end_idx].to_vec();
        let shadowed_count = to_summarize.len();
        let cfg = self.config.read().await.clone();

        // Build summarization transcript preserving prefix where possible
        let transcript: String = to_summarize
            .iter()
            .map(|m| {
                let role = format!("{:?}", m.role);
                let txt: String = m.plain_text().chars().take(1200).collect();
                format!("[{role}]: {txt}")
            })
            .collect::<Vec<_>>()
            .join("\n");

        let sum_req = GenerateRequest {
            provider: cfg.provider.clone(),
            model: cfg.model.clone(),
            messages: vec![
                Message::system("你是上下文压缩器。请将以下学习对话与推演历史浓缩为结构化中文摘要（保留核心公式、已推演步骤、用户薄弱点与待继续问题，300字以内）。"),
                Message::user(transcript),
            ],
            tools: vec![],
            max_tokens: 1024,
            reasoning_effort: ReasoningEffort::Off,
            session_id: Some(turn_key.clone()),
        };

        // Try LLM summary; if offline/unauthenticated, fall back to deterministic extractive summary
        let summary_text = match self.llm.stream(sum_req, CancellationToken::new()).await {
            Ok(mut stream) => {
                let mut acc = String::new();
                while let Some(item) = stream.next().await {
                    if let Ok(StreamChunk::TextDelta { delta, .. }) = item {
                        acc.push_str(&delta);
                    }
                }
                if acc.trim().is_empty() {
                    format!("已压缩 {shadowed_count} 条早期学习记录（保留最新画布状态与近期对话）。")
                } else {
                    acc.trim().to_string()
                }
            }
            Err(_) => format!("已压缩 {shadowed_count} 条早期学习记录（离线摘要回退，画布与近期对话完整保留）。"),
        };

        let summary_msg = Message::user_reminder(
            "compaction-summary",
            format!("<compaction_summary>\n{summary_text}\n</compaction_summary>"),
        );

        let mut next_hist = Vec::new();
        if has_sys_head {
            next_hist.push(hist[0].clone());
        }
        next_hist.push(summary_msg);
        next_hist.extend_from_slice(&hist[end_idx..]);
        let remaining = next_hist.len();

        // Update strictly THIS session's conversation state & mark its prompt head for clean rebuild
        {
            let mut states = self.session_states.write().await;
            let st = states.entry(turn_key.clone()).or_default();
            st.history = next_hist;
            st.committed_prompt.needs_rebuild = true;
            st.last_runtime_ctx = None;
            st.last_injected_mode_skill = None;
        }

        self.append_session_jsonl(
            "compaction/summary",
            &serde_json::json!({
                "turnKey": turn_key,
                "shadowed": shadowed_count,
                "remaining": remaining,
                "summary": summary_text
            }),
        );

        Ok(CompactionReport {
            shadowed_messages: shadowed_count,
            remaining_messages: remaining,
            summary_preview: summary_text,
        })
    }

    /// Marquee / Region Ask: takes selected canvas text OR captured region PNG screenshot,
    /// queries the active model, and pins a compact `PinTag` strictly into the originating session!
    pub async fn ask_region_pin(
        &self,
        x: f64,
        y: f64,
        question: String,
        ask_mode: String,
        selected_text: Option<String>,
        image_base64: Option<String>,
        notebook_id: Option<String>,
        session_id: Option<String>,
    ) -> Result<PinAskResult, String> {
        let cfg = self.config.read().await.clone();
        let (origin_nb_id, origin_sid, doc_title) = {
            let d = self.document.read().await;
            (
                notebook_id.unwrap_or_else(|| d.id.clone()),
                session_id.or_else(|| d.active_session_id.clone()),
                d.title.clone(),
            )
        };
        let pin_turn_key = session_turn_key(&origin_nb_id, origin_sid.as_deref());

        let sys = Message::system(
            "你是「鲸鲸大学堂」的画布框选快答助手。用户刚刚在学习画布上框选了一块区域向你提问。请直接给出精准、简明、带 LaTeX 公式的中文解答（150字以内，适合折叠在画布小标签里阅读）。第一行请用 `# 短标题`（不超过14字）概括回答主题，空一行后写正文。",
        );

        let user_msg = if ask_mode == "image" {
            if let Some(b64) = image_base64.as_ref().filter(|s| !s.trim().is_empty()) {
                let cleaned = b64
                    .strip_prefix("data:image/png;base64,")
                    .or_else(|| b64.strip_prefix("data:image/jpeg;base64,"))
                    .unwrap_or(b64)
                    .to_string();
                Message::user_with_image(
                    format!("笔记本：《{doc_title}》\n这是我框选的画布截图区域。\n问题：{question}"),
                    "image/png",
                    cleaned,
                )
            } else {
                Message::user(format!("笔记本：《{doc_title}》\n问题：{question}"))
            }
        } else {
            let excerpt = selected_text.unwrap_or_default();
            Message::user(format!(
                "笔记本：《{doc_title}》\n框选区域文本内容：\n---\n{excerpt}\n---\n我的问题：{question}"
            ))
        };

        let req = GenerateRequest {
            provider: cfg.provider.clone(),
            model: cfg.model.clone(),
            messages: vec![sys, user_msg],
            tools: vec![],
            max_tokens: 1024,
            reasoning_effort: cfg.reasoning_effort,
            session_id: Some(pin_turn_key),
        };

        let mut stream = self
            .llm
            .stream(req, CancellationToken::new())
            .await
            .map_err(|e| e.to_string())?;

        let mut full_text = String::new();
        while let Some(item) = stream.next().await {
            match item {
                Ok(StreamChunk::TextDelta { delta, .. }) => full_text.push_str(&delta),
                Err(e) => return Err(e.to_string()),
                _ => {}
            }
        }

        let trimmed = full_text.trim();
        let (title, answer) = if let Some(first_line) = trimmed.lines().next() {
            if let Some(rest) = first_line.strip_prefix("# ") {
                let body = trimmed[first_line.len()..].trim().to_string();
                (rest.trim().to_string(), body)
            } else {
                (question.chars().take(14).collect(), trimmed.to_string())
            }
        } else {
            (question.chars().take(14).collect(), "（无回复）".into())
        };

        let pin = PinTag {
            id: format!("pin-{}", &Uuid::new_v4().to_string()[..8]),
            x,
            y,
            title,
            question,
            answer,
            ask_mode,
            thumbnail_data_url: image_base64,
            created_at: Utc::now(),
        };

        let apply_pin = |doc: &mut CanvasDocument| {
            doc.revision += 1;
            if let Some(ref sid) = origin_sid {
                if let Some(sess) = doc.sessions.iter_mut().find(|s| &s.id == sid) {
                    if let Some(ref mut st) = sess.stage_data {
                        st.pin_tags.push(pin.clone());
                    }
                }
                if doc.active_session_id.as_deref() == Some(sid.as_str()) {
                    doc.pin_tags.push(pin.clone());
                }
            } else {
                doc.pin_tags.push(pin.clone());
            }
        };

        let updated_doc = {
            let mut doc = self.document.write().await;
            if doc.id == origin_nb_id {
                apply_pin(&mut doc);
                let snap = doc.clone();
                drop(doc);
                let _ = self.vault.save_notebook(&snap);
                snap
            } else {
                drop(doc);
                if let Ok(mut disk_doc) = self.vault.load_notebook(&origin_nb_id) {
                    apply_pin(&mut disk_doc);
                    let _ = self.vault.save_notebook(&disk_doc);
                    disk_doc
                } else {
                    self.document.read().await.clone()
                }
            }
        };
        self.invalidate_prefetch().await;

        Ok(PinAskResult {
            pin,
            document: updated_doc,
        })
    }

    pub async fn run_turn(
        self: &Arc<Self>,
        user_prompt: String,
        is_next_step: bool,
        branch_parent_step: Option<u32>,
        notebook_id: Option<String>,
        session_id: Option<String>,
        assistant_msg_id: Option<String>,
        images: Option<Vec<TurnImageInput>>,
        tx: mpsc::Sender<RuntimeEvent>,
    ) {
        let live_doc_snap = self.document.read().await.clone();
        let origin_doc_id = notebook_id.unwrap_or_else(|| live_doc_snap.id.clone());
        let origin_session_id = session_id.or_else(|| live_doc_snap.active_session_id.clone());
        let turn_key = session_turn_key(&origin_doc_id, origin_session_id.as_deref());

        // Only cancel a previous run of THIS EXACT session — NEVER interrupt other sessions or concierge!
        let (run_id, cancel) = self.register_turn_cancel(&turn_key).await;

        // Automatic pressure compaction strictly scoped to THIS session if context >= 75%
        if self.telemetry.read().await.context_usage_pct >= 75.0 {
            if let Ok(report) = self
                .compact_session(Some(&origin_doc_id), origin_session_id.as_deref())
                .await
            {
                if report.shadowed_messages > 0 {
                    let _ = tx.send(RuntimeEvent::Compacted { report }).await;
                }
            }
        }

        // Fast path: consume valid 1-step speculative prefetch ONLY if the turn key,
        // live view, notebook, session AND canvas revision all still match.
        if is_next_step && branch_parent_step.is_none() {
            let maybe_buf = self.prefetch_slot.write().await.take();
            if let Some(buf) = maybe_buf {
                let live_view = {
                    let live = self.document.read().await;
                    (live.id.clone(), live.active_session_id.clone(), live.revision)
                };
                if buf.turn_key == turn_key
                    && buf.base_canvas_rev == live_view.2
                    && buf.resulting_document.id == origin_doc_id
                    && buf.resulting_document.active_session_id == origin_session_id
                    && live_view.0 == origin_doc_id
                    && live_view.1 == origin_session_id
                {
                    let resulting_document = buf.resulting_document;
                    let resulting_focus = buf.resulting_focus;
                    let resulting_history = buf.resulting_history;
                    let resulting_mode = buf.resulting_mode;
                    let recorded_events = buf.recorded_events;
                    let resulting_telemetry = buf.resulting_telemetry;
                    let assistant_text = buf.assistant_text;
                    let assistant_reasoning = buf.assistant_reasoning;
                    let tool_session_msgs = buf.tool_session_msgs;

                    let asst_id = assistant_msg_id
                        .unwrap_or_else(|| format!("a-bg-{}", &Uuid::new_v4().to_string()[..8]));
                    let mut should_prefetch_next = self.config.read().await.prefetch_next_step;
                    let mut lesson_completed = false;
                    for ev in &recorded_events {
                        if let RuntimeEvent::TurnFinished {
                            handover,
                            lesson_completed: lc,
                            ..
                        } = ev
                        {
                            if *handover || *lc {
                                should_prefetch_next = false;
                            }
                            if *lc {
                                lesson_completed = true;
                            }
                        }
                    }
                    let fallback_text = resulting_document
                        .steps
                        .last()
                        .and_then(|s| s.focus.bubble.clone())
                        .unwrap_or_default();
                    let final_text = if assistant_text.trim().is_empty() {
                        fallback_text
                    } else {
                        assistant_text
                    };
                    let mut persisted: Vec<SessionMessage> = Vec::new();
                    if !final_text.trim().is_empty()
                        || !assistant_reasoning.trim().is_empty()
                        || !tool_session_msgs.is_empty()
                    {
                        persisted.push(SessionMessage {
                            id: asst_id,
                            role: "assistant".into(),
                            text: final_text,
                            reasoning: if assistant_reasoning.is_empty() {
                                None
                            } else {
                                Some(assistant_reasoning)
                            },
                            tool_name: None,
                            is_error: None,
                            branch_label: None,
                            launched_stage: None,
                            is_lesson_completed: if lesson_completed { Some(true) } else { None },
                            next_suggestions: resulting_document
                                .steps
                                .last()
                                .map(|s| s.next_suggestions.clone())
                                .filter(|v| !v.is_empty()),
                            thinking_duration_sec: None,
                            created_at: Utc::now(),
                        });
                        persisted.extend(tool_session_msgs);
                    }

                    // Promote the speculative result into the live global state AND the
                    // per-session conversation state (previously the latter was skipped,
                    // so the next slow turn silently lost the prefetched step).
                    {
                        let mut states = self.session_states.write().await;
                        let st = states.entry(turn_key.clone()).or_default();
                        st.history = resulting_history.clone();
                        st.teaching_mode = resulting_mode;
                    }
                    *self.history.write().await = resulting_history.clone();
                    *self.focus.write().await = resulting_focus.clone();
                    *self.telemetry.write().await = resulting_telemetry;
                    self.persist_turn_doc_update(
                        &resulting_document,
                        &origin_doc_id,
                        origin_session_id.as_deref(),
                        None,
                        Some(resulting_mode),
                        &persisted,
                    )
                    .await;

                    let _ = tx.send(RuntimeEvent::PrefetchStatus { ready: false }).await;
                    for ev in recorded_events {
                        let _ = tx.send(ev).await;
                    }
                    self.clear_turn_cancel(&turn_key, run_id).await;
                    if should_prefetch_next {
                        self.maybe_spawn_prefetch(
                            turn_key.clone(),
                            resulting_mode,
                            resulting_document,
                            resulting_focus,
                            resulting_history,
                            tx.clone(),
                        )
                        .await;
                    }
                    return;
                }
            }
        }

        self.invalidate_prefetch().await;

        let cfg = self.config.read().await.clone();
        let turn_num = {
            let mut tel = self.telemetry.write().await;
            tel.turn_count += 1;
            tel.turn_count
        };
        let _ = tx.send(RuntimeEvent::TurnStarted { turn: turn_num }).await;

        let mut assembler = PromptAssembler::new();
        assembler.set_variable("model", &cfg.model);
        if let Some(parent_step) = branch_parent_step {
            assembler.register_section(kernel_prompt::PromptSection {
                name: "mode:branch".into(),
                order: 500,
                text: format!(
                    "当前处于 Step {parent_step} 的非线性分支追问（Step {parent_step}.1）。请直接精炼回答用户卡点（附公式推导），不要推进主线 Step。"
                ),
                interpolate: false,
                complete: false,
            });
        }

        // Snapshot an isolated working document for THIS (notebook, session) so concurrent
        // background sessions never collide with the user navigating to another session or notebook!
        let doc_snapshot = self
            .snapshot_turn_doc(&origin_doc_id, origin_session_id.as_deref())
            .await;
        let turn_doc = Arc::new(RwLock::new(doc_snapshot.clone()));
        // Clear previous step's stale bubble at the start of every new turn so Step N's
        // narration (especially the final step!) is never blocked or shadowed by Step N-1.
        let mut initial_focus = self.focus.read().await.clone();
        initial_focus.bubble = None;
        let turn_focus = Arc::new(RwLock::new(initial_focus));

        let mut session_state = {
            let states = self.session_states.read().await;
            states.get(&turn_key).cloned().unwrap_or_else(|| {
                let mut st = SessionConversationState::default();
                if let Some(sess) = doc_snapshot
                    .sessions
                    .iter()
                    .find(|s| Some(s.id.as_str()) == origin_session_id.as_deref())
                {
                    st.teaching_mode = sess.teaching_mode;
                    // Hydrate prior turns from persisted session messages on cold reopen (strictly isolated to this session)
                    let recent_start = sess.messages.len().saturating_sub(16);
                    for m in &sess.messages[recent_start..] {
                        if m.role == "user" && !m.text.trim().is_empty() {
                            st.history.push(Message::user(&m.text));
                        } else if m.role == "assistant" && !m.text.trim().is_empty() {
                            st.history.push(Message {
                                role: MessageRole::Assistant,
                                content: vec![ContentBlock::Text {
                                    text: m.text.clone(),
                                }],
                                tool_call_id: None,
                                is_error: Some(false),
                                source_kind: None,
                            });
                        }
                    }
                } else {
                    st.teaching_mode = cfg.teaching_mode;
                }
                st
            })
        };
        // Always respect THIS session's own persisted teaching_mode so other sessions never bleed in!
        let active_teaching_mode = doc_snapshot
            .sessions
            .iter()
            .find(|s| Some(s.id.as_str()) == origin_session_id.as_deref())
            .map(|s| s.teaching_mode)
            .unwrap_or(session_state.teaching_mode);
        session_state.teaching_mode = active_teaching_mode;

        let overview_hint = if doc_snapshot.topics.is_empty() || doc_snapshot.focus_lessons.is_empty() {
            "\n注意：当前笔记本首页进度模块或重点课程尚未编写，请在当前初始会话中主动调用 `notebook_update_overview` 规划并写入首页进度与重点课程。"
        } else {
            ""
        };
        let slide_summary = if active_teaching_mode == TeachingMode::SlideStep
            || doc_snapshot.slide_deck.frames.len() > 1
        {
            let pages = doc_snapshot
                .slide_deck
                .frames
                .iter()
                .enumerate()
                .map(|(i, f)| {
                    let bids = f
                        .blocks
                        .iter()
                        .map(|b| b.id.as_str())
                        .collect::<Vec<_>>()
                        .join(",");
                    format!("P{}:`{}`({})[{}]", i + 1, f.id, f.title, bids)
                })
                .collect::<Vec<_>>()
                .join(" | ");
            format!("\nPPT 目录（{}，共 {} 页）：{}", doc_snapshot.slide_deck.title, doc_snapshot.slide_deck.frames.len(), pages)
        } else {
            String::new()
        };
        let workspace_root = self.vault.notebook_workspace_dir(&doc_snapshot.id);
        let active_preset = self.approval_gate.preset().await;
        let policy_ctx = active_preset.render_policy_context(&workspace_root);
        let sources_summary = if doc_snapshot.sources.is_empty() {
            String::new()
        } else {
            let list = doc_snapshot
                .sources
                .iter()
                .map(|s| {
                    let sz = s
                        .size_bytes
                        .map(|b| format!(", {}B", b))
                        .unwrap_or_default();
                    format!("`{}`({}, {}{})", s.id, s.title, s.kind, sz)
                })
                .collect::<Vec<_>>()
                .join(", ");
            format!("\n已附加学习资料（可用 read_study_file 读取全文）：{list}")
        };
        assembler.set_context(RuntimeContextSection {
            name: "canvas:state".into(),
            order: 100,
            text: format!(
                "当前笔记本：《{}》 (rev={}) | 当前舞台模式：{:?}\n{}\n首页进度模块数：{} | 重点课程数：{} | 画布卡片数：{} | 已提交 Step 数：{} | 框选标签数：{}\n卡片目录：{}{}{}{}",
                doc_snapshot.title,
                doc_snapshot.revision,
                active_teaching_mode,
                policy_ctx,
                doc_snapshot.topics.len(),
                doc_snapshot.focus_lessons.len(),
                doc_snapshot.cards.len(),
                doc_snapshot.steps.len(),
                doc_snapshot.pin_tags.len(),
                doc_snapshot
                    .cards
                    .iter()
                    .map(|c| format!("`{}`({})", c.id, c.title))
                    .collect::<Vec<_>>()
                    .join(", "),
                slide_summary,
                sources_summary,
                overview_hint
            ),
        });

        let mut new_msgs: Vec<Message> = Vec::new();
        if let Ok((is_head, Some(sys_msg))) =
            assembler.compute_system_update(&mut session_state.committed_prompt)
        {
            if is_head {
                session_state.history.insert(0, sys_msg);
            } else {
                new_msgs.push(sys_msg);
            }
        }
        if let Some(ctx_msg) =
            assembler.compute_runtime_context_delta(&mut session_state.last_runtime_ctx)
        {
            new_msgs.push(ctx_msg);
        }
        {
            let reg = self.skills.read().await;
            if let Some(cat) = reg.render_catalog_delta(&mut session_state.last_skill_hash) {
                new_msgs.push(Message::user_reminder("skill-catalog", cat));
            }
            // Proactive Mode-Aware Skill Injection: ONLY inject the active mode's single skill
            // (plus any explicitly requested selective_skills from Study Concierge — never dump all!)
            let mode_skill_name = active_teaching_mode.skill_name();
            if session_state.last_injected_mode_skill.as_deref() != Some(mode_skill_name) {
                if let Ok(loaded) = reg.load(mode_skill_name, true) {
                    new_msgs.push(Message::user_reminder(
                        "teaching-mode-skill",
                        SkillRegistry::render_skill_content(&loaded),
                    ));
                    session_state.last_injected_mode_skill = Some(mode_skill_name.to_string());
                }
                for extra in &cfg.selective_skills {
                    if extra != mode_skill_name {
                        if let Ok(loaded) = reg.load(extra, true) {
                            new_msgs.push(Message::user_reminder(
                                "concierge-selective-skill",
                                SkillRegistry::render_skill_content(&loaded),
                            ));
                        }
                    }
                }
            }
            for invoked in reg.resolve_user_gestures(&user_prompt) {
                new_msgs.push(Message::user_reminder("skill-invocation", invoked));
            }
        }

        let attached_imgs: Vec<(String, String)> = images
            .unwrap_or_default()
            .into_iter()
            .filter_map(|img| {
                let raw = img.base64_data.trim();
                if raw.is_empty() {
                    return None;
                }
                let cleaned = if let Some((_, b64)) = raw.split_once(";base64,") {
                    b64.to_string()
                } else {
                    raw.to_string()
                };
                let mime = if img.media_type.trim().is_empty() {
                    "image/jpeg".to_string()
                } else {
                    img.media_type
                };
                Some((mime, cleaned))
            })
            .collect();
        let user_msg = if attached_imgs.is_empty() {
            Message::user(&user_prompt)
        } else {
            Message::user_with_images(&user_prompt, attached_imgs)
        };
        self.append_session_jsonl("user/message", &serde_json::json!({ "text": user_prompt }));
        new_msgs.push(user_msg);
        let my_epoch = self.history_epoch.load(Ordering::SeqCst);
        session_state.history.extend(new_msgs);
        let mut local_history = session_state.history.clone();

        let (approval_tx, mut approval_rx) = mpsc::channel::<CommandApprovalRequest>(8);
        let tx_for_approvals = tx.clone();
        tokio::spawn(async move {
            while let Some(req) = approval_rx.recv().await {
                if tx_for_approvals
                    .send(RuntimeEvent::CommandApprovalRequired { request: req })
                    .await
                    .is_err()
                {
                    break;
                }
            }
        });

        let (ask_tx, mut ask_rx) = mpsc::channel::<AskUserRequest>(8);
        let tx_for_asks = tx.clone();
        tokio::spawn(async move {
            while let Some(req) = ask_rx.recv().await {
                if tx_for_asks
                    .send(RuntimeEvent::AskUserRequired { request: req })
                    .await
                    .is_err()
                {
                    break;
                }
            }
        });

        let (swarm_tx, mut swarm_rx) = mpsc::channel::<SwarmUpdateEvent>(16);
        let tx_for_swarm = tx.clone();
        tokio::spawn(async move {
            while let Some(update) = swarm_rx.recv().await {
                if tx_for_swarm
                    .send(RuntimeEvent::SwarmUpdate { update })
                    .await
                    .is_err()
                {
                    break;
                }
            }
        });

        let tool_ctx = StudyToolContext {
            document: Arc::clone(&turn_doc),
            skills: Arc::clone(&self.skills),
            current_focus: Arc::clone(&turn_focus),
            auth: Arc::clone(&self.auth),
            http: self.http.clone(),
            workspace_root,
            approval_gate: Arc::clone(&self.approval_gate),
            approval_tx: Some(approval_tx),
            ask_user_gate: Arc::clone(&self.ask_user_gate),
            ask_user_tx: Some(ask_tx),
            llm: Some(Arc::clone(&self.llm)),
            active_provider: cfg.provider.clone(),
            active_model: cfg.model.clone(),
            web_search_provider: cfg.web_search_provider.clone(),
            swarm_tx: Some(swarm_tx),
            cards_inserted_this_step: Arc::new(AtomicUsize::new(0)),
            nodes_inserted_this_step: Arc::new(AtomicUsize::new(0)),
            prefetch: false,
        };

        // Proactive Mode-Aware Tool Injection: pass curated tool subset for active TeachingMode
        let mut mode_tools = self.tools.schemas_for_mode(active_teaching_mode);

        let mut step_committed = false;
        let mut handover = false;
        let mut suppress_prefetch = false;
        let mut lesson_completed = false;
        let mut launched_stage: Option<StageKind> = None;
        let mut current_mode = active_teaching_mode;
        let mut accumulated_text = String::new();
        let mut accumulated_reasoning = String::new();
        let mut tool_session_msgs: Vec<SessionMessage> = Vec::new();
        let asst_msg_id = assistant_msg_id
            .unwrap_or_else(|| format!("a-bg-{}", &Uuid::new_v4().to_string()[..8]));
        let mut thinking_started_at: Option<Instant> = None;
        let mut thinking_duration_sec: Option<f64> = None;
        let mut visual_inspect_counts: HashMap<String, u8> = HashMap::new();

        for _sub_step in 0..24 {
            if cancel.is_cancelled() {
                break;
            }
            let req = GenerateRequest {
                provider: cfg.provider.clone(),
                model: cfg.model.clone(),
                messages: local_history.clone(),
                tools: mode_tools.clone(),
                max_tokens: max_tokens_for_effort(cfg.reasoning_effort),
                reasoning_effort: cfg.reasoning_effort,
                session_id: Some(turn_key.clone()),
            };

            let started = Instant::now();
            let mut stream_res = self.run_with_retry(req, cancel.clone()).await;
            // Graceful fallback for text-only models that reject visual-inspect image blocks:
            // strip images while keeping the programmatic overflow/overlap diagnostics text and retry once!
            if let Err(ref e) = stream_res {
                let err_lower = e.message.to_lowercase();
                if e.code == LlmFailureCode::InvalidRequest
                    && (err_lower.contains("image")
                        || err_lower.contains("vision")
                        || err_lower.contains("multimodal")
                        || err_lower.contains("unsupported"))
                    && strip_visual_inspect_images(&mut local_history)
                {
                    let retry_req = GenerateRequest {
                        provider: cfg.provider.clone(),
                        model: cfg.model.clone(),
                        messages: local_history.clone(),
                        tools: mode_tools.clone(),
                        max_tokens: max_tokens_for_effort(cfg.reasoning_effort),
                        reasoning_effort: cfg.reasoning_effort,
                        session_id: Some(turn_key.clone()),
                    };
                    stream_res = self.run_with_retry(retry_req, cancel.clone()).await;
                }
            }
            let mut stream = match stream_res {
                Ok(s) => s,
                Err(e) => {
                    if cancel.is_cancelled() {
                        self.clear_turn_cancel(&turn_key, run_id).await;
                        return;
                    }
                    if e.code != LlmFailureCode::Aborted && !cancel.is_cancelled() {
                        let _ = tx
                            .send(RuntimeEvent::Error {
                                message: e.to_string(),
                            })
                            .await;
                    }
                    session_state.history = local_history;
                    session_state.teaching_mode = current_mode;
                    self.session_states
                        .write()
                        .await
                        .insert(turn_key.clone(), session_state);
                    self.clear_turn_cancel(&turn_key, run_id).await;
                    let _ = tx
                        .send(RuntimeEvent::TurnFinished {
                            step_committed: false,
                            handover: false,
                            lesson_completed: false,
                        })
                        .await;
                    return;
                }
            };

            let mut assembler_blk = BlockAssembler::default();
            let mut announced_thinking = false;
            let mut last_usage: Option<TokenUsage> = None;
            let mut stream_failed = false;

            while let Some(item) = stream.next().await {
                match item {
                    Ok(chunk) => {
                        assembler_blk.push(&chunk);
                        match &chunk {
                            StreamChunk::ReasoningDelta { delta, .. } => {
                                if !announced_thinking {
                                    announced_thinking = true;
                                    if thinking_started_at.is_none() {
                                        thinking_started_at = Some(Instant::now());
                                    }
                                    let _ = tx.send(RuntimeEvent::ThinkingStarted).await;
                                }
                                accumulated_reasoning.push_str(delta);
                                let _ = tx
                                    .send(RuntimeEvent::ReasoningDelta {
                                        delta: delta.clone(),
                                    })
                                    .await;
                            }
                            StreamChunk::TextDelta { delta, .. } => {
                                if let Some(st) = thinking_started_at.take() {
                                    thinking_duration_sec =
                                        Some(st.elapsed().as_secs_f64().max(1.0).round());
                                }
                                accumulated_text.push_str(delta);
                                let _ = tx
                                    .send(RuntimeEvent::TextDelta {
                                        delta: delta.clone(),
                                    })
                                    .await;
                            }
                            StreamChunk::ToolCallStart { id, name, .. } => {
                                let _ = tx
                                    .send(RuntimeEvent::ToolStarted {
                                        id: id.clone(),
                                        name: name.clone(),
                                    })
                                    .await;
                            }
                            StreamChunk::Usage { usage } => {
                                last_usage = Some(usage.clone());
                                let elapsed = started.elapsed().as_secs_f64().max(0.05);
                                let mut tel = self.telemetry.write().await;
                                tel.total_tokens = usage.total_tokens();
                                tel.tokens_per_sec = usage.output_tokens as f64 / elapsed;
                                tel.cache_hit_pct = usage.cache_hit_rate();
                                tel.context_usage_pct =
                                    ((usage.total_tokens() as f64 / 1_048_576.0) * 100.0).min(100.0);
                                let _ = tx
                                    .send(RuntimeEvent::Telemetry { stats: tel.clone() })
                                    .await;
                            }
                            _ => {}
                        }
                    }
                    Err(e) => {
                        if e.code != LlmFailureCode::Aborted && !cancel.is_cancelled() {
                            let _ = tx
                                .send(RuntimeEvent::Error {
                                    message: e.to_string(),
                                })
                                .await;
                        }
                        // A mid-stream failure is NOT a normal EOF: never turn a partial
                        // assistant message into tool calls or continue the agent loop.
                        stream_failed = true;
                        break;
                    }
                }
            }

            if stream_failed {
                if cancel.is_cancelled() {
                    self.clear_turn_cancel(&turn_key, run_id).await;
                    return;
                }
                session_state.history = local_history;
                session_state.teaching_mode = current_mode;
                self.session_states
                    .write()
                    .await
                    .insert(turn_key.clone(), session_state);
                self.clear_turn_cancel(&turn_key, run_id).await;
                let _ = tx
                    .send(RuntimeEvent::TurnFinished {
                        step_committed: false,
                        handover: false,
                        lesson_completed: false,
                    })
                    .await;
                return;
            }

            {
                let mut tel = self.telemetry.write().await;
                tel.step_count += 1;
                let stats_snapshot = tel.clone();
                drop(tel);
                let _ = tx
                    .send(RuntimeEvent::Telemetry {
                        stats: stats_snapshot.clone(),
                    })
                    .await;
                let nb_id = self.document.read().await.id.clone();
                self.persist_telemetry(&stats_snapshot, last_usage.as_ref(), Some(&nb_id));
            }

            let assistant_msg = assembler_blk.into_message();
            let mut tool_calls: Vec<(String, String, String)> = assistant_msg
                .content
                .iter()
                .filter_map(|b| match b {
                    ContentBlock::ToolCall {
                        id,
                        name,
                        arguments,
                    } => Some((id.clone(), name.clone(), arguments.clone())),
                    _ => None,
                })
                .collect();
            // Stably order concluding tools (`commit_step`, `handover_control`) LAST within
            // a single tool batch so `stage_point_and_say` and stage edits always run first
            // and populate `turn_focus.bubble` BEFORE the final step snapshot is frozen!
            tool_calls.sort_by_key(|(_, name, _)| {
                if name == "commit_step" || name == "handover_control" {
                    1u8
                } else {
                    0u8
                }
            });

            self.append_session_jsonl(
                "assistant/message",
                &serde_json::to_value(&assistant_msg).unwrap_or_default(),
            );
            local_history.push(assistant_msg.clone());
            if self.history_epoch.load(Ordering::SeqCst) == my_epoch {
                self.history.write().await.push(assistant_msg);
            }

            if tool_calls.is_empty() {
                break;
            }

            let mut conclude_now = false;
            // CRITICAL (Fixes Anthropic HTTP 400): NEVER push user reminders into `self.history`
            // before ALL `tool_result` blocks for this assistant turn have been pushed!
            let mut deferred_reminders: Vec<Message> = Vec::new();
            let mut executed_for_visual: Vec<(String, String)> = Vec::new();
            for (tc_id, tc_name, tc_args) in tool_calls {
                if cancel.is_cancelled() {
                    let aborted_res = Message::tool_result(
                        &tc_id,
                        "已由用户中止，跳过该工具调用。",
                        true,
                    );
                    local_history.push(aborted_res.clone());
                    if self.history_epoch.load(Ordering::SeqCst) == my_epoch {
                        self.history.write().await.push(aborted_res);
                    }
                    continue;
                }
                let outcome = self
                    .tools
                    .execute_one_allowed(&tc_id, &tc_name, &tc_args, &tool_ctx, current_mode)
                    .await;
                if !outcome.is_error {
                    executed_for_visual.push((tc_name.clone(), tc_args.clone()));
                }
                if outcome.concludes_turn {
                    conclude_now = true;
                    step_committed = true;
                }
                if outcome.suppress_prefetch {
                    suppress_prefetch = true;
                }
                if outcome.concludes_turn && outcome.suppress_prefetch && !outcome.lesson_completed {
                    handover = true;
                }
                if outcome.lesson_completed {
                    lesson_completed = true;
                    suppress_prefetch = true;
                }
                if let Some(effect) = &outcome.ui_effect {
                    // When AI invokes `open_teaching_stage`, dynamically switch TeachingMode,
                    // defer that stage's SKILL.md injection until AFTER all tool_results are pushed,
                    // and refresh the curated Tool subset mid-turn!
                    if let StudyUiEffect::OpenStage { stage, .. } = effect {
                        launched_stage = Some(*stage);
                        let new_mode = match stage {
                            StageKind::Mindmap => TeachingMode::MindmapStep,
                            StageKind::Slide => TeachingMode::SlideStep,
                            StageKind::Exam => TeachingMode::ExamMode,
                            StageKind::Flashcard => TeachingMode::FlashcardMode,
                            StageKind::Canvas | StageKind::None => TeachingMode::CanvasStep,
                        };
                        current_mode = new_mode;
                        if self.history_epoch.load(Ordering::SeqCst) == my_epoch {
                            let mut cfg_w = self.config.write().await;
                            cfg_w.teaching_mode = new_mode;
                        }
                        mode_tools = self.tools.schemas_for_mode(new_mode);
                        let reg = self.skills.read().await;
                        let skill_name = new_mode.skill_name();
                        if let Ok(loaded) = reg.load(skill_name, true) {
                            deferred_reminders.push(Message::user_reminder(
                                "teaching-mode-skill",
                                SkillRegistry::render_skill_content(&loaded),
                            ));
                            session_state.last_injected_mode_skill = Some(skill_name.to_string());
                        }
                    }
                    let _ = tx
                        .send(RuntimeEvent::UiEffect {
                            effect: effect.clone(),
                        })
                        .await;
                }
                tool_session_msgs.push(SessionMessage {
                    id: format!("t-{}", outcome.tool_call_id),
                    role: "tool".into(),
                    text: outcome.content.clone(),
                    reasoning: None,
                    tool_name: Some(outcome.tool_name.clone()),
                    is_error: Some(outcome.is_error),
                    branch_label: None,
                    launched_stage: None,
                    is_lesson_completed: None,
                    next_suggestions: None,
                    thinking_duration_sec: None,
                    created_at: Utc::now(),
                });
                let tool_res_msg = Message::tool_result(
                    &outcome.tool_call_id,
                    &outcome.content,
                    outcome.is_error,
                );
                local_history.push(tool_res_msg.clone());
                if self.history_epoch.load(Ordering::SeqCst) == my_epoch {
                    self.history.write().await.push(tool_res_msg);
                }
                let _ = tx.send(RuntimeEvent::ToolFinished { outcome }).await;
            }
            if !deferred_reminders.is_empty() {
                local_history.extend(deferred_reminders.clone());
                if self.history_epoch.load(Ordering::SeqCst) == my_epoch {
                    self.history.write().await.extend(deferred_reminders);
                }
            }

            // Persist incremental stage progress back to originating notebook & session
            let tdoc_snap = turn_doc.read().await.clone();
            self.persist_turn_doc_update(
                &tdoc_snap,
                &origin_doc_id,
                origin_session_id.as_deref(),
                launched_stage,
                Some(current_mode),
                &[],
            )
            .await;

            // Visual self-correction feedback loop: right after building/editing a Slide page or Mindmap,
            // request a live rendered PNG + overflow diagnostics from the frontend and inject it for the model!
            if !conclude_now && !cancel.is_cancelled() && !executed_for_visual.is_empty() {
                let visual_msgs = self
                    .collect_visual_feedback_messages(
                        &executed_for_visual,
                        &tdoc_snap,
                        &mut visual_inspect_counts,
                        &tx,
                    )
                    .await;
                if !visual_msgs.is_empty() {
                    local_history.extend(visual_msgs.clone());
                    if self.history_epoch.load(Ordering::SeqCst) == my_epoch {
                        self.history.write().await.extend(visual_msgs);
                    }
                }
            }

            if conclude_now {
                break;
            }
        }

        // A replaced/stopped run must not persist stale stage/messages or emit a late
        // TurnFinished (it would clear the newer run's UI flags).
        if cancel.is_cancelled() {
            self.clear_turn_cancel(&turn_key, run_id).await;
            return;
        }

        // Persist final turn messages + stage snapshot durably (survives switching sessions OR notebooks!)
        let mut final_persisted_msgs = Vec::new();
        let mut final_tdoc = turn_doc.read().await.clone();

        // Guarantee the companion speech bubble is ALWAYS synced before `TurnFinished` —
        // especially on the final step when the model streams its closing explanation as
        // assistant text (either alongside `commit_step(isFinal: true)` or after tools finish).
        let streamed_clean = accumulated_text.trim();
        if !streamed_clean.is_empty() {
            let mut focus_w = turn_focus.write().await;
            let current_bubble_len = focus_w
                .bubble
                .as_deref()
                .map(|b| b.trim().chars().count())
                .unwrap_or(0);
            let streamed_len = streamed_clean.chars().count();
            if current_bubble_len == 0 || streamed_len > current_bubble_len + 16 {
                let synced_bubble = streamed_clean.to_string();
                focus_w.bubble = Some(synced_bubble.clone());
                if lesson_completed {
                    focus_w.pose = CompanionPose::Celebrating;
                }
                if step_committed {
                    if let Some(last_snap) = final_tdoc.steps.last_mut() {
                        last_snap.focus.bubble = Some(synced_bubble.clone());
                        if lesson_completed {
                            last_snap.focus.pose = CompanionPose::Celebrating;
                        }
                    }
                    if let Some(last_snap) = turn_doc.write().await.steps.last_mut() {
                        last_snap.focus.bubble = Some(synced_bubble.clone());
                        if lesson_completed {
                            last_snap.focus.pose = CompanionPose::Celebrating;
                        }
                    }
                }
                let sync_effect = StudyUiEffect::PointAndSay {
                    target_card_id: focus_w.target_card_id.clone(),
                    pose: focus_w.pose,
                    bubble: synced_bubble,
                };
                drop(focus_w);
                let _ = tx
                    .send(RuntimeEvent::UiEffect {
                        effect: sync_effect,
                    })
                    .await;
            }
        }

        let fallback_bubble = final_tdoc
            .steps
            .last()
            .and_then(|s| s.focus.bubble.clone())
            .unwrap_or_default();
        let final_text = if accumulated_text.trim().is_empty() && !fallback_bubble.trim().is_empty() {
            fallback_bubble
        } else {
            accumulated_text
        };
        if !final_text.trim().is_empty() || !accumulated_reasoning.trim().is_empty() || !tool_session_msgs.is_empty() {
            final_persisted_msgs.push(SessionMessage {
                id: asst_msg_id,
                role: "assistant".into(),
                text: final_text,
                reasoning: if accumulated_reasoning.is_empty() {
                    None
                } else {
                    Some(accumulated_reasoning)
                },
                tool_name: None,
                is_error: None,
                branch_label: branch_parent_step.map(|s| format!("Step {s}.1")),
                launched_stage,
                is_lesson_completed: if lesson_completed { Some(true) } else { None },
                next_suggestions: final_tdoc
                    .steps
                    .last()
                    .map(|s| s.next_suggestions.clone())
                    .filter(|v| !v.is_empty()),
                thinking_duration_sec,
                created_at: Utc::now(),
            });
            final_persisted_msgs.extend(tool_session_msgs);
        }

        self.persist_turn_doc_update(
            &final_tdoc,
            &origin_doc_id,
            origin_session_id.as_deref(),
            launched_stage,
            Some(current_mode),
            &final_persisted_msgs,
        )
        .await;

        // Save per-session LLM conversation state for future turns on this session
        session_state.history = local_history.clone();
        session_state.teaching_mode = current_mode;
        self.session_states
            .write()
            .await
            .insert(turn_key.clone(), session_state);
        if self.history_epoch.load(Ordering::SeqCst) == my_epoch {
            *self.history.write().await = local_history.clone();
            *self.focus.write().await = turn_focus.read().await.clone();
        }
        self.clear_turn_cancel(&turn_key, run_id).await;

        let _ = tx
            .send(RuntimeEvent::TurnFinished {
                step_committed,
                handover,
                lesson_completed,
            })
            .await;

        if step_committed
            && !suppress_prefetch
            && cfg.prefetch_next_step
            && !cancel.is_cancelled()
            && self.history_epoch.load(Ordering::SeqCst) == my_epoch
        {
            self.maybe_spawn_prefetch(
                turn_key.clone(),
                current_mode,
                final_tdoc.clone(),
                turn_focus.read().await.clone(),
                local_history.clone(),
                tx,
            )
            .await;
        }
    }

    async fn run_with_retry(
        &self,
        req: GenerateRequest,
        cancel: CancellationToken,
    ) -> Result<kernel_llm::ChunkStream, LlmError> {
        let mut delay_ms = 500u64;
        for attempt in 0..3 {
            match self.llm.stream(req.clone(), cancel.clone()).await {
                Ok(s) => return Ok(s),
                Err(e) if e.code.is_retryable() && attempt < 2 => {
                    tokio::select! {
                        _ = cancel.cancelled() => return Err(LlmError::new(LlmFailureCode::Aborted, "Cancelled")),
                        _ = tokio::time::sleep(std::time::Duration::from_millis(delay_ms)) => {}
                    }
                    delay_ms = (delay_ms * 2).min(10_000);
                }
                Err(e) => return Err(e),
            }
        }
        Err(LlmError::new(LlmFailureCode::Server, "Exhausted retries"))
    }

}

#[cfg(test)]
mod tests {
    use super::*;
    use kernel_llm::types::ReasoningEffort;
    use kernel_skills::SkillRegistry;
    use tokio::sync::RwLock;

    fn make_runtime_at(tmp: &std::path::Path) -> Arc<AcademyRuntime> {
        let vault = Arc::new(VaultStore::new(tmp.join("vault")).unwrap());
        let initial = VaultStore::empty_placeholder_document();
        let auth = Arc::new(CredentialManager::new(tmp.to_path_buf()));
        let llm = Arc::new(LlmRegistry::new(Arc::clone(&auth)));
        let skills = Arc::new(RwLock::new(SkillRegistry::new(None, vec![], None)));
        Arc::new(AcademyRuntime::new(
            tmp.to_path_buf(),
            auth,
            llm,
            vault,
            skills,
            initial,
        ))
    }

    #[tokio::test]
    async fn runtime_config_is_persisted_and_reloaded() {
        let tmp = std::env::temp_dir().join(format!("jj_rt_cfg_{}", Uuid::new_v4()));
        let rt = make_runtime_at(&tmp);
        let mut cfg = rt.get_config().await;
        cfg.model = "deepseek-v4-pro".into();
        cfg.teaching_mode = TeachingMode::CanvasStep;
        cfg.reasoning_effort = ReasoningEffort::High;
        cfg.permission_preset = PermissionPreset::ReadOnlySafe;
        rt.update_config(cfg).await;
        assert!(tmp.join("runtime_config.json").is_file());
        drop(rt);

        let reloaded = make_runtime_at(&tmp);
        let loaded = reloaded.get_config().await;
        assert_eq!(loaded.model, "deepseek-v4-pro");
        assert_eq!(loaded.teaching_mode, TeachingMode::CanvasStep);
        assert_eq!(loaded.reasoning_effort, ReasoningEffort::High);
        assert_eq!(loaded.permission_preset, PermissionPreset::ReadOnlySafe);
        assert_eq!(
            reloaded.approval_gate.preset().await,
            PermissionPreset::ReadOnlySafe
        );
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn set_document_bumps_history_epoch_only_when_view_changes() {
        let tmp = std::env::temp_dir().join(format!("jj_rt_epoch_{}", Uuid::new_v4()));
        let rt = make_runtime_at(&tmp);
        let e0 = rt.history_epoch.load(Ordering::SeqCst);

        let vault = Arc::clone(&rt.vault);
        let mut doc = vault.create_notebook("epoch 测试").unwrap();
        rt.set_document(doc.clone()).await; // placeholder -> notebook
        let e1 = rt.history_epoch.load(Ordering::SeqCst);
        assert_eq!(e1, e0 + 1);

        doc.sessions.push(StudySession {
            id: "sess-epoch-1".into(),
            title: "会话一".into(),
            teaching_mode: TeachingMode::CanvasStep,
            active_stage: StageKind::Canvas,
            messages: vec![],
            stage_data: None,
            updated_at: Utc::now(),
        });
        doc.active_session_id = Some("sess-epoch-1".into());
        rt.set_document(doc.clone()).await; // session switched inside same notebook
        let e2 = rt.history_epoch.load(Ordering::SeqCst);
        assert_eq!(e2, e1 + 1);

        rt.set_document(doc).await; // same view again -> no bump
        assert_eq!(rt.history_epoch.load(Ordering::SeqCst), e2);

        let _ = std::fs::remove_dir_all(tmp);
    }
}
