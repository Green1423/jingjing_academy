mod args;
mod approval;
mod dispatch_ask_user;
mod dispatch_branches;
mod dispatch_canvas;
mod dispatch_exam;
mod dispatch_exec;
mod dispatch_flashcard;
mod dispatch_mathboard;
mod dispatch_notebook;
mod dispatch_read;
mod dispatch_schedule;
mod dispatch_slide;
mod dispatch_stage;
mod dispatch_swarm;
mod dispatch_web;
mod schemas;
mod text;
pub mod ask_user;
pub mod embedded_python;
pub mod permissions;
pub mod read_tools;
pub mod swarm;
pub mod visual_inspect;
pub mod web_search;
pub use ask_user::{
    AskUserAnswer, AskUserGate, AskUserOption, AskUserQuestionAnswer, AskUserQuestionItem,
    AskUserRequest,
};
pub use permissions::{
    ApprovalDecision, ApprovalGate, ApprovalPolicy, CommandApprovalRequest, CommandRisk,
    CommandVerdict, PermissionPreset, SandboxMode,
};
pub use swarm::{SwarmUpdateEvent, SwarmWorkerSpec, SwarmWorkerStatus};
pub use visual_inspect::{VisualInspectGate, VisualInspectRequest, VisualInspectResult};

pub(crate) use text::strip_html_tags;

use kernel_auth::CredentialManager;
use kernel_llm::types::ToolSchema;
use kernel_llm::LlmRegistry;
use kernel_skills::SkillRegistry;
use kernel_vault::*;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::PathBuf;
use std::sync::atomic::AtomicUsize;
use std::sync::{Arc, Mutex};
use thiserror::Error;
use tokio::sync::{mpsc, RwLock};

pub const DEFAULT_MAX_INLINE_CHARS: usize = 24_000;

#[derive(Debug, Error)]
pub enum ToolError {
    #[error("UNKNOWN_TOOL: {0}")]
    UnknownTool(String),
    #[error("INVALID_ARGS: {0}")]
    InvalidArgs(String),
    #[error("EXECUTION_FAILED: {0}")]
    ExecutionFailed(String),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolOutcome {
    pub tool_call_id: String,
    pub tool_name: String,
    pub content: String,
    pub is_error: bool,
    /// When true (`commit_step` / `handover_control`), the AgentLoop finishes this Turn
    /// immediately and hands control back to the learner!
    pub concludes_turn: bool,
    /// When true (`handover_control` or final `commit_step`), 1-step speculative prefetch is suppressed.
    pub suppress_prefetch: bool,
    /// When true (`commit_step` with `isFinal: true`), signals the learner that the current lesson/topic has concluded.
    #[serde(default)]
    pub lesson_completed: bool,
    /// Optional structured UI mutation emitted live to the frontend.
    pub ui_effect: Option<StudyUiEffect>,
}

struct DispatchOutput {
    content: String,
    concludes_turn: bool,
    suppress_prefetch: bool,
    lesson_completed: bool,
    ui_effect: Option<StudyUiEffect>,
}

impl DispatchOutput {
    fn step(content: impl Into<String>, ui_effect: Option<StudyUiEffect>) -> Self {
        Self {
            content: content.into(),
            concludes_turn: false,
            suppress_prefetch: false,
            lesson_completed: false,
            ui_effect,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum StudyUiEffect {
    #[serde(rename_all = "camelCase")]
    CanvasMutated {
        document: CanvasDocument,
        #[serde(default)]
        focus_target_id: Option<String>,
    },
    FocusCamera {
        target_card_id: String,
    },
    PointAndSay {
        target_card_id: Option<String>,
        pose: CompanionPose,
        bubble: String,
    },
    TracePath {
        edge_id: String,
    },
    RevealLayer {
        up_to_step: u32,
    },
    StepCommitted {
        snapshot: StepSnapshot,
    },
    #[serde(rename_all = "camelCase")]
    HandoverControl {
        target_card_id: Option<String>,
        prompt: String,
        #[serde(default)]
        title: Option<String>,
        #[serde(default)]
        questions: Vec<AskUserQuestionItem>,
    },
    OpenStage {
        stage: StageKind,
        title: String,
        reason: String,
    },
    #[serde(rename_all = "camelCase")]
    SessionCreated {
        session_id: String,
        title: String,
        initial_prompt: Option<String>,
        target_stage: StageKind,
        teaching_mode: TeachingMode,
        #[serde(default)]
        skills: Vec<String>,
        auto_open: bool,
    },
    #[serde(rename_all = "camelCase")]
    SessionResumed {
        session_id: String,
        title: String,
        follow_up_prompt: Option<String>,
        #[serde(default)]
        target_stage: Option<StageKind>,
        #[serde(default)]
        skills: Vec<String>,
        auto_open: bool,
    },
    /// Mainline asks the frontend to materialize and run a child teaching
    /// session. The complete course arrangement and this one concrete task are
    /// sent to the new branch; the mainline never fabricates the deliverable.
    #[serde(rename_all = "camelCase")]
    TeachingBranchCreated {
        session_id: String,
        title: String,
        task: String,
        course_arrangement: String,
        initial_prompt: String,
        target_stage: StageKind,
        teaching_mode: TeachingMode,
        #[serde(default)]
        skills: Vec<String>,
    },
}

pub struct StudyToolContext {
    pub document: Arc<RwLock<CanvasDocument>>,
    pub skills: Arc<RwLock<SkillRegistry>>,
    pub current_focus: Arc<RwLock<FocusState>>,
    pub auth: Arc<CredentialManager>,
    pub http: reqwest::Client,
    pub workspace_root: PathBuf,
    pub approval_gate: Arc<ApprovalGate>,
    pub approval_tx: Option<mpsc::Sender<CommandApprovalRequest>>,
    pub ask_user_gate: Arc<AskUserGate>,
    pub ask_user_tx: Option<mpsc::Sender<AskUserRequest>>,
    pub llm: Option<Arc<LlmRegistry>>,
    pub active_provider: String,
    pub active_model: String,
    pub web_search_provider: String,
    pub swarm_tx: Option<mpsc::Sender<SwarmUpdateEvent>>,
    pub cards_inserted_this_step: Arc<AtomicUsize>,
    pub nodes_inserted_this_step: Arc<AtomicUsize>,
    /// Successful `commit_step` calls in THIS model turn. A batch/model that
    /// repeats `commit_step` must never append the same Step twice.
    pub step_commits_this_turn: Arc<AtomicUsize>,
    /// The id of the single mindmap node inserted during this turn. A
    /// mindmap commit_step is accepted only when stage_point_and_say anchored
    /// this exact id, so a Step cannot silently bundle several nodes and only
    /// remember the last focus target.
    pub new_mindmap_node_this_step: Arc<Mutex<Option<String>>>,
    /// Brand-new canvas card ids created during the current Step. `commit_step`
    /// refuses to seal a canvas Step while any of them is still an isolated
    /// knowledge card; connecting every card is a teaching invariant, not a
    /// best-effort style hint the model may forget between tool calls.
    pub new_canvas_cards_this_step: Arc<Mutex<Vec<String>>>,
    /// True for speculative 1-step prefetch runs: side-effecting tools (shell,
    /// Python, network, swarm) must never execute for real in a shadow run.
    pub prefetch: bool,
    /// True when the current turn belongs to any child branch (Step follow-up
    /// or a mainline-delegated teaching task). Only a mainline may delegate.
    pub origin_is_branch: bool,
    /// True only for a branch producing a concrete mainline-delegated task:
    /// it may create the whole requested artifact in one production turn.
    pub is_teaching_branch: bool,
    /// Delegations accepted during this model turn (bounded per turn).
    pub teaching_branches_this_turn: Arc<AtomicUsize>,
}

pub struct ToolEngine {
    max_inline_chars: usize,
}

/// Who is calling the tool engine. Teaching modes describe the stage workflow;
/// the role narrows that workflow to the capabilities this actor is allowed to
/// use. This is enforced both when exposing schemas and again at execution.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ToolRole {
    Teacher,
    TeachingBranch,
    StepFollowup,
    Prefetch,
    ConciergeAcademic,
    ConciergeSystem,
    ConciergeExam,
}

impl ToolRole {
    /// Central role policy. `None` means the role does not narrow the mode.
    fn permits(self, name: &str) -> bool {
        match self {
            Self::Teacher => true,
            Self::TeachingBranch => !matches!(
                name,
                "delegate_teaching_task"
                    | "open_teaching_stage"
                    | "move_step"
                    | "delete_step"
                    | "handover_control"
                    | "ask_user"
                    | "swarm_dispatch"
                    | "exam_grade_submission"
            ),
            Self::StepFollowup => !matches!(
                name,
                "delegate_teaching_task" | "commit_step" | "move_step" | "delete_step" | "handover_control"
            ),
            Self::Prefetch => !matches!(
                name,
                "delegate_teaching_task"
                    | "study_file_create"
                    | "study_file_select"
                    | "run_python"
                    | "run_command"
                    | "web_search"
                    | "web_fetch"
                    | "swarm_dispatch"
                    | "ask_user"
                    | "exam_create_paper"
                    | "exam_grade_submission"
                    | "notebook_update_overview"
                    | "schedule_study_task"
                    | "skill"
            ),
            Self::ConciergeAcademic => true,
            Self::ConciergeSystem => matches!(
                name,
                "notebook_update_overview"
                    | "notebook_read_state"
                    | "stage_read_canvas"
                    | "stage_read_mindmap"
                    | "stage_read_slides"
                    | "stage_read_exam"
                    | "stage_read_flashcards"
                    | "schedule_study_task"
                    | "list_study_schedules"
                    | "read_study_file"
                    | "read_pdf_pages"
            ),
            Self::ConciergeExam => matches!(
                name,
                "exam_create_paper"
                    | "notebook_read_state"
                    | "stage_read_exam"
                    | "read_study_file"
                    | "read_pdf_pages"
            ),
        }
    }
}

impl Default for ToolEngine {
    fn default() -> Self {
        Self {
            max_inline_chars: DEFAULT_MAX_INLINE_CHARS,
        }
    }
}

impl ToolEngine {
    /// Returns only the curated tool subset tailored to the active `TeachingMode`.
    pub fn schemas_for_mode(&self, mode: TeachingMode) -> Vec<ToolSchema> {
        self.schemas_for_role(mode, ToolRole::Teacher)
    }

    /// Schemas visible to a concrete agent role (the only tools it can call).
    pub fn schemas_for_role(&self, mode: TeachingMode, role: ToolRole) -> Vec<ToolSchema> {
        let allowed = mode.allowed_tools();
        self.schemas()
            .into_iter()
            .filter(|s| allowed.contains(&s.name.as_str()) && role.permits(&s.name))
            .collect()
    }

    pub fn schemas(&self) -> Vec<ToolSchema> {
        schemas::all_tool_schemas()
    }

    pub async fn execute_one(
        &self,
        tool_call_id: &str,
        name: &str,
        raw_args: &str,
        ctx: &StudyToolContext,
    ) -> ToolOutcome {
        let args: Value = match serde_json::from_str::<Value>(raw_args) {
            Ok(v) if v.is_object() => v,
            _ => {
                return ToolOutcome {
                    tool_call_id: tool_call_id.into(),
                    tool_name: name.into(),
                    content: format!("Error: INVALID_ARGS — expected JSON object, got: {raw_args}"),
                    is_error: true,
                    concludes_turn: false,
                    suppress_prefetch: false,
                    lesson_completed: false,
                    ui_effect: None,
                };
            }
        };

        let result = self.dispatch(name, &args, ctx).await;
        match result {
            Ok(out) => {
                let mut text = out.content;
                // post_execute: spill/truncate oversized tool output cleanly
                if text.chars().count() > self.max_inline_chars {
                    let head: String = text.chars().take(self.max_inline_chars / 2).collect();
                    let tail: String = text
                        .chars()
                        .rev()
                        .take(2048)
                        .collect::<String>()
                        .chars()
                        .rev()
                        .collect();
                    text = format!("{head}\n\n[... 已按预算截断过长输出 ...]\n\n{tail}");
                }
                ToolOutcome {
                    tool_call_id: tool_call_id.into(),
                    tool_name: name.into(),
                    content: text,
                    is_error: false,
                    concludes_turn: out.concludes_turn,
                    suppress_prefetch: out.suppress_prefetch,
                    lesson_completed: out.lesson_completed,
                    ui_effect: out.ui_effect,
                }
            }
            Err(err) => ToolOutcome {
                tool_call_id: tool_call_id.into(),
                tool_name: name.into(),
                content: format!("Error: {err}"),
                is_error: true,
                concludes_turn: false,
                suppress_prefetch: false,
                lesson_completed: false,
                ui_effect: None,
            },
        }
    }

    /// Execute a tool only if the active teaching mode exposes it in its curated
    /// tool list. `schemas_for_mode()` alone is *not* an authorization boundary:
    /// a prompt-injected model can still emit the name of a hidden tool, so the
    /// same whitelist is re-checked here right before dispatch.
    pub async fn execute_one_allowed(
        &self,
        tool_call_id: &str,
        name: &str,
        raw_args: &str,
        ctx: &StudyToolContext,
        mode: TeachingMode,
    ) -> ToolOutcome {
        self.execute_one_allowed_for_role(tool_call_id, name, raw_args, ctx, mode, ToolRole::Teacher)
            .await
    }

    /// Re-check mode and role policy immediately before dispatch. Hidden tools
    /// are never an authorization boundary on their own.
    pub async fn execute_one_allowed_for_role(
        &self,
        tool_call_id: &str,
        name: &str,
        raw_args: &str,
        ctx: &StudyToolContext,
        mode: TeachingMode,
        role: ToolRole,
    ) -> ToolOutcome {
        if !mode.allowed_tools().contains(&name) || !role.permits(name) {
            return ToolOutcome {
                tool_call_id: tool_call_id.into(),
                tool_name: name.into(),
                content: format!(
                    "Error: TOOL_NOT_ALLOWED — 工具 `{name}` 不在当前角色 {role:?} / 教学模式 {mode:?} 允许的工具集中，已拒绝执行。"
                ),
                is_error: true,
                concludes_turn: false,
                suppress_prefetch: false,
                lesson_completed: false,
                ui_effect: None,
            };
        }
        self.execute_one(tool_call_id, name, raw_args, ctx).await
    }

    async fn dispatch(
        &self,
        name: &str,
        args: &Value,
        ctx: &StudyToolContext,
    ) -> Result<DispatchOutput, ToolError> {
        match name {
            "notebook_update_overview" => dispatch_notebook::update_overview(args, ctx).await,
            "open_teaching_stage" => dispatch_stage::open_teaching_stage(args, ctx).await,
            "study_file_select" => dispatch_stage::study_file_select(args, ctx).await,
            "study_file_create" => dispatch_stage::study_file_create(args, ctx).await,
            "canvas_upsert_card" => dispatch_canvas::upsert_card(args, ctx).await,
            "canvas_insert_math_image" => dispatch_canvas::insert_math_image(args, ctx).await,
            "markdown_note_upsert" => dispatch_canvas::markdown_note_upsert(args, ctx).await,
            "mathboard_read" => dispatch_mathboard::mathboard_read(args, ctx).await,
            "mathboard_upsert" => dispatch_mathboard::mathboard_upsert(args, ctx).await,
            "mathboard_remove" => dispatch_mathboard::mathboard_remove(args, ctx).await,
            "canvas_connect" => dispatch_canvas::connect(args, ctx).await,
    "mindmap_upsert_node" => dispatch_canvas::upsert_mindmap_node(args, ctx).await,
    "mindmap_move_node" => dispatch_canvas::move_mindmap_node(args, ctx).await,
    "mindmap_delete_node" => dispatch_canvas::delete_mindmap_node(args, ctx).await,
            "slide_create_deck" => dispatch_slide::create_deck(args, ctx).await,
            "slide_upsert_block" => dispatch_slide::upsert_block(args, ctx).await,
            "slide_set_frame_notes" => dispatch_slide::set_frame_notes(args, ctx).await,
            "stage_point_and_say" => dispatch_stage::stage_point_and_say(args, ctx).await,
            "stage_trace_path" => dispatch_stage::stage_trace_path(args, ctx).await,
            "stage_focus_camera" => dispatch_stage::stage_focus_camera(args, ctx).await,
    "commit_step" => dispatch_stage::commit_step(args, ctx).await,
    "move_step" => dispatch_stage::move_step(args, ctx).await,
    "delete_step" => dispatch_stage::delete_step(args, ctx).await,
    "stage_read_steps" => dispatch_stage::stage_read_steps(args, ctx).await,
            "handover_control" => dispatch_stage::handover_control(args, ctx).await,
            "skill" => dispatch_read::skill(args, ctx).await,
            "web_search" => dispatch_web::search(args, ctx).await,
            "web_fetch" => dispatch_web::fetch(args, ctx).await,
            "read_study_file" => dispatch_read::read_study_file(args, ctx).await,
            "read_pdf_pages" => dispatch_read::read_pdf_pages(args, ctx).await,
            "stage_read_canvas" => dispatch_read::stage_read_canvas(args, ctx).await,
            "stage_read_mindmap" => dispatch_read::stage_read_mindmap(args, ctx).await,
            "stage_read_slides" => dispatch_read::stage_read_slides(args, ctx).await,
            "stage_read_exam" => dispatch_read::stage_read_exam(args, ctx).await,
            "stage_read_flashcards" => dispatch_read::stage_read_flashcards(args, ctx).await,
            "notebook_read_state" => dispatch_read::notebook_read_state(args, ctx).await,
            "run_python" => dispatch_exec::run_python(args, ctx).await,
            "run_command" => dispatch_exec::run_command(args, ctx).await,
            "ask_user" => dispatch_ask_user::ask_user(args, ctx).await,
            "exam_create_paper" => dispatch_exam::create_paper(args, ctx).await,
            "exam_grade_submission" => dispatch_exam::grade_submission(args, ctx).await,
            "flashcard_create_deck" => dispatch_flashcard::create_deck(args, ctx).await,
            "flashcard_upsert_card" => dispatch_flashcard::upsert_card(args, ctx).await,
            "notebook_create_session" => dispatch_notebook::create_session(args, ctx).await,
            "notebook_resume_session" => dispatch_notebook::resume_session(args, ctx).await,
            "delegate_teaching_task" => dispatch_branches::delegate_teaching_task(args, ctx).await,
            "schedule_study_task" => dispatch_schedule::schedule_study_task(args, ctx).await,
            "list_study_schedules" => dispatch_schedule::list_study_schedules(args, ctx).await,
            "delete_study_schedule" => dispatch_schedule::delete_study_schedule(args, ctx).await,
            "swarm_dispatch" => dispatch_swarm::swarm_dispatch(args, ctx).await,
            other => Err(ToolError::UnknownTool(other.into())),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::Ordering;

    pub(crate) fn test_ctx(tmp: &std::path::Path, prefetch: bool) -> StudyToolContext {
        let vault = VaultStore::new(tmp.join("vault")).unwrap();
        let doc = vault.create_notebook("工具权限测试").unwrap();
        StudyToolContext {
            document: Arc::new(RwLock::new(doc)),
            skills: Arc::new(RwLock::new(SkillRegistry::new(None, vec![], None))),
            current_focus: Arc::new(RwLock::new(FocusState {
                tts_bubble: None,
                tts_bubble_signature: None,
                narration_beats: Vec::new(),
                target_card_id: None,
                pose: CompanionPose::Idle,
                bubble: None,
                highlighted_edge_id: None,
                handover: false,
            })),
            auth: Arc::new(CredentialManager::new(tmp.to_path_buf())),
            http: reqwest::Client::new(),
            workspace_root: tmp.to_path_buf(),
            approval_gate: Arc::new(ApprovalGate::new(tmp.join("audit.jsonl"))),
            approval_tx: None,
            ask_user_gate: Arc::new(AskUserGate::new()),
            ask_user_tx: None,
            llm: None,
            active_provider: "deepseek-official".into(),
            active_model: "deepseek-flash".into(),
            web_search_provider: "auto".into(),
            swarm_tx: None,
            cards_inserted_this_step: Arc::new(AtomicUsize::new(0)),
            nodes_inserted_this_step: Arc::new(AtomicUsize::new(0)),
            step_commits_this_turn: Arc::new(AtomicUsize::new(0)),
            new_mindmap_node_this_step: Arc::new(std::sync::Mutex::new(None)),
            new_canvas_cards_this_step: Arc::new(std::sync::Mutex::new(Vec::new())),
            prefetch,
            origin_is_branch: false,
            is_teaching_branch: false,
            teaching_branches_this_turn: Arc::new(AtomicUsize::new(0)),
        }
    }

    #[tokio::test]
    async fn hidden_tools_are_rejected_before_dispatch() {
        let tmp = std::env::temp_dir().join(format!("jj_tool_allow_{}", uuid::Uuid::new_v4()));
        let ctx = test_ctx(&tmp, false);
        let engine = ToolEngine::default();

        // GeneralChat does not expose run_command, so even a prompt-injected tool name is refused.
        let out = engine
            .execute_one_allowed(
                "tc-hidden",
                "run_command",
                r#"{"command":"echo hi"}"#,
                &ctx,
                TeachingMode::GeneralChat,
            )
            .await;
        assert!(out.is_error);
        assert!(out.content.contains("TOOL_NOT_ALLOWED"));

        // The overview tool is part of the general-chat starter set (used by the initial prompt).
        assert!(TeachingMode::GeneralChat
            .allowed_tools()
            .contains(&"notebook_update_overview"));

        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn side_effect_tools_require_approval_or_fail_closed() {
        let tmp = std::env::temp_dir().join(format!("jj_tool_gate_{}", uuid::Uuid::new_v4()));
        let ctx = test_ctx(&tmp, false);
        let engine = ToolEngine::default();

        // ExamMode exposes run_python; with no approval channel the new gate must fail closed.
        let out = engine
            .execute_one_allowed(
                "tc-py",
                "run_python",
                r#"{"code":"print(1)"}"#,
                &ctx,
                TeachingMode::ExamMode,
            )
            .await;
        assert!(out.is_error);
        assert!(out.content.contains("APPROVAL_UNAVAILABLE"));

        let out = engine
            .execute_one_allowed(
                "tc-web",
                "web_search",
                r#"{"query":"any"}"#,
                &ctx,
                TeachingMode::GeneralChat,
            )
            .await;
        assert!(out.is_error);
        assert!(out.content.contains("APPROVAL_UNAVAILABLE"));

        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn prefetch_cannot_run_real_side_effects() {
        let tmp = std::env::temp_dir().join(format!("jj_tool_prefetch_{}", uuid::Uuid::new_v4()));
        let ctx = test_ctx(&tmp, true);
        let engine = ToolEngine::default();
        let out = engine
            .execute_one(
                "tc-prefetch",
                "run_python",
                r#"{"code":"print(1)"}"#,
                &ctx,
            )
            .await;
        assert!(out.is_error);
        assert!(out.content.contains("PREFETCH_BLOCKED"));
        let out = engine
            .execute_one_allowed(
                "tc-prefetch-switch",
                "open_teaching_stage",
                r#"{"stage":"mindmap","reason":"预取不应切换文件"}"#,
                &ctx,
                TeachingMode::CanvasStep,
            )
            .await;
        assert!(out.is_error);
        assert!(out.content.contains("PREFETCH_BLOCKED"));
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[test]
    fn teaching_mode_filters_tool_schemas() {
        let reg = ToolEngine::default();

        let mm: Vec<String> = reg
            .schemas_for_mode(TeachingMode::MindmapStep)
            .into_iter()
            .map(|s| s.name)
            .collect();
        assert!(mm.contains(&"mindmap_upsert_node".to_string()));
        assert!(!mm.contains(&"slide_upsert_block".to_string()));

        let slide: Vec<String> = reg
            .schemas_for_mode(TeachingMode::SlideStep)
            .into_iter()
            .map(|s| s.name)
            .collect();
        assert!(slide.contains(&"slide_create_deck".to_string()));
        assert!(slide.contains(&"slide_upsert_block".to_string()));
        assert!(slide.contains(&"slide_set_frame_notes".to_string()));
        assert!(!slide.contains(&"mindmap_upsert_node".to_string()));

        let deck_schema = reg
            .schemas_for_mode(TeachingMode::SlideStep)
            .into_iter()
            .find(|s| s.name == "slide_create_deck")
            .expect("slide_create_deck schema");
        let deck_schema_text = deck_schema.parameters.to_string();
        assert!(deck_schema_text.contains("\"notes\""));
        assert!(deck_schema_text.contains("120~260"));
        let notes_schema = reg
            .schemas_for_mode(TeachingMode::SlideStep)
            .into_iter()
            .find(|s| s.name == "slide_set_frame_notes")
            .expect("slide_set_frame_notes schema");
        let notes_schema_text = notes_schema.parameters.to_string();
        assert!(notes_schema_text.contains("\"frameIndex\""));
        assert!(notes_schema_text.contains("\"notes\""));
        assert!(notes_schema.parameters["required"]
            .as_array()
            .is_some_and(|arr| arr.iter().any(|v| v.as_str() == Some("notes"))));

        let paper: Vec<String> = reg
            .schemas_for_mode(TeachingMode::PaperReading)
            .into_iter()
            .map(|s| s.name)
            .collect();
        assert!(paper.contains(&"web_search".to_string()));
        assert!(paper.contains(&"web_fetch".to_string()));
    }

    #[test]
    fn open_teaching_stage_is_available_in_all_learning_modes() {
        let reg = ToolEngine::default();
        for mode in [
            TeachingMode::CanvasStep,
            TeachingMode::MindmapStep,
            TeachingMode::SlideStep,
            TeachingMode::MathStep,
            TeachingMode::SocraticDrill,
            TeachingMode::PaperReading,
            TeachingMode::ExamMode,
            TeachingMode::FlashcardMode,
        ] {
            assert!(
                mode.allowed_tools().contains(&"open_teaching_stage"),
                "{mode:?} must allow switching files/stages"
            );
            assert!(
                reg.schemas_for_mode(mode)
                    .iter()
                    .any(|schema| schema.name == "open_teaching_stage"),
                "{mode:?} must expose the switch-stage schema"
            );
        }
        assert!(!TeachingMode::Concierge
            .allowed_tools()
            .contains(&"open_teaching_stage"));
    }

    #[tokio::test]
    async fn commit_step_final_marks_completion_and_suppresses_prefetch() {
        let tmp = std::env::temp_dir().join(format!("jj_tool_test_{}", uuid::Uuid::new_v4()));
        let vault = VaultStore::new(tmp.clone()).unwrap();
        let doc = vault.create_notebook("微积分测试本").unwrap();
        let ctx = StudyToolContext {
            document: Arc::new(RwLock::new(doc)),
            skills: Arc::new(RwLock::new(SkillRegistry::new(
                None,
                vec![],
                Some(vault.bundled_skills_dir()),
            ))),
            current_focus: Arc::new(RwLock::new(FocusState {
                tts_bubble: None,
                tts_bubble_signature: None,
                narration_beats: Vec::new(),
                target_card_id: None,
                pose: CompanionPose::Idle,
                bubble: None,
                highlighted_edge_id: None,
                handover: false,
            })),
            auth: Arc::new(CredentialManager::new(tmp.clone())),
            http: reqwest::Client::new(),
            workspace_root: tmp.clone(),
            approval_gate: Arc::new(ApprovalGate::new(tmp.join("audit.jsonl"))),
            approval_tx: None,
            ask_user_gate: Arc::new(AskUserGate::new()),
            ask_user_tx: None,
            llm: None,
            active_provider: "deepseek-official".into(),
            active_model: "deepseek-flash".into(),
            web_search_provider: "auto".into(),
            swarm_tx: None,
            cards_inserted_this_step: Arc::new(AtomicUsize::new(0)),
            nodes_inserted_this_step: Arc::new(AtomicUsize::new(0)),
            step_commits_this_turn: Arc::new(AtomicUsize::new(0)),
            new_mindmap_node_this_step: Arc::new(std::sync::Mutex::new(None)),
            new_canvas_cards_this_step: Arc::new(std::sync::Mutex::new(Vec::new())),
            prefetch: false,
            origin_is_branch: false,
            is_teaching_branch: false,
            teaching_branches_this_turn: Arc::new(AtomicUsize::new(0)),
        };

        let engine = ToolEngine::default();
        let outcome = engine
            .execute_one(
                "tc-final",
                "commit_step",
                r#"{"summary":"一节收束总结","bubble":"本节核心公式已全部推导完毕！","isFinal":true,"nextSuggestions":["尝试用定义求 sin x 导数","做两道混合极限题"]}"#,
                &ctx,
            )
            .await;

        assert!(!outcome.is_error);
        assert!(outcome.concludes_turn);
        assert!(outcome.suppress_prefetch);
        assert!(outcome.lesson_completed);
        assert!(outcome.content.contains("本节讲解已完成"));

        let focus = ctx.current_focus.read().await;
        assert_eq!(focus.pose, CompanionPose::Celebrating);
        drop(focus);

        match outcome.ui_effect {
            Some(StudyUiEffect::StepCommitted { snapshot }) => {
                assert!(snapshot.is_final);
                assert_eq!(snapshot.next_suggestions.len(), 2);
            }
            other => panic!("expected StepCommitted effect, got {other:?}"),
        }

        // Same model turn repeating commit_step (same or different summary)
        // must be a no-op: no second Step, no second UI effect, focus intact.
        let duplicate = engine
            .execute_one(
                "tc-final-duplicate",
                "commit_step",
                r#"{"summary":"重复提交不得追加","bubble":"重复讲稿不得覆盖原讲稿。","isFinal":false}"#,
                &ctx,
            )
            .await;
        assert!(!duplicate.is_error);
        assert!(duplicate.concludes_turn);
        assert!(duplicate.ui_effect.is_none());
        assert!(duplicate.content.contains("重复提交已拦截"));
        assert_eq!(ctx.document.read().await.steps.len(), 1);
        assert_eq!(ctx.document.read().await.steps[0].summary, "一节收束总结");
        let focus_after_duplicate = ctx.current_focus.read().await;
        assert_eq!(focus_after_duplicate.pose, CompanionPose::Celebrating);
        assert!(focus_after_duplicate
            .bubble
            .as_deref()
            .is_some_and(|bubble| bubble.contains("本节核心公式")));
        drop(focus_after_duplicate);

        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn commit_step_requires_tool_authoritative_narration_bubble() {
        let tmp = std::env::temp_dir().join(format!("jj_tool_narration_{}", uuid::Uuid::new_v4()));
        let ctx = test_ctx(&tmp, false);
        let engine = ToolEngine::default();

        // No stage_point_and_say / commit_step.bubble => guardrail refuses to freeze the step.
        let blocked = engine
            .execute_one(
                "tc-narr-1",
                "commit_step",
                r#"{"summary":"二阶行列式怎么来的"}"#,
                &ctx,
            )
            .await;
        assert!(!blocked.is_error);
        assert!(blocked.ui_effect.is_none());
        assert!(blocked.content.contains("讲解气泡护栏"), "unexpected: {}", blocked.content);
        assert!(ctx.document.read().await.steps.is_empty());

        // Process narration / lead-ins are rejected at the tool boundary.
        for bad in [
            "短句",
            "我先查看你这份资料中第1章的内容，并确认当前笔记本的学习进度。我已读完目录与正文结构。",
            "我已读完资料，下面开始讲解二阶行列式。",
            "已调用 stage_point_and_say 更新了角色焦点。",
        ] {
            let rejected = engine
                .execute_one(
                    "tc-narr-bad",
                    "stage_point_and_say",
                    &serde_json::json!({"pose": "explaining", "bubble": bad}).to_string(),
                    &ctx,
                )
                .await;
            assert!(rejected.is_error, "should reject bubble: {bad}");
            assert!(ctx.current_focus.read().await.bubble.is_none());
        }

        let lesson = "我们看二阶行列式：它来自消元法。把第一个方程乘以 $a_{22}$、第二个乘以 $a_{12}$ 后相减，$x_2$ 被消去，剩下的系数组合正好给出解的分子，这就是主对角线乘积减副对角线乘积的来历。";
        let said = engine
            .execute_one(
                "tc-narr-2",
                "stage_point_and_say",
                &serde_json::json!({
                    "pose": "explaining",
                    "targetCardId": "card-1",
                    "bubble": lesson
                })
                .to_string(),
                &ctx,
            )
            .await;
        assert!(!said.is_error, "unexpected: {}", said.content);
        assert_eq!(ctx.current_focus.read().await.bubble.as_deref(), Some(lesson));
        let lesson_second = "再看第二个对象：沿第二列读取纵坐标，把上方的值记作 b、下方的值记作 d。拖动这两个滑动条时，列向量会从原来的方向偏移，平行四边形的底和高也随之改变；面积的有向倍率来自这两个分量的配合，并不是单个数字能决定的。";
        let said_second = engine
            .execute_one(
                "tc-narr-2b",
                "stage_point_and_say",
                &serde_json::json!({
                    "pose": "explaining",
                    "targetCardId": "card-2",
                    "bubble": lesson_second
                })
                .to_string(),
                &ctx,
            )
            .await;
        assert!(!said_second.is_error, "unexpected: {}", said_second.content);
        {
            let focus = ctx.current_focus.read().await;
            assert_eq!(focus.narration_beats.len(), 2);
            assert_eq!(focus.narration_beats[0].target_card_id.as_deref(), Some("card-1"));
            assert_eq!(focus.narration_beats[0].bubble, lesson);
            assert_eq!(focus.narration_beats[1].target_card_id.as_deref(), Some("card-2"));
            assert_eq!(focus.narration_beats[1].bubble, lesson_second);
        }

        let committed = engine
            .execute_one(
                "tc-narr-3",
                "commit_step",
                r#"{"summary":"二阶行列式怎么来的"}"#,
                &ctx,
            )
            .await;
        assert!(!committed.is_error, "unexpected: {}", committed.content);
        assert!(committed.concludes_turn);
        let doc = ctx.document.read().await;
        assert_eq!(doc.steps.len(), 1);
        assert_eq!(doc.steps[0].focus.bubble.as_deref(), Some(lesson_second));
        let beats = &doc.steps[0].focus.narration_beats;
        assert_eq!(beats.len(), 2);
        assert_eq!(beats[0].target_card_id.as_deref(), Some("card-1"));
        assert_eq!(beats[0].bubble, lesson);
        assert_eq!(beats[1].target_card_id.as_deref(), Some("card-2"));
        assert_eq!(beats[1].bubble, lesson_second);
        drop(doc);
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn notebook_update_overview_populates_hub_topics_and_lessons() {
        let tmp = std::env::temp_dir().join(format!("jj_overview_test_{}", uuid::Uuid::new_v4()));
        let vault = VaultStore::new(tmp.clone()).unwrap();
        let doc = vault.create_notebook("全新测试笔记本").unwrap();
        assert!(doc.topics.is_empty());
        assert!(doc.focus_lessons.is_empty());

        let ctx = StudyToolContext {
            document: Arc::new(RwLock::new(doc)),
            skills: Arc::new(RwLock::new(SkillRegistry::new(
                None,
                vec![],
                Some(vault.bundled_skills_dir()),
            ))),
            current_focus: Arc::new(RwLock::new(FocusState {
                tts_bubble: None,
                tts_bubble_signature: None,
                narration_beats: Vec::new(),
                target_card_id: None,
                pose: CompanionPose::Idle,
                bubble: None,
                highlighted_edge_id: None,
                handover: false,
            })),
            auth: Arc::new(CredentialManager::new(tmp.clone())),
            http: reqwest::Client::new(),
            workspace_root: tmp.clone(),
            approval_gate: Arc::new(ApprovalGate::new(tmp.join("audit.jsonl"))),
            approval_tx: None,
            ask_user_gate: Arc::new(AskUserGate::new()),
            ask_user_tx: None,
            llm: None,
            active_provider: "deepseek-official".into(),
            active_model: "deepseek-flash".into(),
            web_search_provider: "auto".into(),
            swarm_tx: None,
            cards_inserted_this_step: Arc::new(AtomicUsize::new(0)),
            nodes_inserted_this_step: Arc::new(AtomicUsize::new(0)),
            step_commits_this_turn: Arc::new(AtomicUsize::new(0)),
            new_mindmap_node_this_step: Arc::new(std::sync::Mutex::new(None)),
            new_canvas_cards_this_step: Arc::new(std::sync::Mutex::new(Vec::new())),
            prefetch: false,
            origin_is_branch: false,
            is_teaching_branch: false,
            teaching_branches_this_turn: Arc::new(AtomicUsize::new(0)),
        };

        let engine = ToolEngine::default();
        let out = engine
            .execute_one(
                "tc-ov",
                "notebook_update_overview",
                r#"{"topics":[{"title":"极限与连续","total":4,"status":"not-started"}],"focusLessons":[{"category":"基础","title":"ε-δ 语言直觉","prompt":"带我理解极限的 ε-δ 定义"}]}"#,
                &ctx,
            )
            .await;

        assert!(!out.is_error);
        let d = ctx.document.read().await;
        assert_eq!(d.topics.len(), 1);
        assert_eq!(d.topics[0].title, "极限与连续");
        assert_eq!(d.focus_lessons.len(), 1);
        assert_eq!(d.focus_lessons[0].title, "ε-δ 语言直觉");
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn slide_create_deck_preserves_exact_coordinates_without_auto_layout() {
        let tmp = std::env::temp_dir().join(format!("jj_slide_test_{}", uuid::Uuid::new_v4()));
        let vault = VaultStore::new(tmp.clone()).unwrap();
        let doc = vault.create_notebook("感知机课件").unwrap();
        let ctx = StudyToolContext {
            document: Arc::new(RwLock::new(doc)),
            skills: Arc::new(RwLock::new(SkillRegistry::new(
                None,
                vec![],
                Some(vault.bundled_skills_dir()),
            ))),
            current_focus: Arc::new(RwLock::new(FocusState {
                tts_bubble: None,
                tts_bubble_signature: None,
                narration_beats: Vec::new(),
                target_card_id: None,
                pose: CompanionPose::Idle,
                bubble: None,
                highlighted_edge_id: None,
                handover: false,
            })),
            auth: Arc::new(CredentialManager::new(tmp.clone())),
            http: reqwest::Client::new(),
            workspace_root: tmp.clone(),
            approval_gate: Arc::new(ApprovalGate::new(tmp.join("audit.jsonl"))),
            approval_tx: None,
            ask_user_gate: Arc::new(AskUserGate::new()),
            ask_user_tx: None,
            llm: None,
            active_provider: "deepseek-official".into(),
            active_model: "deepseek-flash".into(),
            web_search_provider: "auto".into(),
            swarm_tx: None,
            cards_inserted_this_step: Arc::new(AtomicUsize::new(0)),
            nodes_inserted_this_step: Arc::new(AtomicUsize::new(0)),
            step_commits_this_turn: Arc::new(AtomicUsize::new(0)),
            new_mindmap_node_this_step: Arc::new(std::sync::Mutex::new(None)),
            new_canvas_cards_this_step: Arc::new(std::sync::Mutex::new(Vec::new())),
            prefetch: false,
            origin_is_branch: false,
            is_teaching_branch: false,
            teaching_branches_this_turn: Arc::new(AtomicUsize::new(0)),
        };

        let engine = ToolEngine::default();
        let out = engine
            .execute_one(
                "deck-1",
                "slide_create_deck",
                r##"{
                    "title": "感知机与神经网络入门",
                    "frames": [
                        {
                            "id": "frame-1",
                            "title": "单层感知机",
                            "notes": "单层感知机：先复习线性分类器，再引入权重与偏置的几何意义。",
                            "blocks": [
                                {"id": "f1-title", "kind": "text", "x": 72, "y": 48, "width": 1776, "height": 110, "markdown": "# 单层感知机"},
                                {"id": "f1-def", "kind": "text", "x": 72, "y": 200, "width": 860, "height": 740, "markdown": "$$z = w^T x + b$$"},
                                {"id": "f1-geo", "kind": "callout", "x": 980, "y": 200, "width": 868, "height": 740, "title": "几何视角", "body": "超平面一刀切", "tone": "cobalt"}
                            ]
                        },
                        {
                            "id": "frame-2",
                            "title": "XOR 线性不可分",
                            "blocks": [
                                {"id": "f2-tbl", "kind": "table", "x": 120, "y": 180, "width": 1680, "height": 520, "headers": ["x1","x2","XOR"], "rows": [["0","0","0"],["0","1","1"]]}
                            ]
                        }
                    ]
                }"##,
                &ctx,
            )
            .await;

        assert!(!out.is_error);
        let d = ctx.document.read().await;
        assert_eq!(d.slide_deck.title, "感知机与神经网络入门");
        assert_eq!(d.slide_deck.frames.len(), 2);
        let f1 = &d.slide_deck.frames[0];
        assert_eq!(
            f1.notes.as_deref(),
            Some("单层感知机：先复习线性分类器，再引入权重与偏置的几何意义。")
        );
        assert_eq!(f1.blocks.len(), 3);
        // Strictly preserve AI's exact coordinates (no auto-layout mutation)
        assert_eq!(f1.blocks[1].x, 72.0);
        assert_eq!(f1.blocks[1].y, 200.0);
        assert_eq!(f1.blocks[2].x, 980.0);
        assert_eq!(f1.blocks[2].width, 868.0);
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn slide_set_frame_notes_updates_notes_bumps_revision_and_reports_missing_pages() {
        let tmp = std::env::temp_dir().join(format!("jj_slide_notes_{}", uuid::Uuid::new_v4()));
        let ctx = test_ctx(&tmp, false);
        let engine = ToolEngine::default();

        let created = engine
            .execute_one_allowed(
                "notes-deck",
                "slide_create_deck",
                r##"{
                    "title": "两页讲稿测试",
                    "frames": [
                        {"id":"n-frame-1","title":"第一页","blocks":[{"id":"nf-1","kind":"text","x":72,"y":100,"width":1200,"height":500,"markdown":"# 第一页"}]},
                        {"id":"n-frame-2","title":"第二页","blocks":[{"id":"nf-2","kind":"text","x":72,"y":100,"width":1200,"height":500,"markdown":"# 第二页"}]}
                    ]
                }"##,
                &ctx,
                TeachingMode::SlideStep,
            )
            .await;
        assert!(!created.is_error, "{}", created.content);
        assert!(created.content.contains("slide_set_frame_notes"));
        assert!(created.content.contains("第 1、2 页"));
        assert!(!created.content.contains("若版式无重叠"));
        let rev0 = ctx.document.read().await.revision;

        // Only SlideStep exposes this tool; other modes are rejected before dispatch.
        assert!(!TeachingMode::CanvasStep
            .allowed_tools()
            .contains(&"slide_set_frame_notes"));
        let denied = engine
            .execute_one_allowed(
                "notes-denied",
                "slide_set_frame_notes",
                r#"{"frameIndex":0,"notes":"越权写入讲稿"}"#,
                &ctx,
                TeachingMode::CanvasStep,
            )
            .await;
        assert!(denied.is_error);
        assert!(denied.content.contains("TOOL_NOT_ALLOWED"));
        assert_eq!(ctx.document.read().await.revision, rev0);

        let long_notes = "这一页先把感知机的输入、权重与偏置串起来：每个特征先乘上对应权重，再求和并加上偏置，得到线性打分；当打分大于阈值时输出正类，否则输出负类。请大家注意，权重不是重要性标签，而是决定超平面倾斜方向的参数，偏置则负责平移决策边界。把这两者分开理解，后面推导学习规则时就不会把更新方向与阈值混在一起。";
        let first = engine
            .execute_one_allowed(
                "notes-1",
                "slide_set_frame_notes",
                &serde_json::json!({"frameIndex": 0, "notes": long_notes}).to_string(),
                &ctx,
                TeachingMode::SlideStep,
            )
            .await;
        assert!(!first.is_error, "{}", first.content);
        assert!(first.content.contains("第 1 页"));
        assert!(first.content.contains("仍有 1 页缺少讲稿"));
        assert!(matches!(
            first.ui_effect,
            Some(StudyUiEffect::CanvasMutated { .. })
        ));
        {
            let doc = ctx.document.read().await;
            assert_eq!(doc.revision, rev0 + 1);
            assert_eq!(doc.slide_deck.frames[0].notes.as_deref(), Some(long_notes));
            assert_eq!(doc.slide_deck.frames[1].notes, None);
        }
        let rev1 = ctx.document.read().await.revision;

        // Placeholder notes are rejected and must not bump the revision.
        let placeholder = engine
            .execute_one_allowed(
                "notes-placeholder",
                "slide_set_frame_notes",
                r#"{"frameIndex":1,"notes":"待补充"}"#,
                &ctx,
                TeachingMode::SlideStep,
            )
            .await;
        assert!(placeholder.is_error);
        assert!(placeholder.content.contains("占位"));
        assert_eq!(ctx.document.read().await.revision, rev1);

        // Out-of-range frameIndex fails with a helpful error instead of a silent no-op.
        let oob = engine
            .execute_one_allowed(
                "notes-oob",
                "slide_set_frame_notes",
                &serde_json::json!({"frameIndex": 9, "notes": long_notes}).to_string(),
                &ctx,
                TeachingMode::SlideStep,
            )
            .await;
        assert!(oob.is_error);
        assert!(oob.content.contains("越界"));

        let second = engine
            .execute_one_allowed(
                "notes-2",
                "slide_set_frame_notes",
                &serde_json::json!({"frameIndex": 1, "notes": long_notes}).to_string(),
                &ctx,
                TeachingMode::SlideStep,
            )
            .await;
        assert!(!second.is_error, "{}", second.content);
        assert!(second.content.contains("全部补齐"));
        let doc = ctx.document.read().await;
        assert_eq!(doc.revision, rev1 + 1);
        assert_eq!(doc.slide_deck.frames[1].notes.as_deref(), Some(long_notes));
        assert!(doc.slide_deck.frames.iter().all(|f| f.notes.is_some()));
        let _ = std::fs::remove_dir_all(tmp);
    }

    fn lightweight_session(id: &str) -> StudySession {
        StudySession {
            id: id.into(),
            title: format!("会话 {id}"),
            teaching_mode: TeachingMode::GeneralChat,
            active_stage: StageKind::None,
            messages: vec![],
            stage_data: None,
            view_state: None,
            updated_at: chrono::Utc::now(),
        }
    }

    #[tokio::test]
    async fn exam_papers_go_to_notebook_collection_and_grade_by_paper_id() {
        let tmp = std::env::temp_dir().join(format!("jj_exam_bank_{}", uuid::Uuid::new_v4()));
        let ctx = test_ctx(&tmp, false);
        {
            let mut doc = ctx.document.write().await;
            doc.sessions = vec![lightweight_session("sess-a"), lightweight_session("sess-b")];
            doc.active_session_id = Some("sess-a".into());
        }
        let engine = ToolEngine::default();
        let rev0 = ctx.document.read().await.revision;

        let create_args = serde_json::json!({
            "title": "线性代数小测",
            "durationMinutes": 20,
            "sourceSessionId": " sess-b ",
            "questions": [
                {
                    "kind": "single-choice",
                    "stem": "1 + 1 = ?",
                    "options": ["A. 2", "B. 3"],
                    "correctAnswers": ["A"],
                    "points": 5,
                    "explanation": "2"
                },
                {
                    "kind": "short-answer",
                    "stem": "简述特征值的定义",
                    "correctAnswers": ["存在非零向量 v 使得 Av = λv"],
                    "points": 15,
                    "explanation": "按定义作答"
                }
            ]
        });
        let created = engine
            .execute_one(
                "tc-exam-1",
                "exam_create_paper",
                &create_args.to_string(),
                &ctx,
            )
            .await;
        assert!(!created.is_error, "{}", created.content);
        assert!(created.content.contains("试题集"));
        assert!(created.content.contains("线性代数小测"));
        assert!(!created.content.contains("互动试卷舞台"));
        assert!(matches!(
            created.ui_effect,
            Some(StudyUiEffect::CanvasMutated { .. })
        ));
        {
            let doc = ctx.document.read().await;
            assert!(doc.exam_paper.is_none());
            assert_eq!(doc.exam_papers.len(), 1);
            let paper = &doc.exam_papers[0];
            assert_eq!(paper.title, "线性代数小测");
            assert_eq!(paper.source_session_id.as_deref(), Some("sess-b"));
            assert!(paper.created_at.is_some());
            assert_eq!(paper.questions.len(), 2);
            assert_eq!(paper.max_score, 20);
            assert_eq!(doc.revision, rev0 + 1);
            assert!(doc.sessions.iter().all(|s| s.stage_data.is_none()));
        }

        // Invalid sourceSessionId is ignored → fall back to the active session.
        let create_args2 = serde_json::json!({
            "title": "概率论小测",
            "sourceSessionId": "sess-missing",
            "questions": [{
                "kind": "true-false",
                "stem": "概率不超过 1",
                "correctAnswers": ["正确"],
                "points": 10,
                "explanation": "由公理可得"
            }]
        });
        let created2 = engine
            .execute_one(
                "tc-exam-2",
                "exam_create_paper",
                &create_args2.to_string(),
                &ctx,
            )
            .await;
        assert!(!created2.is_error, "{}", created2.content);
        let picked_id;
        {
            let doc = ctx.document.read().await;
            assert_eq!(doc.exam_papers.len(), 2);
            assert_eq!(doc.exam_papers[0].title, "概率论小测");
            assert_eq!(doc.exam_papers[0].source_session_id.as_deref(), Some("sess-a"));
            assert!(doc.exam_papers[0].created_at.is_some());

            // stage_read_exam without paperId → newest paper from the active session.
            let read: serde_json::Value = serde_json::from_str(&read_tools::execute_stage_read_exam(
                &doc,
                &serde_json::json!({}),
            ))
            .unwrap();
            assert_eq!(read["hasExam"], true);
            assert_eq!(read["title"], "概率论小测");
            assert_eq!(read["sourceSessionId"], "sess-a");
            assert!(read.get("createdAt").is_some());
            assert_eq!(read["questions"].as_array().unwrap().len(), 1);

            // An explicit paperId selects that paper, even from another session.
            picked_id = doc.exam_papers[1].id.clone();
            let read2: serde_json::Value =
                serde_json::from_str(&read_tools::execute_stage_read_exam(
                    &doc,
                    &serde_json::json!({"paperId": picked_id}),
                ))
                .unwrap();
            assert_eq!(read2["hasExam"], true);
            assert_eq!(read2["id"], picked_id);
            assert_eq!(read2["title"], "线性代数小测");
            assert_eq!(read2["maxScore"], 20);

            // notebook_read_state exposes compact exam/schedule summaries.
            let state: serde_json::Value = serde_json::from_str(
                &read_tools::execute_notebook_read_state(&doc, &tmp, &serde_json::json!({})),
            )
            .unwrap();
            assert_eq!(state["currentStageCounts"]["hasExam"], true);
            assert_eq!(state["examPapers"].as_array().unwrap().len(), 2);
            assert_eq!(state["examPapers"][0]["questionCount"], 1);
            assert_eq!(state["examPapers"][0]["sourceSessionId"], "sess-a");
            assert!(state.get("schedules").is_some());
        }

        // Submitted + ungraded paper is preferred when paperId is omitted.
        {
            let mut doc = ctx.document.write().await;
            doc.exam_papers[1].submitted = true;
            doc.exam_papers[1].questions[1].user_answer = Some("Av = λv".into());
        }
        let grade_args = serde_json::json!({
            "overallFeedback": "基础不错，注意定义中的非零向量",
            "grades": [{"questionId": "q-2", "earnedPoints": 12, "feedback": "推理清晰"}]
        });
        let graded = engine
            .execute_one(
                "tc-grade-1",
                "exam_grade_submission",
                &grade_args.to_string(),
                &ctx,
            )
            .await;
        assert!(!graded.is_error, "{}", graded.content);
        assert!(graded.content.contains("线性代数小测"));
        assert!(graded.content.contains("12.0 / 20"));
        assert!(matches!(
            graded.ui_effect,
            Some(StudyUiEffect::CanvasMutated { .. })
        ));
        {
            let doc = ctx.document.read().await;
            assert!(doc.exam_paper.is_none());
            assert_eq!(doc.exam_papers[1].total_score, Some(12.0));
            assert_eq!(
                doc.exam_papers[1].overall_feedback.as_deref(),
                Some("基础不错，注意定义中的非零向量")
            );
            assert!(doc.exam_papers[1].submitted);
            assert_eq!(doc.exam_papers[0].total_score, None);
        }

        // Explicit paperId grades exactly that paper and reports its title.
        let first_id = ctx.document.read().await.exam_papers[0].id.clone();
        let grade_args2 = serde_json::json!({
            "paperId": first_id,
            "overallFeedback": "概率公理掌握尚可",
            "grades": [{"questionId": "q-1", "earnedPoints": 8, "feedback": "基本正确"}]
        });
        let graded2 = engine
            .execute_one(
                "tc-grade-2",
                "exam_grade_submission",
                &grade_args2.to_string(),
                &ctx,
            )
            .await;
        assert!(!graded2.is_error, "{}", graded2.content);
        assert!(graded2.content.contains("概率论小测"));
        {
            let doc = ctx.document.read().await;
            assert_eq!(doc.exam_papers[0].total_score, Some(8.0));
            assert_eq!(
                doc.exam_papers[0].overall_feedback.as_deref(),
                Some("概率公理掌握尚可")
            );
            assert!(doc.exam_papers[0].submitted);
        }

        // An empty exam bank yields the clear error message.
        let empty_tmp = tmp.join("empty");
        let empty_ctx = test_ctx(&empty_tmp, false);
        let none = engine
            .execute_one(
                "tc-grade-empty",
                "exam_grade_submission",
                &serde_json::json!({"overallFeedback": "x", "grades": []}).to_string(),
                &empty_ctx,
            )
            .await;
        assert!(none.is_error);
        assert!(none
            .content
            .contains("当前笔记本的试题集中没有可批改的试卷"));

        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn schedule_study_task_updates_existing_and_throttles_auto_additions() {
        let tmp = std::env::temp_dir().join(format!("jj_sched_test_{}", uuid::Uuid::new_v4()));
        let ctx = test_ctx(&tmp, false);
        {
            let mut doc = ctx.document.write().await;
            doc.sessions = vec![lightweight_session("sess-a"), lightweight_session("sess-b")];
            doc.active_session_id = Some("sess-a".into());
        }
        let engine = ToolEngine::default();
        let call = |title: &str,
                    topic: &str,
                    prompt: &str,
                    user_requested: bool,
                    source: Option<&str>,
                    delay: i64| {
            serde_json::json!({
                "title": title,
                "topic": topic,
                "prompt": prompt,
                "kind": "quiz",
                "scheduleLabel": "每天 20:30",
                "delayMinutes": delay,
                "intervalMinutes": 1440,
                "userRequested": user_requested,
                "sourceSessionId": source
            })
            .to_string()
        };

        let rev0 = ctx.document.read().await.revision;
        let first = engine
            .execute_one(
                "tc-sched-1",
                "schedule_study_task",
                &call(
                    "Linear Algebra Quiz",
                    "Eigenvalues",
                    "v1",
                    true,
                    Some(" sess-b "),
                    60,
                ),
                &ctx,
            )
            .await;
        assert!(!first.is_error, "{}", first.content);
        assert!(first.content.contains("已安排定时抽查任务"));
        assert!(matches!(
            first.ui_effect,
            Some(StudyUiEffect::CanvasMutated { .. })
        ));
        let (first_id, first_created_at, first_last_run) = {
            let mut doc = ctx.document.write().await;
            assert_eq!(doc.schedules.len(), 1);
            assert_eq!(doc.revision, rev0 + 1);
            let s = &mut doc.schedules[0];
            assert_eq!(s.source_session_id.as_deref(), Some("sess-b"));
            assert_eq!(s.interval_minutes, Some(1440));
            assert!(s.last_run_at.is_none());
            s.last_run_at = Some(chrono::Utc::now() - chrono::Duration::hours(2));
            (s.id.clone(), s.created_at, s.last_run_at)
        };

        // Same title (case-insensitive, trimmed) updates the existing enabled task in place.
        let updated = engine
            .execute_one(
                "tc-sched-2",
                "schedule_study_task",
                &call(
                    " linear algebra quiz ",
                    "Linear Operators",
                    "v2",
                    false,
                    Some("sess-missing"),
                    120,
                ),
                &ctx,
            )
            .await;
        assert!(!updated.is_error, "{}", updated.content);
        assert!(updated.content.contains("已更新现有学习任务"));
        assert!(updated.content.contains("未重复新增"));
        assert!(!updated.content.contains("未新增学习任务"));
        assert!(matches!(
            updated.ui_effect,
            Some(StudyUiEffect::CanvasMutated { .. })
        ));
        {
            let doc = ctx.document.read().await;
            assert_eq!(doc.schedules.len(), 1);
            let s = &doc.schedules[0];
            assert_eq!(s.id, first_id);
            assert_eq!(s.title, " linear algebra quiz ");
            assert_eq!(s.topic, "Linear Operators");
            assert_eq!(s.prompt, "v2");
            assert_eq!(s.schedule_label, "每天 20:30");
            assert_eq!(s.interval_minutes, Some(1440));
            assert_eq!(s.created_at, first_created_at);
            assert_eq!(s.last_run_at, first_last_run);
            assert!(s.enabled);
            // Invalid explicit source → fallback to the active session replaces the source.
            assert_eq!(s.source_session_id.as_deref(), Some("sess-a"));
            assert_eq!(doc.revision, rev0 + 2);
        }

        // Automatic (userRequested=false) add is throttled while a recent enabled task exists.
        let before_throttle = ctx.document.read().await.revision;
        let throttled = engine
            .execute_one(
                "tc-sched-3",
                "schedule_study_task",
                &call("Another Task", "Limits", "v3", false, None, 30),
                &ctx,
            )
            .await;
        assert!(!throttled.is_error, "{}", throttled.content);
        assert!(throttled
            .content
            .contains("未新增学习任务：本笔记本已有进行中的学习任务"));
        assert!(throttled.content.contains("避免高频重复安排"));
        assert!(throttled.content.contains("只有用户明确要求时才新增"));
        assert!(throttled.ui_effect.is_none());
        {
            let doc = ctx.document.read().await;
            assert_eq!(doc.schedules.len(), 1);
            assert_eq!(doc.revision, before_throttle);
        }

        // Explicit user request bypasses the throttle and adds a new task.
        let second = engine
            .execute_one(
                "tc-sched-4",
                "schedule_study_task",
                &call("Another Task", "Limits", "v4", true, None, 30),
                &ctx,
            )
            .await;
        assert!(!second.is_error, "{}", second.content);
        assert!(second.content.contains("已安排定时抽查任务"));
        let second_id = {
            let doc = ctx.document.read().await;
            assert_eq!(doc.schedules.len(), 2);
            assert_eq!(doc.schedules[0].title, "Another Task");
            assert_eq!(doc.schedules[0].source_session_id.as_deref(), Some("sess-a"));
            doc.schedules[0].id.clone()
        };

        // Age both tasks past 24h so only the ">= 2 enabled tasks" rule can throttle.
        {
            let mut doc = ctx.document.write().await;
            let old = chrono::Utc::now() - chrono::Duration::days(3);
            for s in &mut doc.schedules {
                s.created_at = old;
            }
        }
        let rev_before_second_throttle = ctx.document.read().await.revision;
        let throttled2 = engine
            .execute_one(
                "tc-sched-5",
                "schedule_study_task",
                &call("Third Task", "Derivatives", "v5", false, None, 30),
                &ctx,
            )
            .await;
        assert!(!throttled2.is_error, "{}", throttled2.content);
        assert!(throttled2
            .content
            .contains("未新增学习任务：本笔记本已有进行中的学习任务"));
        assert!(throttled2.ui_effect.is_none());
        {
            let doc = ctx.document.read().await;
            assert_eq!(doc.schedules.len(), 2);
            assert_eq!(doc.revision, rev_before_second_throttle);
        }

        // Same topic + kind updates the matching enabled task even with a different title.
        let renamed = engine
            .execute_one(
                "tc-sched-6",
                "schedule_study_task",
                &call("Renamed Limits Check", "Limits", "v6", false, None, 45),
                &ctx,
            )
            .await;
        assert!(!renamed.is_error, "{}", renamed.content);
        assert!(renamed.content.contains("已更新现有学习任务"));
        {
            let doc = ctx.document.read().await;
            assert_eq!(doc.schedules.len(), 2);
            let s = doc
                .schedules
                .iter()
                .find(|s| s.id == second_id)
                .unwrap();
            assert_eq!(s.title, "Renamed Limits Check");
            assert_eq!(s.prompt, "v6");
            assert_eq!(s.topic, "Limits");
            assert_eq!(s.kind, "quiz");
        }

        // userRequested=true bypasses the throttle even with >= 2 enabled tasks.
        let third = engine
            .execute_one(
                "tc-sched-7",
                "schedule_study_task",
                &call("Fourth Task", "Series", "v7", true, None, 30),
                &ctx,
            )
            .await;
        assert!(!third.is_error, "{}", third.content);
        assert!(third.content.contains("已安排定时抽查任务"));
        assert_eq!(ctx.document.read().await.schedules.len(), 3);

        let _ = std::fs::remove_dir_all(tmp);
    }

    fn note_stage_from_doc(doc: &CanvasDocument) -> SessionStageData {
        SessionStageData {
            cards: doc.cards.clone(),
            edges: doc.edges.clone(),
            mindmap: doc.mindmap.clone(),
            slide_deck: doc.slide_deck.clone(),
            exam_paper: None,
            flashcard_deck: None,
            notes: doc.notes.clone(),
            active_note_id: doc.active_note_id.clone(),
            steps: vec![],
            step_histories: Some(Default::default()),
            stage_files: None,
            stage_file_active_ids: None,
            stage_file_active_names: None,
            branches: vec![],
            pin_tags: vec![],
            ink_strokes: vec![],
            math_board: doc.math_board.clone(),
        }
    }

    #[tokio::test]
    async fn markdown_note_upsert_creates_appends_replaces_and_syncs_stage() {
        let tmp = std::env::temp_dir().join(format!("jj_note_tool_{}", uuid::Uuid::new_v4()));
        let ctx = test_ctx(&tmp, false);
        {
            let mut doc = ctx.document.write().await;
            let stage = note_stage_from_doc(&doc);
            let mut sess = lightweight_session("sess-note");
            sess.active_stage = StageKind::Note;
            sess.stage_data = Some(stage);
            doc.sessions = vec![sess];
            doc.active_session_id = Some("sess-note".into());
        }
        let engine = ToolEngine::default();

        // `markdown_note_upsert` belongs only to GeneralChat (the note stage's mode).
        assert!(TeachingMode::GeneralChat
            .allowed_tools()
            .contains(&"markdown_note_upsert"));
        for mode in [
            TeachingMode::CanvasStep,
            TeachingMode::MindmapStep,
            TeachingMode::SlideStep,
            TeachingMode::MathStep,
            TeachingMode::SocraticDrill,
            TeachingMode::PaperReading,
            TeachingMode::ExamMode,
            TeachingMode::FlashcardMode,
            TeachingMode::Concierge,
        ] {
            assert!(!mode.allowed_tools().contains(&"markdown_note_upsert"));
            assert!(engine
                .schemas_for_mode(mode)
                .iter()
                .all(|s| s.name != "markdown_note_upsert"));
        }
        let schema = engine
            .schemas_for_mode(TeachingMode::GeneralChat)
            .into_iter()
            .find(|s| s.name == "markdown_note_upsert")
            .expect("markdown_note_upsert schema");
        let schema_text = schema.parameters.to_string();
        assert!(schema_text.contains("\"required\":[\"markdown\"]"));
        for needle in [
            "noteId",
            "fileName",
            "replace",
            "append",
            "flowchart",
            "chart",
            "A([开始])",
            "C -->|是| B",
        ] {
            assert!(schema_text.contains(needle), "schema missing {needle}");
        }

        // A mode that does not expose the tool is rejected before dispatch.
        let denied = engine
            .execute_one_allowed(
                "tc-note-denied",
                "markdown_note_upsert",
                r##"{"fileName":"越权.md","markdown":"x"}"##,
                &ctx,
                TeachingMode::CanvasStep,
            )
            .await;
        assert!(denied.is_error);
        assert!(denied.content.contains("TOOL_NOT_ALLOWED"));
        assert!(ctx.document.read().await.notes.is_empty());

        // No note and no fileName: helpful hint, no mutation and no error.
        let rev0 = ctx.document.read().await.revision;
        let empty = engine
            .execute_one_allowed(
                "tc-note-empty",
                "markdown_note_upsert",
                r##"{"markdown":"# 标题"}"##,
                &ctx,
                TeachingMode::GeneralChat,
            )
            .await;
        assert!(!empty.is_error, "{}", empty.content);
        assert!(empty.content.contains("笔记舞台"));
        assert!(empty.content.contains("fileName"));
        assert!(empty.ui_effect.is_none());
        assert_eq!(ctx.document.read().await.revision, rev0);

        // Create a new note with `.md` suffix and sync the active session snapshot.
        let flow = "```flowchart\nflowchart TD\n  A([开始]) --> B[处理]\n  B --> C{判断?}\n  C -->|是| D[[子流程]]\n  C -->|否| E[/输入输出/]\n  D --> F((连接点))\n```\n\n```chart\n{\"type\":\"bar\",\"title\":\"成绩\",\"labels\":[\"一\",\"二\"],\"series\":[{\"name\":\"分数\",\"data\":[80,92]}]}\n```";
        let created = engine
            .execute_one_allowed(
                "tc-note-create",
                "markdown_note_upsert",
                &serde_json::json!({"fileName": " 学习笔记 ", "markdown": flow}).to_string(),
                &ctx,
                TeachingMode::GeneralChat,
            )
            .await;
        assert!(!created.is_error, "{}", created.content);
        let (note_id, created_rev, created_effect) = {
            let doc = ctx.document.read().await;
            assert_eq!(doc.notes.len(), 1);
            let note = &doc.notes[0];
            assert!(note.id.starts_with("note-"));
            assert_eq!(note.file_name, "学习笔记.md");
            assert_eq!(note.markdown, flow);
            assert_eq!(doc.active_note_id.as_deref(), Some(note.id.as_str()));
            let stage = doc.sessions[0].stage_data.as_ref().unwrap();
            assert_eq!(stage.notes.len(), 1);
            assert_eq!(stage.notes[0].id, note.id);
            assert_eq!(stage.active_note_id.as_deref(), Some(note.id.as_str()));
            assert_eq!(doc.revision, rev0 + 1);
            (note.id.clone(), doc.revision, created.ui_effect.clone())
        };
        match created_effect {
            Some(StudyUiEffect::CanvasMutated {
                document,
                focus_target_id,
            }) => {
                assert_eq!(document.revision, created_rev);
                assert_eq!(document.notes[0].id, note_id);
                assert!(focus_target_id.is_none());
            }
            other => panic!("expected CanvasMutated, got {other:?}"),
        }

        // Append to the chosen note with a blank line, rename it, and bump updated_at.
        let old_updated = {
            let mut doc = ctx.document.write().await;
            let past = chrono::Utc::now() - chrono::Duration::hours(1);
            doc.notes[0].updated_at = past;
            doc.sessions[0]
                .stage_data
                .as_mut()
                .unwrap()
                .notes[0]
                .updated_at = past;
            past
        };
        let appended = engine
            .execute_one_allowed(
                "tc-note-append",
                "markdown_note_upsert",
                &serde_json::json!({
                    "noteId": format!("  {note_id}  "),
                    "fileName": "改名后",
                    "markdown": "## 追加\n\n$$a^2+b^2=c^2$$",
                    "mode": "append",
                })
                .to_string(),
                &ctx,
                TeachingMode::GeneralChat,
            )
            .await;
        assert!(!appended.is_error, "{}", appended.content);
        {
            let doc = ctx.document.read().await;
            let note = &doc.notes[0];
            assert_eq!(note.markdown, format!("{flow}\n\n## 追加\n\n$$a^2+b^2=c^2$$"));
            assert_eq!(note.file_name, "改名后.md");
            assert!(note.updated_at > old_updated);
            assert_eq!(doc.revision, created_rev + 1);
            let stage = doc.sessions[0].stage_data.as_ref().unwrap();
            assert_eq!(stage.notes[0].markdown, note.markdown);
            assert_eq!(stage.notes[0].file_name, "改名后.md");
            assert_eq!(stage.active_note_id.as_deref(), Some(note_id.as_str()));
        }

        // Replace with implicit active note; omitted fileName keeps the current name.
        let replaced = engine
            .execute_one_allowed(
                "tc-note-replace",
                "markdown_note_upsert",
                r###"{"markdown":"## 全新正文\n\n$$E=mc^2$$"}"###,
                &ctx,
                TeachingMode::GeneralChat,
            )
            .await;
        assert!(!replaced.is_error, "{}", replaced.content);
        {
            let doc = ctx.document.read().await;
            assert_eq!(doc.notes.len(), 1);
            assert_eq!(doc.notes[0].markdown, "## 全新正文\n\n$$E=mc^2$$");
            assert_eq!(doc.notes[0].file_name, "改名后.md");
            assert_eq!(
                doc.sessions[0].stage_data.as_ref().unwrap().notes[0].markdown,
                "## 全新正文\n\n$$E=mc^2$$"
            );
        }

        // A nonexistent explicit noteId never falls back to overwriting another note.
        let missing = engine
            .execute_one_allowed(
                "tc-note-missing",
                "markdown_note_upsert",
                r##"{"noteId":"note-not-here","markdown":"不应写入"}"##,
                &ctx,
                TeachingMode::GeneralChat,
            )
            .await;
        assert!(!missing.is_error, "{}", missing.content);
        assert!(missing.content.contains("未找到"));
        assert!(missing.content.contains(&note_id));
        assert!(missing.ui_effect.is_none());
        {
            let doc = ctx.document.read().await;
            assert_eq!(doc.notes.len(), 1);
            assert_eq!(doc.notes[0].markdown, "## 全新正文\n\n$$E=mc^2$$");
        }

        // Explicit noteId can target another note and makes it active.
        {
            let mut doc = ctx.document.write().await;
            doc.notes.push(MarkdownNote {
                id: "note-user-created".into(),
                file_name: "用户手记.md".into(),
                markdown: "原有内容".into(),
                updated_at: chrono::Utc::now() - chrono::Duration::hours(2),
            });
        }
        let second = engine
            .execute_one_allowed(
                "tc-note-second",
                "markdown_note_upsert",
                r##"{"noteId":"note-user-created","markdown":"补充内容","mode":"append"}"##,
                &ctx,
                TeachingMode::GeneralChat,
            )
            .await;
        assert!(!second.is_error, "{}", second.content);
        {
            let doc = ctx.document.read().await;
            assert_eq!(doc.notes.len(), 2);
            let target = doc.notes.iter().find(|n| n.id == "note-user-created").unwrap();
            assert_eq!(target.markdown, "原有内容\n\n补充内容");
            assert_eq!(doc.active_note_id.as_deref(), Some("note-user-created"));
            let stage = doc.sessions[0].stage_data.as_ref().unwrap();
            assert_eq!(stage.notes.len(), 2);
            assert_eq!(stage.active_note_id.as_deref(), Some("note-user-created"));
        }

        // Unknown mode is rejected before touching the document.
        let bad_mode = engine
            .execute_one_allowed(
                "tc-note-bad-mode",
                "markdown_note_upsert",
                r##"{"noteId":"note-user-created","markdown":"x","mode":"merge"}"##,
                &ctx,
                TeachingMode::GeneralChat,
            )
            .await;
        assert!(bad_mode.is_error);
        assert!(bad_mode.content.contains("INVALID_ARGS"));
        assert!(bad_mode.content.contains("mode"));
        assert_eq!(
            ctx.document
                .read()
                .await
                .notes
                .iter()
                .find(|n| n.id == "note-user-created")
                .unwrap()
                .markdown,
            "原有内容\n\n补充内容"
        );

        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn mindmap_upsert_rejects_duplicate_ids_and_invalid_parents_without_mutating_tree() {
        let tmp = std::env::temp_dir().join(format!("jj_mm_ids_{}", uuid::Uuid::new_v4()));
        let ctx = test_ctx(&tmp, false);
        let engine = ToolEngine::default();
        let before = ctx.document.read().await.clone();
        let call = |id: &'static str, args: serde_json::Value| {
            let engine = &engine;
            let ctx = &ctx;
            async move {
                engine
                    .execute_one_allowed(
                        id,
                        "mindmap_upsert_node",
                        &args.to_string(),
                        ctx,
                        TeachingMode::MindmapStep,
                    )
                    .await
            }
        };

        // The exact 1.1.2 failure: reusing the root id for a new child must
        // fail loudly and leave both the tree and the rhythm guard untouched.
        let duplicate = call(
            "tc-mm-root-conflict",
            serde_json::json!({
                "parentId": "mm-root",
                "id": "mm-root",
                "text": "第1章 n阶行列式",
                "note": "章节导读"
            }),
        )
        .await;
        assert!(duplicate.is_error);
        assert!(duplicate.content.contains("MINDMAP_ID_CONFLICT"), "{}", duplicate.content);
        assert!(duplicate.content.contains("mm-root"), "{}", duplicate.content);
        {
            let doc = ctx.document.read().await;
            assert_eq!(doc.revision, before.revision);
            assert!(doc.mindmap.root.children.is_empty());
        }
        assert_eq!(
            ctx.nodes_inserted_this_step
                .load(std::sync::atomic::Ordering::SeqCst),
            0
        );

        let created = call(
            "tc-mm-ch1-new",
            serde_json::json!({
                "parentId": "mm-root",
                "id": "mm-ch1",
                "text": "第1章 n阶行列式",
                "note": "原备注"
            }),
        )
        .await;
        assert!(!created.is_error, "{}", created.content);
        let created2 = call(
            "tc-mm-ch2-new",
            serde_json::json!({"parentId": "mm-root", "id": "mm-ch2", "text": "第2章 矩阵"}),
        )
        .await;
        assert!(!created2.is_error);
        assert!(created2.ui_effect.is_none());
        assert!(
            created2.content.contains("单步节奏护栏"),
            "{}",
            created2.content
        );
        assert_eq!(ctx.document.read().await.mindmap.root.children.len(), 1);
        // A new user turn resets the per-step rhythm budget without adding a Step.
        ctx.nodes_inserted_this_step
            .store(0, std::sync::atomic::Ordering::SeqCst);
        *ctx.new_mindmap_node_this_step
            .lock()
            .unwrap_or_else(|e| e.into_inner()) = None;
        let created2 = call(
            "tc-mm-ch2-new-next-turn",
            serde_json::json!({"parentId": "mm-root", "id": "mm-ch2", "text": "第2章 矩阵"}),
        )
        .await;
        assert!(!created2.is_error, "{}", created2.content);

        // Updating a direct child is still an upsert, not an insert.
        let updated = call(
            "tc-mm-ch1-update",
            serde_json::json!({
                "parentId": "mm-root",
                "id": "mm-ch1",
                "text": "第1章 n阶行列式（修订）",
                "note": "新备注"
            }),
        )
        .await;
        assert!(!updated.is_error, "{}", updated.content);
        {
            let doc = ctx.document.read().await;
            let children = &doc.mindmap.root.children;
            assert_eq!(children.len(), 2);
            let ch1 = children.iter().find(|c| c.id == "mm-ch1").unwrap();
            assert_eq!(ch1.text, "第1章 n阶行列式（修订）");
            assert_eq!(ch1.note.as_deref(), Some("新备注"));
        }

        // An existing id may not be moved/recreated under another parent.
        let moved = call(
            "tc-mm-wrong-parent",
            serde_json::json!({
                "parentId": "mm-ch2",
                "id": "mm-ch1",
                "text": "重复的 mm-ch1"
            }),
        )
        .await;
        assert!(moved.is_error);
        assert!(moved.content.contains("MINDMAP_ID_CONFLICT"), "{}", moved.content);
        {
            let doc = ctx.document.read().await;
            assert_eq!(doc.mindmap.root.children.len(), 2);
            assert!(doc.mindmap.root.children.iter().all(|c| c.children.is_empty()));
            assert_eq!(
                doc.mindmap.root.children.iter().find(|c| c.id == "mm-ch1").unwrap().text,
                "第1章 n阶行列式（修订）"
            );
        }

        // A truly new id still needs an existing parent; the old silent
        // root fallback would hide the mistake and put the node in the wrong place.
        let missing_parent = call(
            "tc-mm-missing-parent",
            serde_json::json!({"parentId": "ghost-parent", "id": "mm-new", "text": "孤儿节点"}),
        )
        .await;
        assert!(missing_parent.is_error);
        assert!(
            missing_parent.content.contains("MINDMAP_PARENT_NOT_FOUND"),
            "{}",
            missing_parent.content
        );
        {
            let doc = ctx.document.read().await;
            assert_eq!(doc.mindmap.root.children.len(), 2);
            assert!(doc.mindmap.root.children.iter().all(|c| c.id != "mm-new"));
        }
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn mindmap_step_guard_requires_single_new_node_focus_and_snapshots_the_tree() {
        let tmp = std::env::temp_dir().join(format!("jj_mm_step_guard_{}", uuid::Uuid::new_v4()));
        let ctx = test_ctx(&tmp, false);
        {
            let mut doc = ctx.document.write().await;
            let mut session = lightweight_session("sess-mm-step-guard");
            session.active_stage = StageKind::Mindmap;
            session.teaching_mode = TeachingMode::MindmapStep;
            doc.sessions = vec![session];
            doc.active_session_id = Some("sess-mm-step-guard".into());
        }
        let engine = ToolEngine::default();
        let say = |target: &str, bubble: &str| serde_json::json!({
            "pose": "explaining",
            "targetCardId": target,
            "bubble": bubble,
        });
        let bubble_a = "先看节点 A：这一处直觉说明每个新节点都要有自己的一步，先读定义再做例子，才能把为什么与怎么做分开看清。";
        let bubble_b = "再看节点 B：它只能留在下一步展开，本步的气泡、焦点和摘要都只对应唯一的新节点，这样回顾时不会漏掉任何一个节点。";

        let a = engine
            .execute_one(
                "tc-mm-step-a",
                "mindmap_upsert_node",
                r#"{"parentId":"mm-root","id":"mm-a","text":"节点 A","note":"A 的备注"}"#,
                &ctx,
            )
            .await;
        assert!(!a.is_error, "{}", a.content);
        assert_eq!(
            ctx.new_mindmap_node_this_step
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .as_deref(),
            Some("mm-a")
        );

        // The old 1–2 node prompt let the model add both nodes and only anchor
        // the latter. The second insert is now rejected before it mutates the tree.
        let blocked_b = engine
            .execute_one(
                "tc-mm-step-b-blocked",
                "mindmap_upsert_node",
                r#"{"parentId":"mm-root","id":"mm-b","text":"节点 B","note":"B 的备注"}"#,
                &ctx,
            )
            .await;
        assert!(!blocked_b.is_error);
        assert!(blocked_b.ui_effect.is_none());
        assert!(
            blocked_b.content.contains("单步节奏护栏") && blocked_b.content.contains("mm-a"),
            "{}",
            blocked_b.content
        );
        assert_eq!(ctx.document.read().await.mindmap.root.children.len(), 1);

        // Pointing at another node loses the new node from the final focus.
        // commit_step must refuse to freeze that incomplete Step.
        let wrong_target = engine
            .execute_one(
                "tc-mm-step-wrong-target",
                "stage_point_and_say",
                &say("mm-b", bubble_b).to_string(),
                &ctx,
            )
            .await;
        assert!(!wrong_target.is_error, "{}", wrong_target.content);
        let blocked_commit = engine
            .execute_one(
                "tc-mm-step-commit-wrong-focus",
                "commit_step",
                r#"{"summary":"节点 A 和节点 B"}"#,
                &ctx,
            )
            .await;
        assert!(!blocked_commit.is_error);
        assert!(blocked_commit.ui_effect.is_none());
        assert!(
            blocked_commit.content.contains("Step 焦点护栏"),
            "{}",
            blocked_commit.content
        );
        assert!(ctx.document.read().await.steps.is_empty());

        let right_target = engine
            .execute_one(
                "tc-mm-step-right-target",
                "stage_point_and_say",
                &say("mm-a", bubble_a).to_string(),
                &ctx,
            )
            .await;
        assert!(!right_target.is_error, "{}", right_target.content);
        let committed_a = engine
            .execute_one(
                "tc-mm-step-commit-a",
                "commit_step",
                r#"{"summary":"节点 A"}"#,
                &ctx,
            )
            .await;
        assert!(!committed_a.is_error, "{}", committed_a.content);
        assert!(committed_a.concludes_turn);
        {
            let doc = ctx.document.read().await;
            assert_eq!(doc.steps.len(), 1);
            assert_eq!(doc.steps[0].focus.target_card_id.as_deref(), Some("mm-a"));
            let snap_mm = doc.steps[0].mindmap.as_ref().expect("mindmap snapshot");
            assert_eq!(snap_mm.root.children.len(), 1);
            assert_eq!(snap_mm.root.children[0].id, "mm-a");
        }
        assert_eq!(
            ctx.nodes_inserted_this_step
                .load(std::sync::atomic::Ordering::SeqCst),
            0
        );
        assert!(
            ctx.new_mindmap_node_this_step
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .is_none()
        );

        // Next step: one more node may be added, and its snapshot includes both
        // nodes while Step 1 keeps its own earlier tree.
        // This fixture reuses one StudyToolContext to stand in for a new model
        // turn; production constructs a fresh context with a zeroed sentinel.
        ctx.step_commits_this_turn.store(0, std::sync::atomic::Ordering::SeqCst);
        let b = engine
            .execute_one(
                "tc-mm-step-b",
                "mindmap_upsert_node",
                r#"{"parentId":"mm-root","id":"mm-b","text":"节点 B","note":"B 的备注"}"#,
                &ctx,
            )
            .await;
        assert!(!b.is_error, "{}", b.content);
        let said_b = engine
            .execute_one(
                "tc-mm-step-say-b",
                "stage_point_and_say",
                &say("mm-b", bubble_b).to_string(),
                &ctx,
            )
            .await;
        assert!(!said_b.is_error, "{}", said_b.content);
        let committed_b = engine
            .execute_one(
                "tc-mm-step-commit-b",
                "commit_step",
                r#"{"summary":"节点 B"}"#,
                &ctx,
            )
            .await;
        assert!(!committed_b.is_error, "{}", committed_b.content);
        {
            let doc = ctx.document.read().await;
            assert_eq!(doc.steps.len(), 2);
            assert_eq!(doc.steps[0].mindmap.as_ref().unwrap().root.children.len(), 1);
            assert_eq!(doc.steps[1].mindmap.as_ref().unwrap().root.children.len(), 2);
        }
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn mindmap_move_and_delete_tools_keep_subtrees_and_reject_cycles() {
        let tmp = std::env::temp_dir().join(format!("jj_mm_edit_{}", uuid::Uuid::new_v4()));
        let ctx = test_ctx(&tmp, false);
        let leaf = |id: &str, text: &str| kernel_vault::MindmapNode {
            id: id.into(),
            text: text.into(),
            note: None,
            mastery: Some(kernel_vault::DigestionState::AiDraft),
            collapsed: false,
            image_url: None,
            children: vec![],
        };
        {
            let mut doc = ctx.document.write().await;
            let mut a = leaf("mm-a", "节点 A");
            a.children = vec![leaf("mm-a1", "节点 A1")];
            doc.mindmap.root.children = vec![a, leaf("mm-b", "节点 B")];
            doc.steps = vec![StepSnapshot {
                step_index: 1,
                summary: "移动前快照".into(),
                canvas_rev: 1,
                cards: vec![],
                edges: vec![],
                focus: FocusState {
                    tts_bubble: None,
                    tts_bubble_signature: None,
                    narration_beats: Vec::new(),
                    target_card_id: Some("mm-a".into()),
                    pose: CompanionPose::Explaining,
                    bubble: Some("移动前快照".into()),
                    highlighted_edge_id: None,
                    handover: false,
                },
                is_final: false,
                next_suggestions: vec![],
                created_at: chrono::Utc::now(),
                math_board: None,
                mindmap: Some(doc.mindmap.clone()),
            }];
        }
        let engine = ToolEngine::default();
        let moved = engine
            .execute_one(
                "tc-mm-move",
                "mindmap_move_node",
                r#"{"nodeId":"mm-a","newParentId":"mm-b","index":0}"#,
                &ctx,
            )
            .await;
        assert!(!moved.is_error, "{}", moved.content);
        {
            let doc = ctx.document.read().await;
            assert_eq!(doc.mindmap.root.children.len(), 1);
            let b = &doc.mindmap.root.children[0];
            assert_eq!(b.id, "mm-b");
            assert_eq!(b.children.len(), 1);
            assert_eq!(b.children[0].id, "mm-a");
            assert_eq!(b.children[0].children[0].id, "mm-a1");
            assert_eq!(
                doc.steps[0]
                    .mindmap
                    .as_ref()
                    .unwrap()
                    .root
                    .children[0]
                    .children[0]
                    .id,
                "mm-a"
            );
        }

        // Editing an existing node's text is also mirrored into its Step
        // snapshots, otherwise a later jumpToStep would restore the old text.
        let renamed = engine
            .execute_one(
                "tc-mm-rename-sync",
                "mindmap_upsert_node",
                r#"{"parentId":"mm-root","id":"mm-b","text":"节点 B（改）","note":"新备注"}"#,
                &ctx,
            )
            .await;
        assert!(!renamed.is_error, "{}", renamed.content);
        {
            let doc = ctx.document.read().await;
            let snap_b = &doc.steps[0].mindmap.as_ref().unwrap().root.children[0];
            assert_eq!(snap_b.text, "节点 B（改）");
            assert_eq!(snap_b.note.as_deref(), Some("新备注"));
            assert_eq!(snap_b.children[0].id, "mm-a");
        }

        let cycle = engine
            .execute_one(
                "tc-mm-cycle",
                "mindmap_move_node",
                r#"{"nodeId":"mm-a","newParentId":"mm-a1"}"#,
                &ctx,
            )
            .await;
        assert!(cycle.is_error);
        assert!(cycle.content.contains("MINDMAP_MOVE_CYCLE"), "{}", cycle.content);
        let root_move = engine
            .execute_one(
                "tc-mm-root-move",
                "mindmap_move_node",
                r#"{"nodeId":"mm-root","newParentId":"mm-b"}"#,
                &ctx,
            )
            .await;
        assert!(root_move.is_error);
        assert!(root_move.content.contains("MINDMAP_ROOT_IMMUTABLE"));
        assert_eq!(
            ctx.document.read().await.mindmap.root.children[0].children.len(),
            1
        );

        // Deleting an in-progress new node releases the single-node guard budget.
        ctx.nodes_inserted_this_step
            .store(1, std::sync::atomic::Ordering::SeqCst);
        *ctx.new_mindmap_node_this_step
            .lock()
            .unwrap_or_else(|e| e.into_inner()) = Some("mm-a1".into());
        ctx.current_focus.write().await.target_card_id = Some("mm-a1".into());
        let deleted = engine
            .execute_one(
                "tc-mm-delete",
                "mindmap_delete_node",
                r#"{"nodeId":"mm-a"}"#,
                &ctx,
            )
            .await;
        assert!(!deleted.is_error, "{}", deleted.content);
        assert!(deleted.content.contains("2 个节点"), "{}", deleted.content);
        {
            let doc = ctx.document.read().await;
            let b = &doc.mindmap.root.children[0];
            assert_eq!(b.id, "mm-b");
            assert!(b.children.is_empty());
            let snap = doc.steps[0].mindmap.as_ref().unwrap();
            assert_eq!(snap.root.children.len(), 1);
            assert!(snap.root.children[0].children.is_empty());
            assert!(doc.steps[0].focus.target_card_id.is_none());
            assert!(doc.revision > 0);
        }
        assert!(ctx.current_focus.read().await.target_card_id.is_none());
        assert_eq!(
            ctx.nodes_inserted_this_step
                .load(std::sync::atomic::Ordering::SeqCst),
            0
        );
        assert!(
            ctx.new_mindmap_node_this_step
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .is_none()
        );
        let root_delete = engine
            .execute_one(
                "tc-mm-root-delete",
                "mindmap_delete_node",
                r#"{"nodeId":"mm-root"}"#,
                &ctx,
            )
            .await;
        assert!(root_delete.is_error);
        assert!(root_delete.content.contains("MINDMAP_ROOT_IMMUTABLE"));
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn move_step_and_delete_step_renumber_densely_and_reject_invalid_positions() {
        use std::sync::atomic::Ordering;
        let tmp = std::env::temp_dir().join(format!("jj_step_edit_{}", uuid::Uuid::new_v4()));
        let ctx = test_ctx(&tmp, false);
        let make_step = |index: u32, summary: &str| StepSnapshot {
            step_index: index,
            summary: summary.into(),
            canvas_rev: u64::from(index),
            cards: vec![],
            edges: vec![],
            focus: FocusState {
                tts_bubble: None,
                tts_bubble_signature: None,
                narration_beats: Vec::new(),
                target_card_id: Some(format!("target-{index}")),
                pose: CompanionPose::Explaining,
                bubble: Some(format!("讲解 {summary}")),
                highlighted_edge_id: None,
                handover: false,
            },
            is_final: false,
            next_suggestions: vec![],
            created_at: chrono::Utc::now(),
            math_board: None,
            mindmap: None,
        };
        {
            let mut doc = ctx.document.write().await;
            doc.steps = vec![
                make_step(1, "A"),
                make_step(2, "B"),
                make_step(3, "C"),
            ];
        }
        let engine = ToolEngine::default();
        let moved = engine
            .execute_one(
                "tc-step-move",
                "move_step",
                r#"{"stepIndex":1,"newIndex":3}"#,
                &ctx,
            )
            .await;
        assert!(!moved.is_error, "{}", moved.content);
        {
            let doc = ctx.document.read().await;
            assert_eq!(
                doc.steps.iter().map(|s| s.summary.as_str()).collect::<Vec<_>>(),
                vec!["B", "C", "A"]
            );
            assert_eq!(
                doc.steps.iter().map(|s| s.step_index).collect::<Vec<_>>(),
                vec![1, 2, 3]
            );
            assert_eq!(doc.steps[2].focus.bubble.as_deref(), Some("讲解 A"));
        }
        let before_invalid = ctx.document.read().await.clone();
        let invalid = engine
            .execute_one(
                "tc-step-move-invalid",
                "move_step",
                r#"{"stepIndex":1,"newIndex":9}"#,
                &ctx,
            )
            .await;
        assert!(invalid.is_error);
        assert_eq!(ctx.document.read().await.steps.len(), before_invalid.steps.len());
        let missing = engine
            .execute_one(
                "tc-step-delete-missing",
                "delete_step",
                r#"{"stepIndex":9}"#,
                &ctx,
            )
            .await;
        assert!(missing.is_error);
        assert!(missing.content.contains("STEP_NOT_FOUND"));

        let deleted = engine
            .execute_one(
                "tc-step-delete",
                "delete_step",
                r#"{"stepIndex":2}"#,
                &ctx,
            )
            .await;
        assert!(!deleted.is_error, "{}", deleted.content);
        {
            let doc = ctx.document.read().await;
            assert_eq!(
                doc.steps.iter().map(|s| s.summary.as_str()).collect::<Vec<_>>(),
                vec!["B", "A"]
            );
            assert_eq!(
                doc.steps.iter().map(|s| s.step_index).collect::<Vec<_>>(),
                vec![1, 2]
            );
        }
        // The tools are exposed only where Step teaching is available.
        assert!(TeachingMode::CanvasStep.allowed_tools().contains(&"move_step"));
        assert!(TeachingMode::MindmapStep.allowed_tools().contains(&"mindmap_move_node"));
        assert!(TeachingMode::MindmapStep.allowed_tools().contains(&"mindmap_delete_node"));
        assert!(!TeachingMode::GeneralChat.allowed_tools().contains(&"move_step"));
        assert_eq!(ctx.nodes_inserted_this_step.load(Ordering::SeqCst), 0);
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn study_file_select_switches_same_type_siblings_and_keeps_archived_content() {
        let tmp = std::env::temp_dir().join(format!("jj_file_select_{}", uuid::Uuid::new_v4()));
        let ctx = test_ctx(&tmp, false);
        {
            let mut doc = ctx.document.write().await;
            let mut sess = lightweight_session("sess-study-files");
            sess.active_stage = StageKind::Canvas;
            sess.teaching_mode = TeachingMode::CanvasStep;
            sess.view_state = Some(serde_json::json!({
                "stepMode": true,
                "activeStepIndex": 1,
                "focusBubble": "旧文件的讲稿"
            }));
            doc.sessions = vec![sess];
            doc.active_session_id = Some("sess-study-files".into());
            let card = |id: &str, title: &str| CanvasCard {
                id: id.into(),
                kind: CardKind::Note,
                title: title.into(),
                x: 10.0,
                y: 20.0,
                width: 390.0,
                height: 220.0,
                markdown: title.into(),
                digestion: DigestionState::AiDraft,
                source_anchor: None,
                step_badge: None,
                revealed: true,
                manual_height: false,
                locked_preview: false,
                ref_doc_id: None,
            };
            doc.cards = vec![card("card-a", "文件 A 的画布")];
            doc.edges = vec![];
            doc.stage_file_active_ids = Some(std::collections::BTreeMap::from([(
                "canvas".to_string(),
                "file-a".to_string(),
            )]));
            doc.stage_file_active_names = Some(std::collections::BTreeMap::from([(
                "canvas".to_string(),
                "文件 A.canvas".to_string(),
            )]));
            doc.stage_files = Some(vec![StageFileSnapshot {
                id: "file-b".into(),
                kind: StageKind::Canvas,
                file_name: "文件 B.canvas".into(),
                updated_at: "2026-12-17T00:00:00Z".into(),
                cards: Some(vec![card("card-b", "文件 B 的画布")]),
                edges: Some(vec![]),
                pin_tags: Some(vec![]),
                ink_strokes: Some(vec![]),
                mindmap: None,
                math_board: None,
                slide_deck: None,
                flashcard_deck: None,
                steps: vec![],
            }]);
            doc.sync_active_session_stage();
        }
        let engine = ToolEngine::default();
        assert!(engine
            .schemas_for_mode(TeachingMode::CanvasStep)
            .iter()
            .any(|s| s.name == "study_file_select"));
        let before_rev = ctx.document.read().await.revision;
        let out = engine
            .execute_one_allowed(
                "tc-file-select",
                "study_file_select",
                r#"{"fileId":"file-b"}"#,
                &ctx,
                TeachingMode::CanvasStep,
            )
            .await;
        assert!(!out.is_error, "{}", out.content);
        assert!(out.content.contains("已切换"));
        assert!(matches!(
            out.ui_effect,
            Some(StudyUiEffect::CanvasMutated { .. })
        ));
        let doc = ctx.document.read().await;
        assert_eq!(doc.cards.len(), 1);
        assert_eq!(doc.cards[0].title, "文件 B 的画布");
        assert!(doc.revision > before_rev);
        assert_eq!(
            doc.stage_file_active_ids
                .as_ref()
                .and_then(|ids| ids.get("canvas"))
                .map(String::as_str),
            Some("file-b")
        );
        assert!(doc.stage_files.as_ref().unwrap().iter().any(|file| {
            file.id == "file-a"
                && file.cards.as_ref().is_some_and(|cards| {
                    cards.len() == 1 && cards[0].title == "文件 A 的画布"
                })
        }));
        assert!(doc
            .sessions
            .first()
            .and_then(|s| s.stage_data.as_ref())
            .and_then(|stage| stage.stage_file_active_ids.as_ref())
            .and_then(|ids| ids.get("canvas"))
            .is_some_and(|id| id == "file-b"));
        assert_eq!(
            doc.sessions[0]
                .view_state
                .as_ref()
                .and_then(|view| view.get("stepMode"))
                .and_then(|value| value.as_bool()),
            Some(false)
        );
        assert_eq!(
            doc.sessions[0]
                .view_state
                .as_ref()
                .and_then(|view| view.get("activeStepIndex"))
                .and_then(|value| value.as_u64()),
            Some(0)
        );
        let archive_count = doc.stage_files.as_ref().map(Vec::len).unwrap_or(0);
        let revision_before_bad_id = doc.revision;
        drop(doc);
        // A mistyped/unknown id must not leave the archive taken out of doc.
        let bad_id = engine
            .execute_one_allowed(
                "tc-file-select-missing",
                "study_file_select",
                r#"{"fileId":"file-does-not-exist"}"#,
                &ctx,
                TeachingMode::CanvasStep,
            )
            .await;
        assert!(!bad_id.is_error);
        assert!(bad_id.content.contains("找不到"));
        let doc = ctx.document.read().await;
        assert_eq!(doc.revision, revision_before_bad_id);
        assert_eq!(doc.stage_files.as_ref().map(Vec::len), Some(archive_count));
        assert!(doc.stage_files.as_ref().unwrap().iter().any(|file| file.id == "file-a"));
        assert_eq!(doc.cards[0].title, "文件 B 的画布");
        assert_eq!(
            doc.stage_file_active_ids
                .as_ref()
                .and_then(|ids| ids.get("canvas"))
                .map(String::as_str),
            Some("file-b")
        );
        drop(doc);
        // Same-type file selection must be rejected in prefetch mode.
        let prefetch_ctx = test_ctx(&tmp.join("prefetch"), true);
        let blocked = engine
            .execute_one_allowed(
                "tc-file-select-prefetch",
                "study_file_select",
                r#"{"fileId":"file-a"}"#,
                &prefetch_ctx,
                TeachingMode::CanvasStep,
            )
            .await;
        assert!(blocked.is_error);
        assert!(blocked.content.contains("PREFETCH_BLOCKED"));
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn study_file_create_isolates_different_topics_and_archives_every_old_file() {
        let tmp = std::env::temp_dir().join(format!("jj_file_create_{}", uuid::Uuid::new_v4()));
        let ctx = test_ctx(&tmp, false);
        {
            let mut doc = ctx.document.write().await;
            let mut sess = lightweight_session("sess-new-topic");
            sess.active_stage = StageKind::Canvas;
            sess.teaching_mode = TeachingMode::CanvasStep;
            sess.view_state = Some(serde_json::json!({ "stepMode": true, "activeStepIndex": 3 }));
            doc.sessions = vec![sess];
            doc.active_session_id = Some("sess-new-topic".into());
            doc.cards = vec![CanvasCard {
                id: "old-card".into(), kind: CardKind::Note, title: "线性代数旧主题".into(),
                x: 0.0, y: 0.0, width: 320.0, height: 180.0, markdown: "旧内容".into(),
                digestion: DigestionState::Internalized, source_anchor: None, step_badge: None,
                revealed: true, manual_height: false, locked_preview: false, ref_doc_id: None,
            }];
            doc.edges = vec![];
            doc.pin_tags = vec![];
            doc.ink_strokes = vec![];
            doc.steps = vec![];
            doc.stage_file_active_ids = Some(std::collections::BTreeMap::from([("canvas".into(), "old-topic".into())]));
            doc.stage_file_active_names = Some(std::collections::BTreeMap::from([("canvas".into(), "线性代数.canvas".into())]));
            doc.stage_files = Some(vec![]);
            doc.sync_active_session_stage();
        }
        let engine = ToolEngine::default();
        for mode in [TeachingMode::CanvasStep, TeachingMode::MindmapStep, TeachingMode::SlideStep, TeachingMode::MathStep, TeachingMode::FlashcardMode] {
            assert!(mode.allowed_tools().contains(&"study_file_create"));
            assert!(engine.schemas_for_mode(mode).iter().any(|s| s.name == "study_file_create"));
        }
        let out = engine.execute_one_allowed(
            "tc-create-prob", "study_file_create", r#"{"title":"概率论入门"}"#, &ctx, TeachingMode::CanvasStep,
        ).await;
        assert!(!out.is_error, "{}", out.content);
        assert!(out.content.contains("未复用") && out.content.contains("概率论入门.canvas"));
        assert!(matches!(out.ui_effect, Some(StudyUiEffect::CanvasMutated { .. })));
        let first_id;
        {
            let doc = ctx.document.read().await;
            assert!(doc.cards.is_empty(), "new independent file starts blank, not cloned from unrelated topic");
            first_id = doc.stage_file_active_ids.as_ref().unwrap().get("canvas").cloned().unwrap();
            assert!(first_id.starts_with("sf-ai-"));
            assert_ne!(first_id, "old-topic");
            assert_eq!(doc.stage_file_active_names.as_ref().unwrap().get("canvas").map(String::as_str), Some("概率论入门.canvas"));
            let archive = doc.stage_files.as_ref().unwrap();
            assert_eq!(archive.len(), 1);
            assert_eq!(archive[0].id, "old-topic");
            assert_eq!(archive[0].file_name, "线性代数.canvas");
            assert_eq!(archive[0].cards.as_ref().unwrap()[0].title, "线性代数旧主题");
            let stage = doc.sessions[0].stage_data.as_ref().unwrap();
            assert_eq!(stage.stage_file_active_ids.as_ref().unwrap().get("canvas"), Some(&first_id));
            assert_eq!(doc.sessions[0].view_state.as_ref().and_then(|v| v.get("stepMode")).and_then(Value::as_bool), Some(false));
        }
        let out2 = engine.execute_one_allowed(
            "tc-create-trig", "study_file_create", r#"{"title":"三角函数"}"#, &ctx, TeachingMode::CanvasStep,
        ).await;
        assert!(!out2.is_error, "{}", out2.content);
        let doc = ctx.document.read().await;
        let second_id = doc.stage_file_active_ids.as_ref().unwrap().get("canvas").cloned().unwrap();
        assert_ne!(second_id, first_id);
        assert!(doc.cards.is_empty());
        let archive = doc.stage_files.as_ref().unwrap();
        assert_eq!(archive.len(), 2, "each new topic archives prior file, never overwrites it");
        assert!(archive.iter().any(|f| f.id == first_id && f.file_name == "概率论入门.canvas"));
        assert!(archive.iter().any(|f| f.id == "old-topic" && f.cards.as_ref().is_some_and(|c| c.len() == 1)));
        let prefetch_ctx = test_ctx(&tmp.join("prefetch-create"), true);
        let prefetch = engine.execute_one_allowed(
            "tc-create-prefetch", "study_file_create", r#"{"title":"预取中禁止"}"#, &prefetch_ctx, TeachingMode::CanvasStep,
        ).await;
        assert!(prefetch.is_error && prefetch.content.contains("PREFETCH_BLOCKED"));
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn canvas_step_merges_up_to_six_short_cards_and_moves_focus_before_one_commit() {
        let tmp = std::env::temp_dir().join(format!("jj_multi_card_{}", uuid::Uuid::new_v4()));
        let ctx = test_ctx(&tmp, false);
        let engine = ToolEngine::default();
        let initial_cards = ctx.document.read().await.cards.len();

        for i in 1..=6 {
            let mut args_value = serde_json::json!({
                "id": format!("short-{i}"),
                "kind": "note",
                "title": format!("短卡 {i}"),
                "markdown": format!("极限拆解要点 {i}")
            });
            if i > 1 {
                // Every knowledge card after the root is connected in the same
                // call that creates it; commit_step enforces the invariant.
                args_value["connectFrom"] = serde_json::json!(format!("short-{}", i - 1));
                args_value["linkLabel"] = serde_json::json!("推演");
            }
            let args = args_value.to_string();
            let out = engine
                .execute_one_allowed(
                    &format!("tc-short-{i}"),
                    "canvas_upsert_card",
                    &args,
                    &ctx,
                    TeachingMode::CanvasStep,
                )
                .await;
            assert!(!out.is_error, "{}", out.content);
            assert!(!out.concludes_turn);
            let snapshot_len = match &out.ui_effect {
                Some(StudyUiEffect::CanvasMutated { document, .. }) => document.cards.len(),
                _ => usize::MAX,
            };
            assert_eq!(snapshot_len, initial_cards + i, "{}", out.content);
            assert_eq!(ctx.document.read().await.steps.len(), 0);
        }
        assert_eq!(ctx.cards_inserted_this_step.load(std::sync::atomic::Ordering::SeqCst), 6);

        // The guard is bounded (six fresh cards), but counting continues only within this Step.
        let extra = engine
            .execute_one_allowed(
                "tc-short-extra",
                "canvas_upsert_card",
                r#"{"id":"short-extra","kind":"note","title":"不应写入","markdown":"超出单步上限"}"#,
                &ctx,
                TeachingMode::CanvasStep,
            )
            .await;
        assert!(!extra.is_error);
        assert!(extra.content.contains("单步卡片上限"), "{}", extra.content);
        assert!(extra.ui_effect.is_none());
        assert_eq!(ctx.document.read().await.cards.len(), initial_cards + 6);

        // Several point-and-say calls are allowed in one Step and each emits its own
        // movement event; the final focus is the last narrated card.
        let first_bubble = "斜率描述的是瞬时变化率，切线越陡，函数在这一点的增长就越快。";
        let last_bubble = "先拆成两个因式，再分别判断符号，就能避免直接代入造成的误判。";
        for (tc, target, bubble) in [
            ("tc-say-1", "short-1", first_bubble),
            ("tc-say-2", "short-2", "先抓住定义里的变化趋势，再把这一条与相邻条件连起来，就能说清它为什么成立。"),
            ("tc-say-4", "short-4", "把这个要点放回原来的例子里对照，先看条件有没有改变，再检查结论适用不适用。"),
            ("tc-say-5", "short-5", "这里最容易漏掉一个前提，做题前先圈出限制，再用一句话解释每一步为什么可以这样推。"),
            ("tc-say-6", "short-6", "最后把前面几条性质合在一起看，比较它们的差别，试着用自己的话完整复述一遍。"),
            ("tc-say-3", "short-3", last_bubble),
        ] {
            let args = serde_json::json!({"targetCardId": target, "pose": "explaining", "bubble": bubble})
                .to_string();
            let out = engine
                .execute_one_allowed(tc, "stage_point_and_say", &args, &ctx, TeachingMode::CanvasStep)
                .await;
            assert!(!out.is_error, "{}", out.content);
            assert!(matches!(
                &out.ui_effect,
                Some(StudyUiEffect::PointAndSay { target_card_id: Some(id), .. }) if id == target
            ));
        }
        assert_eq!(ctx.document.read().await.steps.len(), 0);
        assert_eq!(
            ctx.current_focus.read().await.target_card_id.as_deref(),
            Some("short-3")
        );

        let committed = engine
            .execute_one_allowed(
                "tc-commit-multi",
                "commit_step",
                r#"{"summary":"极限拆解：六个要点属于同一知识组"}"#,
                &ctx,
                TeachingMode::CanvasStep,
            )
            .await;
        assert!(!committed.is_error, "{}", committed.content);
        assert!(committed.concludes_turn);
        assert!(matches!(
            &committed.ui_effect,
            Some(StudyUiEffect::StepCommitted { snapshot })
                if snapshot.step_index == 1
                    && snapshot.cards.len() == initial_cards + 6
                    && snapshot.focus.target_card_id.as_deref() == Some("short-3")
                    && snapshot.focus.bubble.as_deref() == Some(last_bubble)
        ));
        assert_eq!(ctx.document.read().await.steps.len(), 1);
        assert_eq!(ctx.cards_inserted_this_step.load(std::sync::atomic::Ordering::SeqCst), 0);

        let next = engine
            .execute_one_allowed(
                "tc-next-step",
                "canvas_upsert_card",
                r#"{"id":"short-next","kind":"note","title":"下一组","markdown":"新的一组短卡"}"#,
                &ctx,
                TeachingMode::CanvasStep,
            )
            .await;
        assert!(!next.is_error, "{}", next.content);
        assert_eq!(ctx.document.read().await.steps.len(), 1);
        assert_eq!(ctx.document.read().await.cards.len(), initial_cards + 7);
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn canvas_cards_stay_connected_atomic_connect_and_commit_guard() {
        let tmp = std::env::temp_dir().join(format!("jj_canvas_connect_{}", uuid::Uuid::new_v4()));
        let ctx = test_ctx(&tmp, false);
        let engine = ToolEngine::default();
        let call = |name: &'static str, tc: &'static str, args: serde_json::Value| {
            let engine = &engine;
            let ctx = &ctx;
            async move {
                engine
                    .execute_one_allowed(tc, name, &args.to_string(), ctx, TeachingMode::CanvasStep)
                    .await
            }
        };

        // Blank board: the root is allowed by itself, but once a second card
        // exists BOTH must join the graph before commit may seal the Step.
        let root = call("canvas_upsert_card", "a7-root", serde_json::json!({
            "id": "root", "title": "极限的定义", "markdown": "从无限接近出发"
        })).await;
        assert!(!root.is_error, "{}", root.content);
        let orphan = call("canvas_upsert_card", "a7-orphan", serde_json::json!({
            "id": "orphan", "title": "孤立的反例", "markdown": "还没有边"
        })).await;
        assert!(!orphan.is_error, "{}", orphan.content);
        let say_root = call("stage_point_and_say", "a7-say-root", serde_json::json!({
            "targetCardId": "root", "pose": "explaining",
            "bubble": "先看极限定义：它描述的是自变量无限接近某一点时，函数值持续靠近的那个确定趋势。"
        })).await;
        assert!(!say_root.is_error, "{}", say_root.content);
        let say = call("stage_point_and_say", "a7-say-orphan", serde_json::json!({
            "targetCardId": "orphan", "pose": "explaining",
            "bubble": "先看极限定义描述的是无限接近时的变化趋势，再看孤立的反例为什么无法说明这种趋势。"
        })).await;
        assert!(!say.is_error, "{}", say.content);
        let blocked = call("commit_step", "a7-commit-blocked", serde_json::json!({
            "summary": "极限初步"
        })).await;
        assert!(!blocked.is_error, "{}", blocked.content);
        assert!(blocked.ui_effect.is_none(), "guard must not emit StepCommitted");
        assert!(!blocked.concludes_turn);
        assert!(blocked.content.contains("知识卡连线护栏"), "{}", blocked.content);
        assert!(blocked.content.contains("`root`") && blocked.content.contains("`orphan`"), "{}", blocked.content);
        assert_eq!(ctx.document.read().await.steps.len(), 0);
        assert_eq!(ctx.cards_inserted_this_step.load(Ordering::SeqCst), 2);
        assert_eq!(ctx.step_commits_this_turn.load(Ordering::SeqCst), 0, "guard runs before consuming commit");

        // Bad endpoints never fabricate an edge; valid connect then satisfies guard.
        let bad_edge = call("canvas_connect", "a7-edge-unknown", serde_json::json!({
            "source": "root", "target": "ghost", "label": "不存在"
        })).await;
        assert!(bad_edge.ui_effect.is_none());
        assert!(bad_edge.content.contains("找不到卡片"), "{}", bad_edge.content);
        assert!(ctx.document.read().await.edges.is_empty());
        let edge = call("canvas_connect", "a7-edge-good", serde_json::json!({
            "source": "root", "target": "orphan", "label": "定义→反例"
        })).await;
        assert!(!edge.is_error, "{}", edge.content);
        let committed = call("commit_step", "a7-commit-one", serde_json::json!({
            "summary": "极限的定义与反例"
        })).await;
        assert!(committed.concludes_turn, "{}", committed.content);
        assert!(matches!(&committed.ui_effect, Some(StudyUiEffect::StepCommitted { snapshot }) if snapshot.step_index == 1));
        {
            let doc = ctx.document.read().await;
            assert_eq!(doc.steps.len(), 1);
            assert_eq!(doc.edges.len(), 1);
            assert_eq!(doc.edges[0].source, "root");
            assert_eq!(doc.edges[0].target, "orphan");
            assert_eq!(doc.edges[0].label.as_deref(), Some("定义→反例"));
        }
        assert_eq!(ctx.cards_inserted_this_step.load(Ordering::SeqCst), 0);
        assert!(ctx.new_canvas_cards_this_step.lock().unwrap().is_empty());

        // Atomic create+connect: one tool call saves card and labelled edge.
        let leaf = call("canvas_upsert_card", "a7-leaf", serde_json::json!({
            "id": "leaf", "title": "左右极限", "markdown": "从两侧逼近",
            "connectFrom": "orphan", "linkLabel": "反例引出两侧逼近"
        })).await;
        assert!(!leaf.is_error && leaf.ui_effect.is_some(), "{}", leaf.content);
        assert!(leaf.content.contains("自动连接"), "{}", leaf.content);
        {
            let doc = ctx.document.read().await;
            assert_eq!(doc.cards.len(), 4, "starter card + root + orphan + leaf");
            assert_eq!(doc.edges.len(), 2);
            let atomic = doc.edges.iter().find(|e| e.id == "edge-orphan-leaf").expect("atomic edge");
            assert_eq!(atomic.source, "orphan");
            assert_eq!(atomic.target, "leaf");
            assert_eq!(atomic.label.as_deref(), Some("反例引出两侧逼近"));
        }
        call("stage_point_and_say", "a7-say-leaf", serde_json::json!({
            "targetCardId": "leaf", "pose": "explaining",
            "bubble": "从左侧和右侧分别靠近同一个点时，左右极限可能不同，因此要把两个方向都检查一遍。"
        })).await;
        // Each simulated teaching turn gets a fresh one-commit budget.
        ctx.step_commits_this_turn.store(0, Ordering::SeqCst);
        let committed2 = call("commit_step", "a7-commit-two", serde_json::json!({
            "summary": "左右极限"
        })).await;
        assert!(committed2.concludes_turn, "{}", committed2.content);
        assert!(matches!(&committed2.ui_effect, Some(StudyUiEffect::StepCommitted { snapshot }) if snapshot.step_index == 2));
        assert!(ctx.new_canvas_cards_this_step.lock().unwrap().is_empty());

        // Invalid connectFrom is rejected BEFORE quota/counter/card mutation.
        let bad = call("canvas_upsert_card", "a7-bad-source", serde_json::json!({
            "id": "never-written", "title": "不应创建", "markdown": "...",
            "connectFrom": "missing-card", "linkLabel": "无效"
        })).await;
        assert!(bad.ui_effect.is_none());
        assert!(bad.content.contains("卡片连线参数无效"), "{}", bad.content);
        {
            let doc = ctx.document.read().await;
            assert_eq!(doc.cards.len(), 4, "invalid connectFrom must not insert a card");
            assert_eq!(doc.edges.len(), 2);
        }
        assert_eq!(ctx.cards_inserted_this_step.load(Ordering::SeqCst), 0);
        assert!(ctx.new_canvas_cards_this_step.lock().unwrap().is_empty());
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[test]
    fn every_teaching_mode_can_author_requested_exams_and_use_modal_questions() {
        for mode in [
            TeachingMode::GeneralChat,
            TeachingMode::CanvasStep,
            TeachingMode::MindmapStep,
            TeachingMode::SlideStep,
            TeachingMode::MathStep,
            TeachingMode::SocraticDrill,
            TeachingMode::PaperReading,
            TeachingMode::ExamMode,
            TeachingMode::FlashcardMode,
            TeachingMode::Concierge,
        ] {
            assert!(
                mode.allowed_tools().contains(&"exam_create_paper"),
                "{mode:?} must be able to create user-requested exams"
            );
            assert!(
                mode.allowed_tools().contains(&"ask_user"),
                "{mode:?} must keep temporary modal questions separate"
            );
        }
        let schemas = ToolEngine::default().schemas();
        let ask = schemas.iter().find(|s| s.name == "ask_user").unwrap();
        let exam = schemas.iter().find(|s| s.name == "exam_create_paper").unwrap();
        assert!(ask.description.contains("不计入"));
        assert!(exam.description.contains("ask_user"));
        assert!(exam.description.contains("学习小测"));
    }

    #[tokio::test]
    async fn canvas_math_image_action_and_mindmap_node_image_are_structured_safe_actions() {
        let tmp = std::env::temp_dir().join(format!("jj_stage_actions_{}", uuid::Uuid::new_v4()));
        let ctx = test_ctx(&tmp, false);
        let engine = ToolEngine::default();
        {
            let mut doc = ctx.document.write().await;
            let sid = "sess-stage-action";
            let mut sess = lightweight_session(sid);
            sess.active_stage = StageKind::Canvas;
            sess.stage_data = Some(serde_json::from_value(serde_json::json!({
                "cards": [], "edges": [],
                "mindmap": {"id":"mm-action","title":"动作测试","root":{"id":"mm-root","text":"根节点","children":[]}},
                "slideDeck": {"id":"sl-action","title":"动作测试","frames":[]}
            })).expect("minimal stage data"));
            let stage = sess.stage_data.as_mut().expect("minimal stage data");
            stage.math_board = Some(serde_json::json!({
                "version": 3,
                "title": "正弦函数图",
                "objects": [{"id":"p-action","kind":"point","label":"A","x":"1","y":"2"}],
                "viewport": {"xMin":-9,"xMax":9,"yMin":-5,"yMax":5,"showGrid":true,"showAxes":true}
            }));
            doc.sessions = vec![sess];
            doc.active_session_id = Some(sid.into());
            doc.cards.clear();
            doc.stage_file_active_ids = Some(std::collections::BTreeMap::from([("math".into(), "math-action-file".into())]));
            doc.stage_file_active_names = Some(std::collections::BTreeMap::from([("math".into(), "正弦函数图.mathboard".into())]));
        }
        let inserted = engine.execute_one_allowed(
            "tc-insert-math", "canvas_insert_math_image", "{}", &ctx, TeachingMode::CanvasStep,
        ).await;
        assert!(!inserted.is_error, "{}", inserted.content);
        assert!(inserted.content.contains("已通过舞台动作"));
        assert!(matches!(inserted.ui_effect, Some(StudyUiEffect::CanvasMutated { .. })));
        {
            let doc = ctx.document.read().await;
            assert_eq!(doc.cards.len(), 1);
            assert_eq!(doc.cards[0].kind, CardKind::Note);
            assert!(!doc.cards[0].markdown.contains("```mathboard"), "reference card must not copy board source");
            assert!(!doc.cards[0].markdown.contains("p-action"));
            assert!(!doc.cards[0].markdown.contains("\"objects\""));
            assert!(doc.cards[0].markdown.contains("正弦函数图.mathboard"));
            assert_eq!(doc.cards[0].ref_doc_id.as_deref(), Some("正弦函数图.mathboard"));
            assert!(doc.cards[0].manual_height);
            assert_eq!((doc.cards[0].width, doc.cards[0].height), (520.0, 420.0));
            assert!(doc.cards[0].markdown.contains("正弦函数图"));
            // The source board remains untouched; insertion made only a card snapshot.
            assert_eq!(doc.sessions[0].stage_data.as_ref().unwrap().math_board.as_ref().unwrap()["objects"].as_array().unwrap().len(), 1);
            assert_eq!(doc.sessions[0].stage_data.as_ref().unwrap().math_board.as_ref().unwrap()["viewport"]["xMin"], -9);
        }
        let missing = engine.execute_one_allowed(
            "tc-insert-math-missing", "canvas_insert_math_image", r#"{"fileId":"not-this-session"}"#, &ctx, TeachingMode::CanvasStep,
        ).await;
        assert!(!missing.is_error);
        assert!(missing.content.contains("找不到"), "{}", missing.content);
        let raw_fence = engine.execute_one_allowed(
            "tc-raw-math-fence", "canvas_upsert_card",
            r#"{"id":"raw-fence","title":"篡改","markdown":"```mathboard\n{\"objects\":[]}\n```"}"#,
            &ctx, TeachingMode::CanvasStep,
        ).await;
        assert!(raw_fence.is_error);
        assert!(raw_fence.content.contains("FENCE_WRITE_BLOCKED") || raw_fence.content.contains("MATHBOARD_FENCE_WRITE_BLOCKED"));
        assert_eq!(ctx.document.read().await.cards.len(), 1, "blocked raw fence adds no card");

        // The same semantic layer accepts only a validated node decoration.
        ctx.document.write().await.sessions[0].active_stage = StageKind::Mindmap;
        let added = engine.execute_one_allowed(
            "tc-mm-image-add", "mindmap_upsert_node",
            r#"{"parentId":"mm-root","id":"mm-pic","text":"图形","imageUrl":"data:image/png;base64,AAAA"}"#,
            &ctx, TeachingMode::MindmapStep,
        ).await;
        assert!(!added.is_error, "{}", added.content);
        {
            let doc = ctx.document.read().await;
            let node = &doc.mindmap.root.children[0];
            assert_eq!(node.image_url.as_deref(), Some("data:image/png;base64,AAAA"));
        }
        let kept = engine.execute_one_allowed(
            "tc-mm-image-keep", "mindmap_upsert_node",
            r#"{"parentId":"mm-root","id":"mm-pic","text":"图形（更新）","note":"补充"}"#,
            &ctx, TeachingMode::MindmapStep,
        ).await;
        assert!(!kept.is_error, "{}", kept.content);
        assert_eq!(ctx.document.read().await.mindmap.root.children[0].image_url.as_deref(), Some("data:image/png;base64,AAAA"), "omitted imageUrl preserves existing picture");
        let bad = engine.execute_one_allowed(
            "tc-mm-image-bad", "mindmap_upsert_node",
            r#"{"parentId":"mm-root","id":"mm-pic","text":"x","imageUrl":"javascript:alert(1)"}"#,
            &ctx, TeachingMode::MindmapStep,
        ).await;
        assert!(bad.is_error);
        assert_eq!(ctx.document.read().await.mindmap.root.children[0].text, "图形（更新）");
        let cleared = engine.execute_one_allowed(
            "tc-mm-image-clear", "mindmap_upsert_node",
            r#"{"parentId":"mm-root","id":"mm-pic","text":"图形（更新）","imageUrl":null}"#,
            &ctx, TeachingMode::MindmapStep,
        ).await;
        assert!(!cleared.is_error, "{}", cleared.content);
        assert_eq!(ctx.document.read().await.mindmap.root.children[0].image_url, None);
        let _ = std::fs::remove_dir_all(tmp);
    }
}

#[cfg(test)]
pub(crate) use tests::test_ctx;

#[cfg(test)]
mod role_policy_tests {
    use super::*;
    use std::sync::atomic::Ordering;
    use std::collections::HashSet;

    fn names(mode: TeachingMode, role: ToolRole) -> HashSet<String> {
        ToolEngine::default()
            .schemas_for_role(mode, role)
            .into_iter()
            .map(|schema| schema.name)
            .collect()
    }

    fn assert_lacks(names: &HashSet<String>, forbidden: &[&str], role: &str) {
        for name in forbidden {
            assert!(!names.contains(*name), "{role} must not be offered forbidden tool {name}");
        }
    }

    #[test]
    fn every_role_gets_only_its_standardized_workflow_tools() {
        let teacher = names(TeachingMode::CanvasStep, ToolRole::Teacher);
        for required in ["delegate_teaching_task", "open_teaching_stage", "commit_step", "canvas_upsert_card"] {
            assert!(teacher.contains(required), "teacher needs {required}");
        }

        let producer = names(TeachingMode::CanvasStep, ToolRole::TeachingBranch);
        for required in [
            "canvas_upsert_card", "canvas_connect", "stage_read_canvas", "study_file_create",
            "run_python", "stage_point_and_say", "stage_focus_camera", "commit_step",
        ] {
            assert!(producer.contains(required), "teaching producer needs {required}");
        }
        assert_lacks(
            &producer,
            &[
                "delegate_teaching_task", "open_teaching_stage", "move_step", "delete_step",
                "handover_control", "ask_user", "swarm_dispatch",
            ],
            "teaching producer",
        );

        let followup = names(TeachingMode::CanvasStep, ToolRole::StepFollowup);
        for required in ["canvas_upsert_card", "canvas_connect", "stage_point_and_say", "exam_create_paper", "ask_user"] {
            assert!(followup.contains(required), "Step follow-up needs {required}");
        }
        assert_lacks(
            &followup,
            &["delegate_teaching_task", "commit_step", "move_step", "delete_step", "handover_control"],
            "Step follow-up",
        );

        let prefetch = names(TeachingMode::CanvasStep, ToolRole::Prefetch);
        for required in ["canvas_upsert_card", "canvas_connect", "stage_point_and_say", "commit_step"] {
            assert!(prefetch.contains(required), "shadow prefetch drafts with {required}");
        }
        assert_lacks(
            &prefetch,
            &[
                "run_command", "run_python", "web_search", "web_fetch", "swarm_dispatch", "ask_user",
                "delegate_teaching_task", "study_file_create", "study_file_select", "exam_create_paper",
                "notebook_update_overview", "schedule_study_task", "skill",
            ],
            "shadow prefetch",
        );

        let academic = names(TeachingMode::Concierge, ToolRole::ConciergeAcademic);
        for required in ["notebook_create_session", "notebook_resume_session", "schedule_study_task", "exam_create_paper", "notebook_update_overview"] {
            assert!(academic.contains(required), "academic concierge needs {required}");
        }
        assert_lacks(&academic, &["canvas_upsert_card", "commit_step", "run_python", "run_command"], "academic concierge");

        let system = names(TeachingMode::Concierge, ToolRole::ConciergeSystem);
        for required in ["notebook_update_overview", "schedule_study_task", "notebook_read_state", "read_pdf_pages"] {
            assert!(system.contains(required), "system concierge needs {required}");
        }
        assert_lacks(
            &system,
            &["notebook_create_session", "notebook_resume_session", "delete_study_schedule", "exam_create_paper", "ask_user", "web_search", "skill"],
            "system concierge",
        );

        let exam = names(TeachingMode::Concierge, ToolRole::ConciergeExam);
        for required in ["exam_create_paper", "notebook_read_state", "stage_read_exam", "read_study_file", "read_pdf_pages"] {
            assert!(exam.contains(required), "exam teacher needs {required}");
        }
        assert_lacks(
            &exam,
            &[
                "notebook_create_session", "notebook_resume_session", "notebook_update_overview",
                "schedule_study_task", "delete_study_schedule", "ask_user", "web_search", "web_fetch", "skill",
            ],
            "exam teacher",
        );
    }

    #[tokio::test]
    async fn hidden_role_tools_are_rejected_before_dispatch_even_from_concierge_or_branch() {
        let engine = ToolEngine::default();
        let tmp = std::env::temp_dir().join("jingjing-role-policy-b8");
        let _ = std::fs::create_dir_all(&tmp);
        let ctx = test_ctx(&tmp, false);
        for (tool, mode, role) in [
            ("delegate_teaching_task", TeachingMode::CanvasStep, ToolRole::StepFollowup),
            ("notebook_create_session", TeachingMode::Concierge, ToolRole::ConciergeExam),
            ("delete_study_schedule", TeachingMode::Concierge, ToolRole::ConciergeSystem),
            ("run_command", TeachingMode::CanvasStep, ToolRole::Prefetch),
            ("canvas_upsert_card", TeachingMode::Concierge, ToolRole::ConciergeAcademic),
        ] {
            let out = engine
                .execute_one_allowed_for_role("tc-role", tool, "{}", &ctx, mode, role)
                .await;
            assert!(out.is_error, "{role:?} must be denied {tool}");
            assert!(out.content.contains("TOOL_NOT_ALLOWED"), "{}", out.content);
            assert!(out.ui_effect.is_none(), "denied tool cannot mutate UI");
        }
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn model_authored_step_badges_are_rejected_without_any_mutation() {
        let engine = ToolEngine::default();
        let schema = engine
            .schemas_for_role(TeachingMode::CanvasStep, ToolRole::TeachingBranch)
            .into_iter()
            .find(|schema| schema.name == "canvas_upsert_card")
            .expect("canvas upsert is available to the paced producer");
        assert!(
            schema.parameters.get("properties").and_then(|p| p.get("stepBadge")).is_none(),
            "stepBadge must not be advertised as writable model metadata"
        );
        let tmp = std::env::temp_dir().join("jingjing-step-badge-readonly-b10");
        let _ = std::fs::remove_dir_all(&tmp);
        let _ = std::fs::create_dir_all(&tmp);
        let ctx = test_ctx(&tmp, false);
        let before = ctx.document.read().await.clone();
        for role in [ToolRole::Teacher, ToolRole::TeachingBranch] {
            for badge in [1, 2, 3] {
                let args = format!(
                    r#"{{"id":"forged-s{badge}","title":"伪造步骤卡","markdown":"正文","stepBadge":{badge}}}"#
                );
                let out = engine
                    .execute_one_allowed_for_role(
                        "tc-forged-badge",
                        "canvas_upsert_card",
                        &args,
                        &ctx,
                        TeachingMode::CanvasStep,
                        role,
                    )
                    .await;
                assert!(out.is_error, "role {role:?} must not mint S{badge}");
                assert!(out.content.contains("STEP_BADGE_READ_ONLY"), "{}", out.content);
                assert!(out.ui_effect.is_none());
                assert_eq!(ctx.cards_inserted_this_step.load(Ordering::SeqCst), 0);
                let after = ctx.document.read().await.clone();
                assert_eq!(after.cards.len(), before.cards.len());
                assert!(after.cards.iter().all(|card| card.id != format!("forged-s{badge}")));
            }
        }
        let _ = std::fs::remove_dir_all(tmp);
    }
}
