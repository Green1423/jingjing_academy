mod args;
mod approval;
mod dispatch_ask_user;
mod dispatch_canvas;
mod dispatch_exam;
mod dispatch_exec;
mod dispatch_flashcard;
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
use std::sync::Arc;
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
    /// True for speculative 1-step prefetch runs: side-effecting tools (shell,
    /// Python, network, swarm) must never execute for real in a shadow run.
    pub prefetch: bool,
}

pub struct ToolEngine {
    max_inline_chars: usize,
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
        let allowed = mode.allowed_tools();
        self.schemas()
            .into_iter()
            .filter(|s| allowed.contains(&s.name.as_str()))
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
        if !mode.allowed_tools().contains(&name) {
            return ToolOutcome {
                tool_call_id: tool_call_id.into(),
                tool_name: name.into(),
                content: format!(
                    "Error: TOOL_NOT_ALLOWED — 工具 `{name}` 不在当前教学模式 {mode:?} 允许的工具集中，已拒绝执行。"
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
            "canvas_upsert_card" => dispatch_canvas::upsert_card(args, ctx).await,
            "canvas_connect" => dispatch_canvas::connect(args, ctx).await,
            "mindmap_upsert_node" => dispatch_canvas::upsert_mindmap_node(args, ctx).await,
            "slide_create_deck" => dispatch_slide::create_deck(args, ctx).await,
            "slide_upsert_block" => dispatch_slide::upsert_block(args, ctx).await,
            "stage_point_and_say" => dispatch_stage::stage_point_and_say(args, ctx).await,
            "stage_trace_path" => dispatch_stage::stage_trace_path(args, ctx).await,
            "stage_focus_camera" => dispatch_stage::stage_focus_camera(args, ctx).await,
            "commit_step" => dispatch_stage::commit_step(args, ctx).await,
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

    fn test_ctx(tmp: &std::path::Path, prefetch: bool) -> StudyToolContext {
        let vault = VaultStore::new(tmp.join("vault")).unwrap();
        let doc = vault.create_notebook("工具权限测试").unwrap();
        StudyToolContext {
            document: Arc::new(RwLock::new(doc)),
            skills: Arc::new(RwLock::new(SkillRegistry::new(None, vec![], None))),
            current_focus: Arc::new(RwLock::new(FocusState {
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
            prefetch,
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
        assert!(!slide.contains(&"mindmap_upsert_node".to_string()));

        let paper: Vec<String> = reg
            .schemas_for_mode(TeachingMode::PaperReading)
            .into_iter()
            .map(|s| s.name)
            .collect();
        assert!(paper.contains(&"web_search".to_string()));
        assert!(paper.contains(&"web_fetch".to_string()));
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
            prefetch: false,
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

        match outcome.ui_effect {
            Some(StudyUiEffect::StepCommitted { snapshot }) => {
                assert!(snapshot.is_final);
                assert_eq!(snapshot.next_suggestions.len(), 2);
            }
            other => panic!("expected StepCommitted effect, got {other:?}"),
        }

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
            prefetch: false,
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
            prefetch: false,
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
        assert_eq!(f1.blocks.len(), 3);
        // Strictly preserve AI's exact coordinates (no auto-layout mutation)
        assert_eq!(f1.blocks[1].x, 72.0);
        assert_eq!(f1.blocks[1].y, 200.0);
        assert_eq!(f1.blocks[2].x, 980.0);
        assert_eq!(f1.blocks[2].width, 868.0);
        let _ = std::fs::remove_dir_all(tmp);
    }
}
