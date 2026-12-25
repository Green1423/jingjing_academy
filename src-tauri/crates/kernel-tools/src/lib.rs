#![recursion_limit = "512"]

mod args;
mod approval;
mod dispatch_ask_user;
mod dispatch_branches;
mod dispatch_canvas;
mod dispatch_exam;
mod dispatch_exec;
mod dispatch_flashcard;
mod dispatch_lab;
mod lab_store;
pub use lab_store::{lab_list, lab_read, lab_delete, validate_lab_id, Lab, LabManifest};
pub use dispatch_lab::{LabSession, LabTestGate, LabTestRequest, LabTestResult};
mod dispatch_mathboard;
mod dispatch_mathboard3d;
mod dispatch_notebook;
mod dispatch_read;
mod dispatch_schedule;
mod dispatch_slide;
mod slide_steps;
mod dispatch_stage;
pub use dispatch_stage::ensure_opened_stage_file;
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
pub use slide_steps::slide_deck_for_export;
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

/// Resolves only when the owning turn is cancelled. Without a token this
/// never resolves, so timeout-only waits preserve their existing behaviour.
pub(crate) async fn wait_for_turn_cancel(ctx: &StudyToolContext) {
    wait_for_cancel(ctx.cancel.as_ref()).await
}

pub(crate) async fn wait_for_cancel(
    token: Option<&tokio_util::sync::CancellationToken>,
) {
    match token {
        Some(token) => token.cancelled().await,
        None => std::future::pending::<()>().await,
    }
}

pub(crate) fn turn_cancelled_error(label: &str) -> ToolError {
    ToolError::ExecutionFailed(format!("{label}: 回合已取消"))
}

#[cfg(test)]
mod turn_cancel_tests {
    use super::*;
    use std::time::Duration;
    use tokio_util::sync::CancellationToken;

    #[tokio::test]
    async fn cancellation_future_never_resolves_without_a_turn_token() {
        let result = tokio::time::timeout(Duration::from_millis(20), wait_for_cancel(None)).await;
        assert!(result.is_err());
    }

    #[tokio::test]
    async fn cancellation_future_resolves_for_pre_cancelled_and_later_cancel() {
        let already = CancellationToken::new();
        already.cancel();
        assert!(tokio::time::timeout(Duration::from_millis(50), wait_for_cancel(Some(&already)))
            .await
            .is_ok());

        let later = CancellationToken::new();
        let canceller = later.clone();
        let task = tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(15)).await;
            canceller.cancel();
        });
        assert!(tokio::time::timeout(Duration::from_millis(250), wait_for_cancel(Some(&later)))
            .await
            .is_ok());
        task.await.expect("canceller task should finish");
    }

    #[test]
    fn cancelled_tool_error_is_explicit_and_non_retryable_reason_is_visible() {
        let message = turn_cancelled_error("APPROVAL_CANCELLED").to_string();
        assert!(message.contains("APPROVAL_CANCELLED"));
        assert!(message.contains("回合已取消"));
    }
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

impl ToolOutcome {
    fn mainline_error(tool_call_id: &str, name: &str, content: String) -> Self {
        Self {
            tool_call_id: tool_call_id.into(),
            tool_name: name.into(),
            content,
            is_error: true,
            concludes_turn: false,
            suppress_prefetch: false,
            lesson_completed: false,
            ui_effect: None,
        }
    }

    pub fn mainline_read_only(tool_call_id: &str, name: &str) -> Self {
        Self::mainline_error(tool_call_id, name, format!(
            "Error: MAINLINE_THREE_TIER_READ_ONLY — 主线已形成“主线—教学支线—Step 追问分支”三层结构，主线为只读协调层，禁止调用 `{name}` 编辑/新建学习文件或打开教学 Step。请在对应教学支线或其 Step 追问分支操作。"
        ))
    }

    pub fn mainline_teaching_read_only(tool_call_id: &str, name: &str) -> Self {
        Self::mainline_error(tool_call_id, name, format!(
            "Error: MAINLINE_TEACHING_STAGE_READ_ONLY — 主线已有支线，不能用 `{name}` 加载技能、打开或制作教学舞台。请引导用户进入对应支线，或用 delegate_teaching_task 委派新任务。"
        ))
    }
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
    #[serde(rename_all = "camelCase")]
    OpenLab { lab_id: String, title: String, reason: String },
    #[serde(rename_all = "camelCase")]
    LabUpdated { lab_id: String },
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
    pub lab: Option<LabSession>,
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
    /// Parent turn cancellation. Child agents inherit this token so stopping
    /// generation also stops all background workers.
    pub cancel: Option<tokio_util::sync::CancellationToken>,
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
    // A delegated task starts without a file. Only its general-chat phase
    // can choose a first stage. The producer role stays fixed after opening.
    fn permits_in_mode(self, mode: TeachingMode, name: &str) -> bool {
        mode.allowed_tools().contains(&name)
            && (self.permits(name)
                || (self == Self::TeachingBranch
                    && mode == TeachingMode::GeneralChat
                    && name == "open_teaching_stage"))
    }

    /// Central fail-closed role policy. A newly added tool is denied until it
    /// is explicitly granted here and remains additionally constrained by the
    /// active `TeachingMode::allowed_tools()`.
    fn permits(self, name: &str) -> bool {
        const ALL_TOOLS: &[&str] = &[
            "lab_upsert", "lab_patch", "lab_read", "lab_run_tests",
            "notebook_update_overview", "open_teaching_stage", "mathboard_read",
            "mathboard_upsert", "mathboard_remove", "mathboard_create_file",
            "mathboard_set_dimension", "mathboard3d_read", "mathboard3d_upsert",
            "mathboard3d_remove", "mathboard_complex_read", "mathboard_complex_upsert", "mathboard_complex_remove", "canvas_upsert_card",
            "markdown_note_upsert", "canvas_insert_math_image", "canvas_connect",
            "mindmap_upsert_node", "mindmap_move_node", "mindmap_delete_node",
            "slide_create_deck", "slide_prepare_steps", "slide_upsert_block", "slide_set_frame_animations", "slide_update_frame", "slide_remove_block",
            "stage_point_and_say", "stage_trace_path", "stage_focus_camera",
            "commit_step", "move_step", "delete_step", "stage_read_steps",
            "study_file_create", "study_file_select", "handover_control", "skill",
            "web_search", "web_fetch", "read_study_file", "read_pdf_pages",
            "run_python", "run_command", "ask_user", "exam_create_paper",
            "exam_grade_submission", "flashcard_create_deck", "flashcard_upsert_card",
            "delegate_teaching_task", "notebook_create_session", "notebook_resume_session",
            "schedule_study_task", "list_study_schedules", "delete_study_schedule",
            "stage_read_canvas", "stage_read_mindmap", "stage_read_slides",
            "stage_read_exam", "stage_read_flashcards", "notebook_read_state", "swarm_dispatch",
        ];
        match self {
            Self::Teacher => ALL_TOOLS.contains(&name),
            // Teaching branches author teaching content only. This is an
            // explicit allowlist (never "everything except a blacklist"), so a
            // future host/network tool cannot silently leak to a branch.
            Self::TeachingBranch => matches!(
                name,
                "notebook_read_state"
                    | "lab_upsert" | "lab_patch" | "lab_read" | "lab_run_tests"
                    | "mathboard_read" | "mathboard_upsert" | "mathboard_remove"
                    | "mathboard_create_file" | "mathboard_set_dimension"
                    | "mathboard3d_read" | "mathboard3d_upsert" | "mathboard3d_remove"
                    | "mathboard_complex_read" | "mathboard_complex_upsert" | "mathboard_complex_remove"
                    | "canvas_upsert_card" | "markdown_note_upsert"
                    | "canvas_insert_math_image" | "canvas_connect"
                    | "mindmap_upsert_node" | "mindmap_move_node" | "mindmap_delete_node"
                    | "slide_create_deck" | "slide_prepare_steps" | "slide_upsert_block" | "slide_set_frame_animations" | "slide_update_frame" | "slide_remove_block"
                    | "stage_point_and_say" | "stage_trace_path" | "stage_focus_camera"
                    | "commit_step" | "stage_read_steps"
                    | "study_file_create" | "study_file_select" | "skill"
                    | "web_search" | "read_study_file" | "read_pdf_pages"
                    | "exam_create_paper" | "flashcard_create_deck" | "flashcard_upsert_card"
                    | "stage_read_canvas" | "stage_read_mindmap" | "stage_read_slides"
                    | "stage_read_exam" | "stage_read_flashcards" | "list_study_schedules"
            ),
            // A follow-up is local Q&A/collaboration. It never receives host
            // execution, network fetch, swarm or global schedule/overview tools.
            Self::StepFollowup => matches!(
                name,
                "mathboard_read" | "mathboard_upsert" | "mathboard_remove"
                    | "mathboard_create_file" | "mathboard_set_dimension"
                    | "mathboard3d_read" | "mathboard3d_upsert" | "mathboard3d_remove"
                    | "mathboard_complex_read" | "mathboard_complex_upsert" | "mathboard_complex_remove"
                    | "canvas_upsert_card" | "markdown_note_upsert"
                    | "canvas_insert_math_image" | "canvas_connect"
                    | "mindmap_upsert_node" | "mindmap_move_node" | "mindmap_delete_node"
                    | "slide_upsert_block" | "slide_set_frame_animations" | "slide_update_frame" | "slide_remove_block"
                    | "stage_point_and_say" | "stage_trace_path" | "stage_focus_camera"
                    | "stage_read_steps" | "study_file_create" | "study_file_select"
                    | "web_search" | "read_study_file" | "read_pdf_pages"
                    | "ask_user" | "exam_create_paper" | "exam_grade_submission"
                    | "flashcard_create_deck" | "flashcard_upsert_card"
                    | "stage_read_canvas" | "stage_read_mindmap" | "stage_read_slides"
                    | "stage_read_exam" | "stage_read_flashcards" | "notebook_read_state"
                    | "skill"
            ),
            // Shadow prefetch only authors a private draft step and reads context.
            Self::Prefetch => matches!(
                name,
                "mathboard_read" | "mathboard_upsert" | "mathboard_remove"
                    | "mathboard_set_dimension" | "mathboard3d_read" | "mathboard3d_upsert" | "mathboard3d_remove"
                    | "mathboard_complex_read" | "mathboard_complex_upsert" | "mathboard_complex_remove"
                    | "canvas_upsert_card" | "markdown_note_upsert"
                    | "canvas_insert_math_image" | "canvas_connect"
                    | "mindmap_upsert_node" | "mindmap_move_node" | "mindmap_delete_node"
                    | "slide_upsert_block" | "slide_set_frame_animations" | "slide_update_frame" | "slide_remove_block"
                    | "stage_point_and_say" | "stage_trace_path" | "stage_focus_camera"
                    | "commit_step" | "move_step" | "delete_step" | "stage_read_steps"
                    | "read_study_file" | "read_pdf_pages"
                    | "flashcard_create_deck" | "flashcard_upsert_card"
                    | "stage_read_canvas" | "stage_read_mindmap" | "stage_read_slides"
                    | "stage_read_exam" | "stage_read_flashcards" | "notebook_read_state"
            ),
            Self::ConciergeAcademic => matches!(
                name,
                "notebook_update_overview" | "notebook_read_state" | "stage_read_canvas"
                    | "stage_read_mindmap" | "stage_read_slides" | "stage_read_exam"
                    | "stage_read_flashcards" | "notebook_create_session"
                    | "notebook_resume_session" | "schedule_study_task"
                    | "list_study_schedules" | "delete_study_schedule"
                    | "exam_create_paper" | "read_study_file" | "read_pdf_pages"
                    | "web_search" | "web_fetch" | "ask_user" | "skill"
            ),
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
        self.schemas()
            .into_iter()
            .filter(|s| role.permits_in_mode(mode, &s.name))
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
        if !ctx.origin_is_branch && (name == "skill" || mainline_file_or_step_tool(name)) {
            let doc = ctx.document.read().await;
            let sid = doc.active_session_id.as_deref();
            if name != "skill" && mainline_three_tier_file_lock(&doc, sid) {
                return ToolOutcome::mainline_read_only(tool_call_id, name);
            }
            // Delegation creates the child in the UI, outside this turn's snapshot.
            if mainline_teaching_tool(name)
                && (ctx.teaching_branches_this_turn.load(std::sync::atomic::Ordering::SeqCst) > 0
                    || mainline_has_branches(&doc, sid))
            {
                return ToolOutcome::mainline_teaching_read_only(tool_call_id, name);
            }
        }
        self.execute_dispatch(tool_call_id, name, raw_args, ctx).await
    }

    async fn execute_dispatch(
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
        if !role.permits_in_mode(mode, name) {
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
        // The concierge has its own conversation, independent of the classroom
        // selected in the notebook. Its role and mode have already been checked.
        if role == ToolRole::ConciergeAcademic && name == "skill" {
            return self.execute_dispatch(tool_call_id, name, raw_args, ctx).await;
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
            "lab_upsert" | "lab_patch" | "lab_read" | "lab_run_tests" => dispatch_lab::dispatch(name, args, ctx).await,
            "open_teaching_stage" => dispatch_stage::open_teaching_stage(args, ctx).await,
            "study_file_select" => dispatch_stage::study_file_select(args, ctx).await,
            "study_file_create" => dispatch_stage::study_file_create(args, ctx).await,
            "canvas_upsert_card" => dispatch_canvas::upsert_card(args, ctx).await,
            "canvas_insert_math_image" => dispatch_canvas::insert_math_image(args, ctx).await,
            "markdown_note_upsert" => dispatch_canvas::markdown_note_upsert(args, ctx).await,
            "mathboard_read" => dispatch_mathboard::mathboard_read(args, ctx).await,
            "mathboard_upsert" => dispatch_mathboard::mathboard_upsert(args, ctx).await,
            "mathboard_remove" => dispatch_mathboard::mathboard_remove(args, ctx).await,
            "mathboard_create_file" => dispatch_mathboard3d::mathboard_create_file(args, ctx).await,
            "mathboard_set_dimension" => dispatch_mathboard3d::mathboard_set_dimension(args, ctx).await,
            "mathboard3d_read" => dispatch_mathboard3d::mathboard3d_read(args, ctx).await,
            "mathboard_complex_read" => dispatch_mathboard3d::mathboard_complex_read(args, ctx).await,
            "mathboard3d_upsert" => dispatch_mathboard3d::mathboard3d_upsert(args, ctx).await,
            "mathboard_complex_upsert" => dispatch_mathboard3d::mathboard_complex_upsert(args, ctx).await,
            "mathboard3d_remove" => dispatch_mathboard3d::mathboard3d_remove(args, ctx).await,
            "mathboard_complex_remove" => dispatch_mathboard3d::mathboard_complex_remove(args, ctx).await,
            "canvas_connect" => dispatch_canvas::connect(args, ctx).await,
    "mindmap_upsert_node" => dispatch_canvas::upsert_mindmap_node(args, ctx).await,
    "mindmap_move_node" => dispatch_canvas::move_mindmap_node(args, ctx).await,
    "mindmap_delete_node" => dispatch_canvas::delete_mindmap_node(args, ctx).await,
            "slide_create_deck" => dispatch_slide::create_deck(args, ctx).await,
            "slide_prepare_steps" => dispatch_slide::prepare_steps(args, ctx).await,
            "slide_upsert_block" => dispatch_slide::upsert_block(args, ctx).await,
            "slide_update_frame" => dispatch_slide::update_frame(args, ctx).await,
            "slide_remove_block" => dispatch_slide::remove_block(args, ctx).await,
            "slide_set_frame_animations" => dispatch_slide::set_frame_animations(args, ctx).await,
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

fn branch_parent_id(session: &kernel_vault::StudySession) -> Option<&str> {
    session.view_state.as_ref()?.get("branchParentSessionId")?.as_str().filter(|id| !id.is_empty())
}

fn branch_kind(session: &kernel_vault::StudySession) -> &str {
    session.view_state.as_ref().and_then(|state| state.get("branchKind")).and_then(|v| v.as_str())
        .unwrap_or("step-followup")
}

/// Once mainline→teaching-task→Step-followup exists, the mainline classroom is
/// a coordinator/read-only overview. Branch sessions keep their own tools.
pub fn mainline_three_tier_file_lock(doc: &kernel_vault::CanvasDocument, session_id: Option<&str>) -> bool {
    let Some(mainline_id) = session_id else { return false };
    let Some(mainline) = doc.sessions.iter().find(|session| session.id == mainline_id) else { return false };
    if branch_parent_id(mainline).is_some() { return false; }
    doc.sessions.iter().any(|branch| {
        branch_kind(branch) == "teaching-task"
            && branch_parent_id(branch) == Some(mainline_id)
            && doc.sessions.iter().any(|step| {
                branch_parent_id(step) == Some(branch.id.as_str())
                    && branch_kind(step) == "step-followup"
            })
    })
}

/// A mainline becomes a coordination surface as soon as it has any direct
/// branch. This is intentionally broader than the three-tier file lock, which
/// protects only the deeper mainline → teaching-task → Step-followup tree.
pub fn mainline_has_branches(doc: &kernel_vault::CanvasDocument, session_id: Option<&str>) -> bool {
    let Some(mainline_id) = session_id else { return false };
    let Some(mainline) = doc.sessions.iter().find(|session| session.id == mainline_id) else { return false };
    if branch_parent_id(mainline).is_some() { return false; }
    doc.sessions.iter().any(|branch| branch_parent_id(branch) == Some(mainline_id))
}

/// Independent labs have no teaching stage and retain their three-tier lock.
pub fn mainline_teaching_tool(name: &str) -> bool {
    name == "skill" || (mainline_file_or_step_tool(name) && !name.starts_with("lab_"))
}

pub fn mainline_file_or_step_tool(name: &str) -> bool {
    matches!(
        name,
        "lab_upsert" | "lab_patch" | "lab_run_tests"
            | "open_teaching_stage" | "study_file_create" | "study_file_select" | "markdown_note_upsert"
            | "canvas_upsert_card" | "canvas_insert_math_image" | "canvas_connect"
            | "mathboard_upsert" | "mathboard_remove" | "mathboard_create_file"
            | "mathboard_set_dimension" | "mathboard3d_upsert" | "mathboard3d_remove"
            | "mathboard_complex_upsert" | "mathboard_complex_remove"
            | "mindmap_upsert_node" | "mindmap_move_node" | "mindmap_delete_node"
            | "slide_create_deck" | "slide_prepare_steps" | "slide_upsert_block" | "slide_set_frame_animations" | "slide_update_frame" | "slide_remove_block"
            | "flashcard_create_deck" | "flashcard_upsert_card"
            | "stage_point_and_say" | "stage_trace_path" | "stage_focus_camera"
            | "commit_step" | "move_step" | "delete_step" | "handover_control"
    )
}

#[cfg(test)]
mod tests;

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
    fn role_policy_is_fail_closed_and_followup_cannot_run_global_side_effects() {
        for role in [
            ToolRole::Teacher,
            ToolRole::TeachingBranch,
            ToolRole::StepFollowup,
            ToolRole::Prefetch,
            ToolRole::ConciergeAcademic,
            ToolRole::ConciergeSystem,
            ToolRole::ConciergeExam,
        ] {
            assert!(!role.permits("future_unregistered_tool"), "{role:?} must deny unknown tools");
            assert!(!role.permits(""), "{role:?} must deny empty tool name");
        }
        for denied in [
            "run_command", "run_python", "swarm_dispatch", "web_fetch",
            "schedule_study_task", "delete_study_schedule", "notebook_update_overview",
            "notebook_create_session", "notebook_resume_session", "delegate_teaching_task",
            "commit_step", "handover_control",
        ] {
            assert!(!ToolRole::StepFollowup.permits(denied), "followup must deny {denied}");
        }
        for denied in ["schedule_study_task", "delete_study_schedule", "notebook_update_overview"] {
            assert!(!ToolRole::TeachingBranch.permits(denied), "teaching branch must deny {denied}");
        }
        for denied in ["handover_control", "schedule_study_task", "notebook_create_session", "web_search", "run_command"] {
            assert!(!ToolRole::Prefetch.permits(denied), "prefetch must deny {denied}");
        }
        assert!(ToolRole::Teacher.permits("canvas_upsert_card"));
        assert!(ToolRole::Teacher.permits("run_command"));
        assert!(ToolRole::ConciergeAcademic.permits("exam_create_paper"));
        assert!(ToolRole::StepFollowup.permits("canvas_upsert_card"));
    }

    #[test]
    fn every_role_gets_only_its_standardized_workflow_tools() {
        let teacher = names(TeachingMode::CanvasStep, ToolRole::Teacher);
        for required in ["delegate_teaching_task", "open_teaching_stage", "commit_step", "canvas_upsert_card"] {
            assert!(teacher.contains(required), "teacher needs {required}");
        }

        let initial = names(TeachingMode::GeneralChat, ToolRole::TeachingBranch);
        for required in ["open_teaching_stage", "lab_upsert", "lab_run_tests"] {
            assert!(initial.contains(required));
        }
        assert_lacks(&initial, &["delegate_teaching_task", "commit_step", "canvas_upsert_card"], "initial task");
        let producer = names(TeachingMode::CanvasStep, ToolRole::TeachingBranch);
        for required in [
            "canvas_upsert_card", "canvas_connect", "stage_read_canvas", "study_file_create",
            "stage_point_and_say", "stage_focus_camera", "commit_step",
        ] {
            assert!(producer.contains(required), "teaching producer needs {required}");
        }
        assert_lacks(
            &producer,
            &[
                "delegate_teaching_task", "open_teaching_stage", "move_step", "delete_step",
                "handover_control", "ask_user", "swarm_dispatch", "run_command", "run_python",
                "web_fetch", "exam_grade_submission",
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
            ("open_teaching_stage", TeachingMode::CanvasStep, ToolRole::TeachingBranch),
            ("open_teaching_stage", TeachingMode::GeneralChat, ToolRole::StepFollowup),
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
