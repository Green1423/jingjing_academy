mod approvals;
mod compaction;
mod concierge;
mod config;
mod context_budget;
mod documents;
mod materials;
mod pin;
mod prefetch;
mod reasoning_resume;
mod session_state_store;
pub mod sessions;
mod tool_batch;
mod turn;
mod turn_context;
mod turn_prefetch;
mod tts_script;
mod visual_feedback;
pub use tts_script::TtsReadScript;

use chrono::Utc;
use kernel_auth::CredentialManager;
use kernel_llm::types::{Message, ReasoningEffort};
use kernel_llm::LlmRegistry;
use kernel_prompt::CommittedSectionsState;
use kernel_skills::SkillRegistry;
use kernel_tools::{
    ApprovalGate, AskUserGate, AskUserRequest, CommandApprovalRequest, PermissionPreset,
    StudyUiEffect, SwarmUpdateEvent, ToolEngine, ToolOutcome, VisualInspectGate,
    VisualInspectRequest,
};
use kernel_vault::*;
use prefetch::{PrefetchBuffer, PrefetchInflight, PrefetchUpdate};
pub use prefetch::{
    PrefetchChatProjection, PrefetchRegistration, PrefetchUpdate as PrefetchRecordEvent,
};
use serde::{Deserialize, Serialize};
use sessions::SessionConversationState;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::AtomicU64;
use std::sync::Arc;
use tokio::sync::RwLock;
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TelemetryStats {
    pub turn_count: u32,
    pub step_count: u32,
    /// Most recent model step with a provider measurement. Absent in older snapshots.
    #[serde(default)]
    pub usage_step: Option<u32>,
    pub tokens_per_sec: f64,
    pub total_tokens: u64,
    pub cache_hit_pct: f64,
    pub context_usage_pct: f64,
    pub provider: String,
    pub model: String,
    pub reasoning_effort: ReasoningEffort,
    /// Owning AI session for bottom-bar scoping. Missing on legacy telemetry.
    #[serde(default)]
    pub notebook_id: Option<String>,
    #[serde(default)]
    pub session_id: Option<String>,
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
    ToolPreparing {
        id: String,
        name: String,
    },
    ToolStarted {
        id: String,
        name: String,
        arguments: String,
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
    Compacted {
        report: CompactionReport,
    },
    CommandApprovalRequired {
        request: CommandApprovalRequest,
    },
    AskUserRequired {
        request: AskUserRequest,
    },
    LabTestRequired { request: kernel_tools::LabTestRequest },
    #[serde(rename_all = "camelCase")]
    LabTestClosed { request_id: String },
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
    /// A commit-required advancement turn ended without commit_step.
    /// All staged document/focus edits were discarded; UI should restore trust
    /// in the unchanged current Step and explain the rollback.
    StepDraftDiscarded {
        message: String,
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
    /// Context window of the selected model in tokens. 0 (or a pre-upgrade config
    /// file without this field) falls back to the legacy 1,048,576-token window.
    #[serde(default = "default_context_window")]
    pub context_window: u64,
    /// Max output tokens advertised by the selected model; reserved from the prompt
    /// budget. `None` derives `min(contextWindow / 4, 65_536)`.
    #[serde(default)]
    pub max_output_tokens: Option<u64>,
    /// One-shot model used only to turn a displayed script into a TTS read-script.
    /// Independent from the teaching model; requests carry no session history.
    #[serde(default = "default_tts_script_provider")]
    pub tts_script_provider: String,
    #[serde(default = "default_tts_script_model")]
    pub tts_script_model: String,
    #[serde(default = "default_tts_script_effort")]
    pub tts_script_reasoning_effort: ReasoningEffort,
}

fn default_context_window() -> u64 {
    context_budget::LEGACY_CONTEXT_WINDOW
}

fn default_tts_script_provider() -> String {
    "deepseek-official".into()
}

fn default_tts_script_model() -> String {
    "deepseek-flash".into()
}

fn default_tts_script_effort() -> ReasoningEffort {
    ReasoningEffort::Low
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
            context_window: context_budget::LEGACY_CONTEXT_WINDOW,
            max_output_tokens: None,
            tts_script_provider: default_tts_script_provider(),
            tts_script_model: default_tts_script_model(),
            tts_script_reasoning_effort: default_tts_script_effort(),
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
    #[serde(default)]
    sessions: HashMap<String, TelemetryStats>,
}

/// Pure-Rust Cordis-free Turn-by-Turn AgentLoop with KV-cache prefix preservation,
/// proactive mode-aware Skill + Tool injection, Compaction, Region Pin Ask, and 1-step Prefetch.
pub struct AcademyRuntime {
    /// Every writer takes this before reading/merging and through publication.
    /// Never hold the document lock while waiting on blocking vault work.
    save_gate: tokio::sync::Mutex<()>,
    session_id: String,
    session_log_path: PathBuf,
    session_state_dir: PathBuf,
    // Order state file reads, writes and removals. Never acquire save_gate or
    // document locks from within this gate, or hold session_states during I/O.
    session_io: Arc<tokio::sync::Mutex<()>>,
    telemetry_io: Arc<tokio::sync::Mutex<()>>,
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
    lab_test_gate: Arc<kernel_tools::LabTestGate>,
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
    session_telemetry: Arc<RwLock<HashMap<String, TelemetryStats>>>,
    turn_seq: Arc<AtomicU64>,
    turn_cancels: Arc<RwLock<HashMap<String, (u64, CancellationToken)>>>,
    session_states: Arc<RwLock<HashMap<String, SessionConversationState>>>,
    prefetch_cancel: Arc<RwLock<Option<CancellationToken>>>,
    prefetch_slot: Arc<RwLock<Option<PrefetchBuffer>>>,
    prefetch_inflight: Arc<RwLock<Option<Arc<PrefetchInflight>>>>,
    prefetch_observer: Arc<std::sync::RwLock<Option<tokio::sync::mpsc::UnboundedSender<PrefetchUpdate>>>>,
    prefetch_latest: tokio::sync::watch::Sender<Option<PrefetchUpdate>>,
    prefetch_job_seq: AtomicU64,
    /// Request-scoped tokens for ephemeral TTS read-script conversions. The
    /// user can stop narration without cancelling an unrelated teaching turn.
    tts_script_cancels: Arc<std::sync::Mutex<HashMap<String, CancellationToken>>>,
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
        let session_state_dir = app_data_dir.join(session_state_store::STATE_DIR_NAME);
        let telemetry_path = app_data_dir.join("telemetry.json");
        let telemetry_log_path = app_data_dir.join("telemetry_history.jsonl");
        let config_path = app_data_dir.join("runtime_config.json");
        // Persisted user settings (provider/model/effort/mode/preset/...). Missing or
        // malformed files silently fall back to defaults; unknown fields are ignored.
        let cfg = std::fs::read_to_string(&config_path)
            .ok()
            .and_then(|raw| serde_json::from_str::<RuntimeConfig>(&raw).ok())
            .unwrap_or_default();

        let persisted_initial = std::fs::read_to_string(&telemetry_path)
            .ok()
            .and_then(|raw| serde_json::from_str::<PersistedTelemetryFile>(&raw).ok());
        let initial_session_map: HashMap<String, TelemetryStats> = persisted_initial
            .as_ref()
            .map(|p| p.sessions.iter().map(|(key, stats)| {
                let mut stats = stats.clone();
                stats.provider = cfg.provider.clone();
                stats.model = cfg.model.clone();
                stats.reasoning_effort = cfg.reasoning_effort;
                (key.clone(), stats)
            }).collect())
            .unwrap_or_default();
        let initial_telemetry = persisted_initial
            .map(|mut p| {
                p.latest.provider = cfg.provider.clone();
                p.latest.model = cfg.model.clone();
                p.latest.reasoning_effort = cfg.reasoning_effort;
                p.latest
            })
            .unwrap_or(TelemetryStats {
                turn_count: 0,
                step_count: 0,
                usage_step: None,
                tokens_per_sec: 0.0,
                total_tokens: 0,
                cache_hit_pct: 0.0,
                context_usage_pct: 0.0,
                provider: cfg.provider.clone(),
                model: cfg.model.clone(),
                reasoning_effort: cfg.reasoning_effort,
                notebook_id: None,
                session_id: None,
            });

        Self {
            save_gate: tokio::sync::Mutex::new(()),
            session_id,
            session_log_path,
            session_state_dir,
            session_io: Arc::new(tokio::sync::Mutex::new(())),
            telemetry_io: Arc::new(tokio::sync::Mutex::new(())),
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
            lab_test_gate: Arc::default(),
            visual_inspect_gate: Arc::new(VisualInspectGate::new()),
            telemetry: Arc::new(RwLock::new(initial_telemetry)),
            session_telemetry: Arc::new(RwLock::new(initial_session_map)),
            config: Arc::new(RwLock::new(cfg)),
            document: Arc::new(RwLock::new(initial_doc)),
            focus: Arc::new(RwLock::new(FocusState {
                tts_bubble: None,
                tts_bubble_signature: None,
                narration_beats: Vec::new(),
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
            prefetch_inflight: Arc::new(RwLock::new(None)),
            prefetch_observer: Arc::new(std::sync::RwLock::new(None)),
            prefetch_latest: tokio::sync::watch::channel(None).0,
            prefetch_job_seq: AtomicU64::new(0),
            tts_script_cancels: Arc::new(std::sync::Mutex::new(HashMap::new())),
        }
    }
}

impl AcademyRuntime {
    async fn append_session_jsonl(&self, kind: &str, payload: &serde_json::Value) {
        let entry = serde_json::json!({
            "ts": Utc::now().to_rfc3339(),
            "kind": kind,
            "data": payload
        });
        let path = self.session_log_path.clone();
        let line = entry.to_string();
        let _ = tokio::task::spawn_blocking(move || {
            if let Err(error) = append_session_transcript_line(
                &path,
                &line,
                SESSION_TRANSCRIPT_MAX_BYTES,
            ) {
                eprintln!("[session-transcript] 追加会话日志失败：{error}");
            }
        })
        .await;
    }
}

const SESSION_TRANSCRIPT_MAX_BYTES: u64 = 5 * 1024 * 1024;

fn append_session_transcript_line(
    path: &std::path::Path,
    line: &str,
    max_bytes: u64,
) -> std::io::Result<()> {
    use std::io::Write;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    if std::fs::metadata(path).is_ok_and(|meta| meta.len() >= max_bytes) {
        let backup = path.with_extension("jsonl.1");
        let _ = std::fs::remove_file(&backup);
        let _ = std::fs::rename(path, &backup);
    }
    let mut file = std::fs::OpenOptions::new().create(true).append(true).open(path)?;
    writeln!(file, "{line}")
}

#[cfg(test)]
mod tests {
    use chrono::Utc;
    use std::sync::atomic::Ordering;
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
    async fn prefetch_and_foreground_stats_survive_concurrent_session_writes() {
        let tmp = std::env::temp_dir().join(format!("jj_rt_tel_{}", Uuid::new_v4()));
        let rt = make_runtime_at(&tmp);
        let usage = kernel_llm::types::TokenUsage {
            input_tokens: 10, output_tokens: 3, ..Default::default()
        };
        let a = rt.get_session_telemetry("book", "a").await;
        let b = rt.get_session_telemetry("book", "b").await;
        tokio::join!(
            rt.persist_telemetry("a", &a, Some(&usage), Some("book")),
            rt.persist_telemetry("b", &b, Some(&usage), Some("book")),
        );
        let snapshot: PersistedTelemetryFile =
            serde_json::from_slice(&std::fs::read(&rt.telemetry_path).unwrap()).unwrap();
        assert!(snapshot.sessions.contains_key("a") && snapshot.sessions.contains_key("b"));
        assert_eq!(snapshot.total_requests, 2);
        assert_eq!(snapshot.cumulative_input_tokens, 20);
        assert_eq!(snapshot.cumulative_output_tokens, 6);
        assert_eq!(std::fs::read_to_string(&rt.telemetry_log_path).unwrap().lines().count(), 2);
        let _ = std::fs::remove_dir_all(tmp);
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
        cfg.tts_script_provider = "opencode-go".into();
        cfg.tts_script_model = "glm-5-air".into();
        cfg.tts_script_reasoning_effort = ReasoningEffort::Xhigh;
        rt.update_config(cfg).await;
        assert!(tmp.join("runtime_config.json").is_file());
        drop(rt);

        let reloaded = make_runtime_at(&tmp);
        let loaded = reloaded.get_config().await;
        assert_eq!(loaded.model, "deepseek-v4-pro");
        assert_eq!(loaded.teaching_mode, TeachingMode::CanvasStep);
        assert_eq!(loaded.reasoning_effort, ReasoningEffort::High);
        // Auxiliary read-script selection is independent from the teaching model.
        assert_eq!(loaded.provider, "deepseek-official");
        assert_eq!(loaded.model, "deepseek-v4-pro");
        assert_eq!(loaded.tts_script_provider, "opencode-go");
        assert_eq!(loaded.tts_script_model, "glm-5-air");
        assert_eq!(loaded.tts_script_reasoning_effort, ReasoningEffort::Xhigh);
        assert_eq!(loaded.permission_preset, PermissionPreset::ReadOnlySafe);
        assert_eq!(
            reloaded.approval_gate.preset().await,
            PermissionPreset::ReadOnlySafe
        );
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[test]
    fn runtime_config_default_enables_prefetch_and_respects_explicit_false() {
        assert!(RuntimeConfig::default().prefetch_next_step);

        let missing: RuntimeConfig = serde_json::from_str(
            r#"{"provider":"deepseek-official","model":"deepseek-flash","proactivity":"gentle"}"#,
        )
        .unwrap();
        assert!(missing.prefetch_next_step);
        assert_eq!(missing.tts_script_provider, "deepseek-official");
        assert_eq!(missing.tts_script_model, "deepseek-flash");
        assert_eq!(missing.tts_script_reasoning_effort, ReasoningEffort::Low);

        let legacy: RuntimeConfig = serde_json::from_str(
            r#"{"provider":"deepseek-official","model":"deepseek-flash","prefetchNextStep":false,"proactivity":"gentle"}"#,
        )
        .unwrap();
        assert!(!legacy.prefetch_next_step);
    }

    #[tokio::test]
    async fn set_document_bumps_history_epoch_only_when_view_changes() {
        let tmp = std::env::temp_dir().join(format!("jj_rt_epoch_{}", Uuid::new_v4()));
        let rt = make_runtime_at(&tmp);
        let e0 = rt.history_epoch.load(Ordering::SeqCst);

        let vault = Arc::clone(&rt.vault);
        let mut doc = vault.create_notebook("epoch 测试").unwrap();
        rt.set_document(doc.clone()).await.unwrap(); // placeholder -> notebook
        let e1 = rt.history_epoch.load(Ordering::SeqCst);
        assert_eq!(e1, e0 + 1);

        doc.sessions.push(StudySession {
            id: "sess-epoch-1".into(),
            title: "会话一".into(),
            teaching_mode: TeachingMode::CanvasStep,
            active_stage: StageKind::Canvas,
            messages: vec![],
            stage_data: None,
            view_state: None,
            updated_at: Utc::now(),
        });
        doc.active_session_id = Some("sess-epoch-1".into());
        rt.set_document(doc.clone()).await.unwrap(); // session switched inside same notebook
        let e2 = rt.history_epoch.load(Ordering::SeqCst);
        assert_eq!(e2, e1 + 1);

        rt.set_document(doc).await.unwrap(); // same view again -> no bump
        assert_eq!(rt.history_epoch.load(Ordering::SeqCst), e2);

        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn stale_session_save_and_failed_switch_preserve_current_view() {
        let tmp = std::env::temp_dir().join(format!("jj_view_{}", Uuid::new_v4()));
        let rt = make_runtime_at(&tmp);
        let mut doc = rt.vault.create_notebook("切换测试").unwrap();
        let old = doc.clone();
        doc.revision += 2;
        doc.active_session_id = Some("newer".into());
        rt.set_document(doc.clone()).await.unwrap();
        let epoch = rt.history_epoch.load(Ordering::SeqCst);
        rt.set_document(old).await.unwrap();
        assert!(rt.switch_notebook("missing").await.is_err());
        assert_eq!(rt.history_epoch.load(Ordering::SeqCst), epoch);
        assert_eq!(rt.get_document().await.active_session_id, doc.active_session_id);
        assert_eq!(rt.vault.load_notebook(&doc.id).unwrap().revision, doc.revision);
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[test]
    fn session_transcript_rotates_before_unbounded_growth() {
        let tmp = std::env::temp_dir().join(format!("jj_transcript_rotate_{}", Uuid::new_v4()));
        std::fs::create_dir_all(&tmp).unwrap();
        let path = tmp.join("session.jsonl");
        append_session_transcript_line(&path, "aaaa", 10).unwrap();
        append_session_transcript_line(&path, "bbbbbbbbbb", 10).unwrap();
        append_session_transcript_line(&path, "cccc", 10).unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "cccc\n");
        let backup = path.with_extension("jsonl.1");
        let archived = std::fs::read_to_string(&backup).unwrap();
        assert!(archived.contains("aaaa\n") && archived.contains("bbbbbbbbbb\n"));
        assert!(!std::fs::read_to_string(&path).unwrap().contains("aaaa"));
        let _ = std::fs::remove_dir_all(tmp);
    }
}
