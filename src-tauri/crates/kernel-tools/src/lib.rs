mod schemas;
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

use chrono::{Duration, Utc};
use kernel_auth::CredentialManager;
use kernel_llm::types::ToolSchema;
use kernel_llm::LlmRegistry;
use kernel_skills::SkillRegistry;
use kernel_vault::*;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use thiserror::Error;
use tokio::sync::{mpsc, RwLock};
use uuid::Uuid;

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

/// Shared fail-closed approval flow used by every side-effecting tool
/// (`run_command`, `run_python`, `web_search`, `web_fetch`). Evaluates the label
/// through the active permission preset, asks the learner when required, honors
/// session-scoped grants, and records an audit line. Does not run anything.
async fn require_tool_approval(
    ctx: &StudyToolContext,
    command_label: &str,
    cwd: &Path,
) -> Result<(), ToolError> {
    let verdict = ctx
        .approval_gate
        .evaluate(command_label, cwd, &ctx.workspace_root)
        .await;

    match verdict {
        CommandVerdict::Allow => {
            ctx.approval_gate
                .record_audit(command_label, cwd, "auto-allow", None);
        }
        CommandVerdict::Deny { reason, matched_rule } => {
            ctx.approval_gate
                .record_audit(command_label, cwd, &format!("deny:{matched_rule}"), None);
            return Err(ToolError::ExecutionFailed(format!(
                "PERMISSION_DENIED ({matched_rule}): {reason}"
            )));
        }
        CommandVerdict::RequireApproval {
            risk,
            reason,
            matched_rule,
            prefix_key,
        } => {
            let Some(ref tx) = ctx.approval_tx else {
                // Fail closed when no interactive answerer is mounted (per dsh-user-approval)
                ctx.approval_gate.record_audit(
                    command_label,
                    cwd,
                    "unavailable-fail-closed",
                    None,
                );
                return Err(ToolError::ExecutionFailed(
                    "APPROVAL_UNAVAILABLE: 当前环境没有可用的审批通道，已按 fail-closed 原则拒绝执行。".into(),
                ));
            };
            let request_id = format!("apr-{}", &Uuid::new_v4().to_string()[..8]);
            let rx = ctx
                .approval_gate
                .register_pending(request_id.clone(), prefix_key.clone())
                .await;
            let req = CommandApprovalRequest {
                request_id: request_id.clone(),
                command: command_label.to_string(),
                cwd: cwd.to_string_lossy().into_owned(),
                risk,
                reason: reason.clone(),
                matched_rule: matched_rule.clone(),
                prefix_key,
                preset: ctx.approval_gate.preset().await,
            };
            if tx.send(req).await.is_err() {
                ctx.approval_gate.remove_pending(&request_id).await;
                return Err(ToolError::ExecutionFailed(
                    "APPROVAL_UNAVAILABLE: 审批通道已关闭，拒绝执行。".into(),
                ));
            }

            let decision = match tokio::time::timeout(
                std::time::Duration::from_secs(120),
                rx,
            )
            .await
            {
                Ok(Ok(dec)) => dec,
                _ => {
                    ctx.approval_gate.remove_pending(&request_id).await;
                    ctx.approval_gate
                        .record_audit(command_label, cwd, "approval-timeout", None);
                    return Err(ToolError::ExecutionFailed(
                        "APPROVAL_TIMEOUT: 等待用户审批超时，已按安全策略拒绝执行。".into(),
                    ));
                }
            };

            match decision {
                ApprovalDecision::AllowedOnce => {
                    ctx.approval_gate
                        .record_audit(command_label, cwd, "approved-once", None);
                }
                ApprovalDecision::AllowedSession => {
                    ctx.approval_gate
                        .record_audit(command_label, cwd, "approved-session", None);
                }
                ApprovalDecision::Rejected { reason: note } => {
                    ctx.approval_gate
                        .record_audit(command_label, cwd, "user-rejected", None);
                    let extra = note
                        .as_deref()
                        .filter(|s| !s.trim().is_empty())
                        .map(|s| format!("（用户说明：{s}）"))
                        .unwrap_or_default();
                    return Err(ToolError::ExecutionFailed(format!(
                        "USER_REJECTED: 用户拒绝了该操作的执行{extra}。请不要绕过限制，改用其他方式回答。"
                    )));
                }
            }
        }
    }
    Ok(())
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
            "notebook_update_overview" => {
                let mut doc = ctx.document.write().await;
                if let Some(new_title) = args.get("title").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) {
                    doc.title = new_title.to_string();
                }
                if let Some(arr) = args.get("topics").and_then(|v| v.as_array()) {
                    let mut parsed = Vec::new();
                    for (idx, item) in arr.iter().enumerate() {
                        let Some(title) = item.get("title").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) else {
                            continue;
                        };
                        let id = item
                            .get("id")
                            .and_then(|v| v.as_str())
                            .map(String::from)
                            .unwrap_or_else(|| format!("topic-{}", idx + 1));
                        let total = item.get("total").and_then(|v| v.as_u64()).unwrap_or(3).max(1) as u32;
                        let completed = item.get("completed").and_then(|v| v.as_u64()).unwrap_or(0).min(total as u64) as u32;
                        let status = item
                            .get("status")
                            .and_then(|v| v.as_str())
                            .filter(|s| matches!(*s, "strong" | "needs-work" | "not-started"))
                            .unwrap_or("not-started")
                            .to_string();
                        parsed.push(TopicProgress {
                            id,
                            title: title.to_string(),
                            completed,
                            total,
                            status,
                        });
                    }
                    doc.topics = parsed;
                }
                if let Some(arr) = args.get("focusLessons").and_then(|v| v.as_array()) {
                    let mut parsed = Vec::new();
                    for (idx, item) in arr.iter().enumerate() {
                        let Some(title) = item.get("title").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) else {
                            continue;
                        };
                        let category = item
                            .get("category")
                            .and_then(|v| v.as_str())
                            .map(str::trim)
                            .filter(|s| !s.is_empty())
                            .unwrap_or(doc.title.as_str())
                            .to_string();
                        let prompt = item
                            .get("prompt")
                            .and_then(|v| v.as_str())
                            .map(str::trim)
                            .filter(|s| !s.is_empty())
                            .map(String::from)
                            .unwrap_or_else(|| format!("请围绕「{title}」带我一步步学习。"));
                        let id = item
                            .get("id")
                            .and_then(|v| v.as_str())
                            .map(String::from)
                            .unwrap_or_else(|| format!("lesson-{}", idx + 1));
                        parsed.push(FocusLesson {
                            id,
                            category,
                            title: title.to_string(),
                            prompt,
                        });
                    }
                    doc.focus_lessons = parsed;
                }
                doc.revision += 1;
                let snapshot_doc = doc.clone();
                Ok(DispatchOutput::step(
                    format!(
                        "已更新笔记本首页（进度模块 {} 项，重点课程 {} 门）",
                        snapshot_doc.topics.len(),
                        snapshot_doc.focus_lessons.len()
                    ),
                    Some(StudyUiEffect::CanvasMutated {
                        document: snapshot_doc,
                        focus_target_id: None,
                    }),
                ))
            }
            "open_teaching_stage" => {
                let stage_str = req_str(args, "stage")?;
                let reason = req_str(args, "reason")?;
                let title = args
                    .get("title")
                    .and_then(|v| v.as_str())
                    .unwrap_or("互动讲解舞台")
                    .to_string();
                let stage = match stage_str.as_str() {
                    "mindmap" => StageKind::Mindmap,
                    "slide" => StageKind::Slide,
                    "exam" => StageKind::Exam,
                    "flashcard" => StageKind::Flashcard,
                    _ => StageKind::Canvas,
                };
                let next_hint = match stage {
                    StageKind::Slide => "请先调用 slide_create_deck 一次性完成整套多页高质感 PPT，再从第 1 页起逐块深度讲解并 commit_step。",
                    StageKind::Exam => "请调用 exam_create_paper 一次性出好完整互动试卷，随后交由学习者作答。",
                    StageKind::Flashcard => "请调用 flashcard_create_deck 一次性生成完整知识小卡组（含音标、SVG配图、干扰项与复习计划）。",
                    _ => "现在请严格只新建 1 张核心卡片（或 1~2 个导图节点），调用 stage_point_and_say 输出 120~260 字充实纯讲解口播，最后调用 commit_step。",
                };
                Ok(DispatchOutput::step(
                    format!("已为用户拉起单一讲解板块：{stage_str}（{title}）。{next_hint}"),
                    Some(StudyUiEffect::OpenStage {
                        stage,
                        title,
                        reason,
                    }),
                ))
            }
            "canvas_upsert_card" => {
                let id = req_str(args, "id")?;
                let title = req_str(args, "title")?;
                let markdown = req_str(args, "markdown")?;
                let kind = match args.get("kind").and_then(|v| v.as_str()).unwrap_or("note") {
                    "clip" => CardKind::Clip,
                    "mindmap" => CardKind::Mindmap,
                    "slide-stage" => CardKind::SlideStage,
                    "live" => CardKind::Live,
                    "text" => CardKind::Text,
                    "image" => CardKind::Image,
                    _ => CardKind::Note,
                };
                let step_badge = args
                    .get("stepBadge")
                    .and_then(|v| v.as_u64())
                    .map(|n| n as u32);

                let mut doc = ctx.document.write().await;
                let is_brand_new = !doc.cards.iter().any(|c| c.id == id);
                if is_brand_new {
                    let inserted_so_far = ctx.cards_inserted_this_step.load(Ordering::SeqCst);
                    if inserted_so_far >= 1 {
                        return Ok(DispatchOutput::step(
                            "【单步节奏护栏】本步已经新建过 1 张画布卡片，严禁在同一 Step 内一次插入多张卡片！请立即调用 `stage_point_and_say` 对刚才这张卡片做 120~260 字的深度纯教学讲解（不要写元话语），然后调用 `commit_step` 把控制权交给用户；下一张卡片留到下一个 Step 再画。",
                            None,
                        ));
                    }
                    ctx.cards_inserted_this_step.fetch_add(1, Ordering::SeqCst);
                }
                let count = doc.cards.len();
                let default_x = 120.0 + ((count % 2) as f64) * 460.0;
                let default_y = 80.0 + ((count / 2) as f64) * 280.0;
                let x = args.get("x").and_then(|v| v.as_f64()).unwrap_or(default_x);
                let y = args.get("y").and_then(|v| v.as_f64()).unwrap_or(default_y);

                if let Some(existing) = doc.cards.iter_mut().find(|c| c.id == id) {
                    existing.title = title.clone();
                    existing.markdown = markdown;
                    existing.kind = kind;
                    existing.revealed = true;
                    existing.locked_preview = false;
                    if step_badge.is_some() {
                        existing.step_badge = step_badge;
                    }
                } else {
                    doc.cards.push(CanvasCard {
                        id: id.clone(),
                        kind,
                        title: title.clone(),
                        x,
                        y,
                        width: 390.0,
                        height: 220.0,
                        markdown,
                        digestion: DigestionState::AiDraft,
                        source_anchor: None,
                        step_badge,
                        revealed: true,
                        locked_preview: false,
                        ref_doc_id: None,
                    });
                }
                doc.revision += 1;
                let snapshot_doc = doc.clone();
                ctx.current_focus.write().await.target_card_id = Some(id.clone());
                Ok(DispatchOutput::step(
                    format!("已更新画布卡片 `{id}` ({title})"),
                    Some(StudyUiEffect::CanvasMutated {
                        document: snapshot_doc,
                        focus_target_id: Some(id),
                    }),
                ))
            }
            "canvas_connect" => {
                let source = req_str(args, "source")?;
                let target = req_str(args, "target")?;
                let id = args
                    .get("id")
                    .and_then(|v| v.as_str())
                    .map(String::from)
                    .unwrap_or_else(|| format!("edge-{source}-{target}"));
                let label = args.get("label").and_then(|v| v.as_str()).map(String::from);
                let highlighted = args
                    .get("highlighted")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(true);

                let mut doc = ctx.document.write().await;
                if let Some(e) = doc.edges.iter_mut().find(|e| e.id == id) {
                    e.label = label;
                    e.highlighted = highlighted;
                    e.animated = highlighted;
                } else {
                    doc.edges.push(CanvasEdge {
                        id: id.clone(),
                        source,
                        target,
                        label,
                        highlighted,
                        animated: highlighted,
                    });
                }
                doc.revision += 1;
                let snapshot_doc = doc.clone();
                Ok(DispatchOutput::step(
                    format!("已连接推演路径 `{id}`"),
                    Some(StudyUiEffect::CanvasMutated {
                        document: snapshot_doc,
                        focus_target_id: None,
                    }),
                ))
            }
            "mindmap_upsert_node" => {
                let parent_id = req_str(args, "parentId")?;
                let id = req_str(args, "id")?;
                let text = req_str(args, "text")?;
                let note = args.get("note").and_then(|v| v.as_str()).map(String::from);

                let mut doc = ctx.document.write().await;
                let exists = mindmap_contains_id(&doc.mindmap.root, &id);
                if !exists {
                    let inserted_so_far = ctx.nodes_inserted_this_step.load(Ordering::SeqCst);
                    if inserted_so_far >= 2 {
                        return Ok(DispatchOutput::step(
                            "【单步节奏护栏】本步已新增 2 个思维导图节点。请先调用 `stage_point_and_say` 对刚展开的节点进行充实讲解，再调用 `commit_step` 暂停，剩余节点留到下一步展开。",
                            None,
                        ));
                    }
                    ctx.nodes_inserted_this_step.fetch_add(1, Ordering::SeqCst);
                }
                let inserted = upsert_mindmap_recursive(
                    &mut doc.mindmap.root,
                    &parent_id,
                    MindmapNode {
                        id: id.clone(),
                        text: text.clone(),
                        note,
                        mastery: Some(DigestionState::AiDraft),
                        collapsed: false,
                        image_url: None,
                        children: vec![],
                    },
                );
                if !inserted {
                    // Fallback attach to root
                    doc.mindmap.root.children.push(MindmapNode {
                        id: id.clone(),
                        text: text.clone(),
                        note: None,
                        mastery: Some(DigestionState::AiDraft),
                        collapsed: false,
                        image_url: None,
                        children: vec![],
                    });
                }
                doc.revision += 1;
                let snapshot_doc = doc.clone();
                ctx.current_focus.write().await.target_card_id = Some(id.clone());
                Ok(DispatchOutput::step(
                    format!("已更新导图节点 `{id}`: {text}"),
                    Some(StudyUiEffect::CanvasMutated {
                        document: snapshot_doc,
                        focus_target_id: Some(id),
                    }),
                ))
            }
            "slide_create_deck" => {
                let deck_title = req_str(args, "title")?;
                let raw_frames = args
                    .get("frames")
                    .and_then(|v| v.as_array())
                    .filter(|arr| !arr.is_empty())
                    .ok_or_else(|| {
                        ToolError::InvalidArgs("`frames` must be a non-empty array of slides".into())
                    })?;

                let mut frames = Vec::with_capacity(raw_frames.len());
                let mut summary_lines = Vec::new();
                let mut first_block_id: Option<String> = None;

                for (fi, rf) in raw_frames.iter().enumerate() {
                    let frame_id = rf
                        .get("id")
                        .and_then(|v| v.as_str())
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(String::from)
                        .unwrap_or_else(|| format!("frame-{}", fi + 1));
                    let frame_title = rf
                        .get("title")
                        .and_then(|v| v.as_str())
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(String::from)
                        .unwrap_or_else(|| format!("第 {} 页", fi + 1));

                    let raw_blocks = rf
                        .get("blocks")
                        .and_then(|v| v.as_array())
                        .cloned()
                        .unwrap_or_default();

                    let mut blocks = Vec::with_capacity(raw_blocks.len());
                    let mut block_ids = Vec::with_capacity(raw_blocks.len());
                    for (bi, rb) in raw_blocks.iter().enumerate() {
                        let block_id = rb
                            .get("id")
                            .or_else(|| rb.get("blockId"))
                            .and_then(|v| v.as_str())
                            .map(str::trim)
                            .filter(|s| !s.is_empty())
                            .map(String::from)
                            .unwrap_or_else(|| format!("f{}-b{}", fi + 1, bi + 1));
                        let kind = rb
                            .get("kind")
                            .and_then(|v| v.as_str())
                            .unwrap_or("text");
                        let x = rb.get("x").and_then(|v| v.as_f64()).unwrap_or(72.0);
                        let y = rb.get("y").and_then(|v| v.as_f64()).unwrap_or(180.0);
                        let width = rb.get("width").and_then(|v| v.as_f64()).unwrap_or(840.0).max(160.0);
                        let height = rb.get("height").and_then(|v| v.as_f64()).unwrap_or(320.0).max(80.0);
                        let reveal_order = rb
                            .get("revealOrder")
                            .and_then(|v| v.as_u64())
                            .unwrap_or(0) as u32;
                        let font_scale = rb
                            .get("fontScale")
                            .and_then(|v| v.as_f64())
                            .map(|f| (f as f32).clamp(0.7, 1.5));
                        let content = parse_slide_block_content(kind, rb);

                        if first_block_id.is_none() {
                            first_block_id = Some(block_id.clone());
                        }
                        block_ids.push(block_id.clone());
                        blocks.push(SlideBlock {
                            id: block_id,
                            x,
                            y,
                            width,
                            height,
                            reveal_order,
                            font_scale,
                            content,
                        });
                    }

                    let notes = rf
                        .get("notes")
                        .and_then(|v| v.as_str())
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(String::from);

                    summary_lines.push(format!(
                        "P{} `{}` ({}): blocks=[{}]",
                        fi + 1,
                        frame_id,
                        frame_title,
                        block_ids.join(", ")
                    ));
                    frames.push(SlideFrame {
                        id: frame_id,
                        title: frame_title,
                        blocks,
                        notes,
                    });
                }

                let wireframes: Vec<String> = frames
                    .iter()
                    .enumerate()
                    .map(|(i, f)| {
                        format!(
                            "--- P{} `{}` ({}) ---\n{}",
                            i + 1,
                            f.id,
                            f.title,
                            render_slide_wireframe(f)
                        )
                    })
                    .collect();

                let page_count = frames.len();
                let mut doc = ctx.document.write().await;
                doc.slide_deck.title = deck_title.clone();
                doc.slide_deck.frames = frames;
                doc.revision += 1;
                let snapshot_doc = doc.clone();
                if let Some(ref fid) = first_block_id {
                    ctx.current_focus.write().await.target_card_id = Some(fid.clone());
                }

                Ok(DispatchOutput::step(
                    format!(
                        "已制作完成整套 PPT「{deck_title}」（共 {page_count} 页，严格保留原始 1920x1080 坐标）：\n{}\n\n[版式线框检查（若发现 OVERLAP 请用 slide_upsert_block 微调坐标后再讲）]\n{}\n\n若版式无重叠，请从第 1 页开始用 stage_point_and_say 指向具体 blockId 进行逐页讲解，并调用 commit_step。",
                        summary_lines.join("\n"),
                        wireframes.join("\n")
                    ),
                    Some(StudyUiEffect::CanvasMutated {
                        document: snapshot_doc,
                        focus_target_id: first_block_id,
                    }),
                ))
            }
            "slide_upsert_block" => {
                let block_id = req_str(args, "blockId")?;
                let kind = req_str(args, "kind")?;
                let frame_idx = args.get("frameIndex").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
                let frame_title_opt = args
                    .get("frameTitle")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(String::from);
                let reveal_order = args
                    .get("revealOrder")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(0) as u32;
                let x = args.get("x").and_then(|v| v.as_f64()).unwrap_or(72.0);
                let y = args.get("y").and_then(|v| v.as_f64()).unwrap_or(188.0);
                let width = args.get("width").and_then(|v| v.as_f64()).unwrap_or(870.0).max(160.0);
                let height = args.get("height").and_then(|v| v.as_f64()).unwrap_or(420.0).max(80.0);

                let content = parse_slide_block_content(&kind, args);

                let mut doc = ctx.document.write().await;
                while doc.slide_deck.frames.len() <= frame_idx {
                    let idx = doc.slide_deck.frames.len() + 1;
                    doc.slide_deck.frames.push(SlideFrame {
                        id: format!("frame-{idx}"),
                        title: frame_title_opt
                            .clone()
                            .unwrap_or_else(|| format!("第 {idx} 页")),
                        blocks: vec![],
                        notes: None,
                    });
                }
                let frame = &mut doc.slide_deck.frames[frame_idx];
                if let Some(ft) = frame_title_opt {
                    frame.title = ft;
                }

                // Clear initial empty placeholder block `blk-1` when AI writes real content
                if block_id != "blk-1" {
                    frame.blocks.retain(|b| {
                        if b.id != "blk-1" {
                            return true;
                        }
                        if let SlideBlockContent::Text { markdown } = &b.content {
                            !(markdown.contains("等待 AI 分步生成本页内容")
                                || markdown.contains("在左侧或画布中向 AI 提问"))
                        } else {
                            true
                        }
                    });
                }

                let font_scale = args
                    .get("fontScale")
                    .and_then(|v| v.as_f64())
                    .map(|f| (f as f32).clamp(0.7, 1.5));
                let block = SlideBlock {
                    id: block_id.clone(),
                    x,
                    y,
                    width,
                    height,
                    reveal_order,
                    font_scale,
                    content,
                };
                if let Some(existing) = frame.blocks.iter_mut().find(|b| b.id == block_id) {
                    *existing = block;
                } else {
                    frame.blocks.push(block);
                }

                let wf = render_slide_wireframe(frame);
                doc.revision += 1;
                let snapshot_doc = doc.clone();
                ctx.current_focus.write().await.target_card_id = Some(block_id.clone());
                Ok(DispatchOutput::step(
                    format!(
                        "已更新 Slide 第 {} 页元素 `{block_id}`\n[当前页版式线框]\n{wf}",
                        frame_idx + 1
                    ),
                    Some(StudyUiEffect::CanvasMutated {
                        document: snapshot_doc,
                        focus_target_id: Some(block_id),
                    }),
                ))
            }
            "stage_point_and_say" => {
                let pose = parse_pose(args.get("pose").and_then(|v| v.as_str()).unwrap_or("explaining"));
                let bubble = req_str(args, "bubble")?;
                let target_card_id = args
                    .get("targetCardId")
                    .and_then(|v| v.as_str())
                    .map(String::from);
                {
                    let mut focus = ctx.current_focus.write().await;
                    focus.target_card_id = target_card_id.clone();
                    focus.pose = pose;
                    focus.bubble = Some(bubble.clone());
                }
                Ok(DispatchOutput::step(
                    "已更新角色焦点与气泡",
                    Some(StudyUiEffect::PointAndSay {
                        target_card_id,
                        pose,
                        bubble,
                    }),
                ))
            }
            "stage_trace_path" => {
                let edge_id = req_str(args, "edgeId")?;
                {
                    let mut doc = ctx.document.write().await;
                    for e in &mut doc.edges {
                        e.highlighted = e.id == edge_id;
                        e.animated = e.id == edge_id;
                    }
                    doc.revision += 1;
                }
                ctx.current_focus.write().await.highlighted_edge_id = Some(edge_id.clone());
                Ok(DispatchOutput::step(
                    format!("已高亮路径 `{edge_id}`"),
                    Some(StudyUiEffect::TracePath { edge_id }),
                ))
            }
            "stage_focus_camera" => {
                let target_card_id = req_str(args, "targetCardId")?;
                ctx.current_focus.write().await.target_card_id = Some(target_card_id.clone());
                Ok(DispatchOutput::step(
                    format!("镜头已聚焦 `{target_card_id}`"),
                    Some(StudyUiEffect::FocusCamera { target_card_id }),
                ))
            }
            "commit_step" => {
                let summary = req_str(args, "summary")?;
                let is_final = args
                    .get("isFinal")
                    .or_else(|| args.get("completed"))
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                let next_suggestions: Vec<String> = args
                    .get("nextSuggestions")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|x| x.as_str().map(|s| s.trim().to_string()))
                            .filter(|s| !s.is_empty())
                            .take(3)
                            .collect()
                    })
                    .unwrap_or_default();

                let mut focus = ctx.current_focus.write().await;
                if let Some(tid) = args.get("targetCardId").and_then(|v| v.as_str()) {
                    focus.target_card_id = Some(tid.to_string());
                }
                let incoming_bubble = args
                    .get("bubble")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty());

                // Guardrail for final step: prevent `commit_step(isFinal: true)` from terminating
                // the lesson BEFORE any spoken narration was given to the learner!
                let has_existing_narration = focus
                    .bubble
                    .as_deref()
                    .map(|s| !s.trim().is_empty() && !is_meta_chatter(s))
                    .unwrap_or(false);
                let has_incoming_narration = incoming_bubble
                    .map(|s| !is_meta_chatter(s) && s.chars().count() >= 10)
                    .unwrap_or(false);
                if is_final
                    && !has_existing_narration
                    && !has_incoming_narration
                    && summary.chars().count() < 28
                {
                    drop(focus);
                    return Ok(DispatchOutput::step(
                        "【最后一步讲解护栏】你尚未给出最后一步的口语化讲解，直接结课会导致小鲸鱼气泡空白！请先调用 `stage_point_and_say(bubble=...)` 写一段充实的收尾讲解与核心回顾（至少 2~3 句话），然后再调用 `commit_step(isFinal=true)` 正式结课。",
                        None,
                    ));
                }

                if let Some(b) = incoming_bubble {
                    // Preserve rich teaching narration from `stage_point_and_say` in THIS turn —
                    // never let a short or meta-chatter `commit_step.bubble` overwrite a richer explanation!
                    let keep_existing = focus
                        .bubble
                        .as_deref()
                        .map(|existing| {
                            let existing_len = existing.chars().count();
                            let next_len = b.chars().count();
                            existing_len > next_len + 12 || is_meta_chatter(b)
                        })
                        .unwrap_or(false);
                    if !keep_existing {
                        focus.bubble = Some(b.to_string());
                    }
                } else if !has_existing_narration && !summary.trim().is_empty() {
                    focus.bubble = Some(summary.clone());
                }
                if let Some(p) = args.get("pose").and_then(|v| v.as_str()) {
                    focus.pose = parse_pose(p);
                } else if is_final {
                    focus.pose = CompanionPose::Celebrating;
                }
                focus.handover = false;
                ctx.cards_inserted_this_step.store(0, Ordering::SeqCst);
                ctx.nodes_inserted_this_step.store(0, Ordering::SeqCst);

                let mut doc = ctx.document.write().await;
                let step_index = (doc.steps.len() as u32) + 1;
                let snapshot = StepSnapshot {
                    step_index,
                    summary: summary.clone(),
                    canvas_rev: doc.revision,
                    cards: doc.cards.clone(),
                    edges: doc.edges.clone(),
                    focus: focus.clone(),
                    is_final,
                    next_suggestions,
                    created_at: Utc::now(),
                };
                doc.steps.push(snapshot.clone());
                let content = if is_final {
                    format!("Step {step_index} 已提交（{summary}）· 本节讲解已完成 ✓")
                } else {
                    format!("Step {step_index} 已提交（{summary}），等待用户点击下一步。")
                };
                Ok(DispatchOutput {
                    content,
                    concludes_turn: true,
                    suppress_prefetch: is_final,
                    lesson_completed: is_final,
                    ui_effect: Some(StudyUiEffect::StepCommitted { snapshot }),
                })
            }
            "handover_control" => {
                let summary = req_str(args, "summary")?;
                let prompt = args
                    .get("prompt")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(String::from)
                    .unwrap_or_else(|| summary.clone());
                let title = args
                    .get("title")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(String::from);
                let target_card_id = args
                    .get("targetCardId")
                    .and_then(|v| v.as_str())
                    .map(String::from);
                let questions = parse_ask_user_questions(args.get("questions"));

                let mut focus = ctx.current_focus.write().await;
                focus.target_card_id = target_card_id.clone();
                focus.pose = CompanionPose::Handover;
                focus.bubble = Some(prompt.clone());
                focus.handover = true;

                let mut doc = ctx.document.write().await;
                let step_index = (doc.steps.len() as u32) + 1;
                let snapshot = StepSnapshot {
                    step_index,
                    summary: summary.clone(),
                    canvas_rev: doc.revision,
                    cards: doc.cards.clone(),
                    edges: doc.edges.clone(),
                    focus: focus.clone(),
                    is_final: false,
                    next_suggestions: vec![],
                    created_at: Utc::now(),
                };
                doc.steps.push(snapshot);
                Ok(DispatchOutput {
                    content: if questions.is_empty() {
                        format!("已交权给用户：{prompt}")
                    } else {
                        format!("已弹出苏格拉底多题思辨框（共 {} 题）：{prompt}", questions.len())
                    },
                    concludes_turn: true,
                    suppress_prefetch: true,
                    lesson_completed: false,
                    ui_effect: Some(StudyUiEffect::HandoverControl {
                        target_card_id,
                        prompt,
                        title,
                        questions,
                    }),
                })
            }
            "skill" => {
                let skill_name = req_str(args, "name")?;
                let reg = ctx.skills.read().await;
                let loaded = reg
                    .load(&skill_name, true)
                    .map_err(|e| ToolError::ExecutionFailed(e.to_string()))?;
                Ok(DispatchOutput::step(
                    SkillRegistry::render_skill_content(&loaded),
                    None,
                ))
            }
            "web_search" => {
                if ctx.prefetch {
                    return Err(ToolError::ExecutionFailed(
                        "PREFETCH_BLOCKED: 预取回合不执行联网搜索，请在正式回合调用。".into(),
                    ));
                }
                let query = req_str(args, "query")?;
                let count = args
                    .get("maxResults")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(6)
                    .clamp(1, 10);
                let tag = args.get("tag").and_then(|v| v.as_str());
                require_tool_approval(
                    ctx,
                    "curl https://api.anysearch.com/v1/search",
                    &ctx.workspace_root,
                )
                .await?;
                let out = web_search::execute_web_search(ctx, &query, count, tag).await?;
                Ok(DispatchOutput::step(out, None))
            }
            "web_fetch" => {
                if ctx.prefetch {
                    return Err(ToolError::ExecutionFailed(
                        "PREFETCH_BLOCKED: 预取回合不抓取网页，请在正式回合调用。".into(),
                    ));
                }
                let target_url = req_str(args, "url")?;
                let label: String = target_url.chars().take(600).collect();
                require_tool_approval(ctx, &format!("curl {label}"), &ctx.workspace_root).await?;
                let out = web_search::execute_web_fetch(ctx, &target_url).await?;
                Ok(DispatchOutput::step(out, None))
            }
            "read_study_file" => {
                let query = req_str(args, "sourceId")?;
                let offset_line = args
                    .get("offsetLine")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(1)
                    .max(1) as usize;
                let limit_lines = args
                    .get("limitLines")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(200)
                    .clamp(10, 600) as usize;

                let doc = ctx.document.read().await;
                let q_lower = query.to_ascii_lowercase();
                let found = doc
                    .sources
                    .iter()
                    .find(|s| {
                        s.id == query
                            || s.title.to_ascii_lowercase().contains(&q_lower)
                            || s.file_path
                                .as_deref()
                                .map(|p| p.to_ascii_lowercase().contains(&q_lower))
                                .unwrap_or(false)
                    })
                    .cloned();
                drop(doc);

                let Some(src) = found else {
                    return Err(ToolError::ExecutionFailed(format!(
                        "未找到匹配的学习资料 `{query}`"
                    )));
                };

                let full_text = if let Some(ref fp) = src.file_path {
                    if src.kind == "note" || src.kind == "code" {
                        std::fs::read_to_string(fp).unwrap_or_else(|_| src.content.clone())
                    } else {
                        src.content.clone()
                    }
                } else {
                    src.content.clone()
                };

                let lines: Vec<&str> = full_text.lines().collect();
                let total = lines.len();
                let start = (offset_line - 1).min(total);
                let end = (start + limit_lines).min(total);
                let slice = lines[start..end]
                    .iter()
                    .enumerate()
                    .map(|(i, l)| format!("{:>4} | {}", start + i + 1, l))
                    .collect::<Vec<_>>()
                    .join("\n");

                let mut ann_section = String::new();
                let ann_path = ctx
                    .workspace_root
                    .join("annotations")
                    .join(format!("{}.json", src.id));
                if let Ok(raw) = std::fs::read_to_string(&ann_path) {
                    if let Ok(v) = serde_json::from_str::<Value>(&raw) {
                        let mut lines_ann = Vec::new();
                        if let Some(hls) = v.get("highlights").and_then(|a| a.as_array()) {
                            for h in hls {
                                if let Some(q) = h.get("quote").and_then(|x| x.as_str()) {
                                    let note = h.get("note").and_then(|x| x.as_str()).unwrap_or("");
                                    lines_ann.push(format!("- [高亮] {q}{}", if note.is_empty() { String::new() } else { format!("（批注：{note}）") }));
                                }
                            }
                        }
                        if let Some(notes) = v.get("notes").and_then(|a| a.as_array()) {
                            for n in notes {
                                if let Some(txt) = n.get("content").and_then(|x| x.as_str()) {
                                    lines_ann.push(format!("- [批注] {txt}"));
                                }
                            }
                        }
                        if !lines_ann.is_empty() {
                            ann_section = format!("\n\n--- 用户在这份资料上的高亮与批注 ---\n{}", lines_ann.join("\n"));
                        }
                    }
                }

                let pdf_hint = if src.kind == "pdf" {
                    "\n\n【PDF 视觉阅读提示】此资料为 PDF，纯文本可能丢失公式、图表或扫描页内容；请立即调用 `read_pdf_pages(sourceId, pages=[1, 2])` 获取高清页面截图直接识图精读！"
                } else {
                    ""
                };

                Ok(DispatchOutput::step(
                    format!(
                        "文件：《{}》 (id={}, 类型={}, 总行数={}, 显示第 {}~{} 行){}\n\n{}{}{}",
                        src.title,
                        src.id,
                        src.kind,
                        total,
                        start + 1,
                        end,
                        src.file_path
                            .as_deref()
                            .map(|p| format!("\n本地路径：{p}"))
                            .unwrap_or_default(),
                        slice,
                        ann_section,
                        pdf_hint
                    ),
                    None,
                ))
            }
            "read_pdf_pages" => {
                let query = req_str(args, "sourceId")?;
                let mut pages: Vec<usize> = args
                    .get("pages")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|x| x.as_u64().map(|n| n.max(1) as usize))
                            .take(4)
                            .collect()
                    })
                    .unwrap_or_default();
                if pages.is_empty() {
                    pages.push(1);
                }

                let doc = ctx.document.read().await;
                let q_lower = query.to_ascii_lowercase();
                let found = doc
                    .sources
                    .iter()
                    .find(|s| {
                        s.id == query
                            || s.title.to_ascii_lowercase().contains(&q_lower)
                            || s.file_path
                                .as_deref()
                                .map(|p| p.to_ascii_lowercase().contains(&q_lower))
                                .unwrap_or(false)
                    })
                    .cloned();
                drop(doc);

                let Some(src) = found else {
                    return Err(ToolError::ExecutionFailed(format!(
                        "未找到匹配的 PDF 学习资料 `{query}`"
                    )));
                };
                let Some(ref fp) = src.file_path else {
                    return Err(ToolError::ExecutionFailed(format!(
                        "学习资料「{}」没有本地 PDF 文件路径，无法截图读取。",
                        src.title
                    )));
                };
                if !std::path::Path::new(fp).exists() {
                    return Err(ToolError::ExecutionFailed(format!(
                        "PDF 文件不存在于本地 Vault：`{fp}`"
                    )));
                }
                let page_list = pages
                    .iter()
                    .map(|p| format!("P{p}"))
                    .collect::<Vec<_>>()
                    .join(", ");
                Ok(DispatchOutput::step(
                    format!(
                        "已请求渲染 PDF「{}」(`{}`) 的 {} 高清页面截图，系统将紧接着以视觉图片消息注入供你直接识图精读。",
                        src.title, src.id, page_list
                    ),
                    None,
                ))
            }
            "stage_read_canvas" => {
                let doc = ctx.document.read().await;
                Ok(DispatchOutput::step(
                    read_tools::execute_stage_read_canvas(&doc, args),
                    None,
                ))
            }
            "stage_read_mindmap" => {
                let doc = ctx.document.read().await;
                Ok(DispatchOutput::step(
                    read_tools::execute_stage_read_mindmap(&doc),
                    None,
                ))
            }
            "stage_read_slides" => {
                let doc = ctx.document.read().await;
                Ok(DispatchOutput::step(
                    read_tools::execute_stage_read_slides(&doc, args),
                    None,
                ))
            }
            "stage_read_exam" => {
                let doc = ctx.document.read().await;
                Ok(DispatchOutput::step(
                    read_tools::execute_stage_read_exam(&doc),
                    None,
                ))
            }
            "stage_read_flashcards" => {
                let doc = ctx.document.read().await;
                Ok(DispatchOutput::step(
                    read_tools::execute_stage_read_flashcards(&doc),
                    None,
                ))
            }
            "notebook_read_state" => {
                let doc = ctx.document.read().await;
                Ok(DispatchOutput::step(
                    read_tools::execute_notebook_read_state(&doc, &ctx.workspace_root, args),
                    None,
                ))
            }
            "run_python" => {
                if ctx.prefetch {
                    return Err(ToolError::ExecutionFailed(
                        "PREFETCH_BLOCKED: 预取回合不执行 Python 代码，请在正式回合调用。".into(),
                    ));
                }
                let code = req_str(args, "code")?;
                let timeout_secs = args
                    .get("timeoutSecs")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(20)
                    .clamp(2, 60);
                let snippet: String = code.chars().take(500).collect();
                require_tool_approval(
                    ctx,
                    &format!("python -c {}", snippet.replace('\n', " ")),
                    &ctx.workspace_root,
                )
                .await?;
                let _ = std::fs::create_dir_all(&ctx.workspace_root);
                let out = embedded_python::run_embedded_python(
                    code,
                    vec!["<run_python>".into()],
                    ctx.workspace_root.clone(),
                    timeout_secs,
                )
                .await
                .map_err(ToolError::ExecutionFailed)?;
                let mut rendered = format!(
                    "exit_code: {}\nruntime: embedded-python-3.12 (RustPython)\ncwd: {}\n",
                    out.exit_code,
                    ctx.workspace_root.display()
                );
                if !out.stdout.trim().is_empty() {
                    let s: String = out.stdout.chars().take(14_000).collect();
                    rendered.push_str("\n--- stdout ---\n");
                    rendered.push_str(&s);
                }
                if !out.stderr.trim().is_empty() {
                    let e: String = out.stderr.chars().take(4_000).collect();
                    rendered.push_str("\n--- stderr ---\n");
                    rendered.push_str(&e);
                }
                if out.stdout.trim().is_empty() && out.stderr.trim().is_empty() {
                    rendered.push_str("\n(无输出)");
                }
                Ok(DispatchOutput::step(rendered, None))
            }
            "run_command" => {
                if ctx.prefetch {
                    return Err(ToolError::ExecutionFailed(
                        "PREFETCH_BLOCKED: 预取回合不执行本地命令，请在正式回合调用。".into(),
                    ));
                }
                let command = req_str(args, "command")?;
                let timeout_secs = args
                    .get("timeoutSecs")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(25)
                    .clamp(5, 60);
                let cwd = args
                    .get("cwd")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(PathBuf::from)
                    .unwrap_or_else(|| ctx.workspace_root.clone());
                let _ = std::fs::create_dir_all(&ctx.workspace_root);

                require_tool_approval(ctx, &command, &cwd).await?;

                // On Android (where system python does not exist and SELinux blocks execve from data dir),
                // transparently execute python/python3 commands in our embedded in-process Python 3 VM!
                if cfg!(target_os = "android") {
                    if let Some(parsed_py) = embedded_python::try_parse_python_shell_command(&command) {
                        let py_out = match parsed_py {
                            embedded_python::ParsedPythonCommand::Version => Ok(
                                embedded_python::EmbeddedPythonOutput {
                                    exit_code: 0,
                                    stdout: "Python 3.12.0 (JingJing Embedded RustPython)\n".into(),
                                    stderr: String::new(),
                                },
                            ),
                            embedded_python::ParsedPythonCommand::InlineCode { code, args } => {
                                embedded_python::run_embedded_python(code, args, cwd.clone(), timeout_secs).await
                            }
                            embedded_python::ParsedPythonCommand::ScriptFile { path, args } => {
                                let full_path = if PathBuf::from(&path).is_absolute() {
                                    PathBuf::from(&path)
                                } else {
                                    cwd.join(&path)
                                };
                                match std::fs::read_to_string(&full_path) {
                                    Ok(code) => {
                                        embedded_python::run_embedded_python(code, args, cwd.clone(), timeout_secs).await
                                    }
                                    Err(e) => Err(format!("无法读取 Python 脚本 `{}`: {e}", full_path.display())),
                                }
                            }
                        };
                        return match py_out {
                            Ok(output) => {
                                ctx.approval_gate
                                    .record_audit(&command, &cwd, "executed-embedded-python", Some(output.exit_code));
                                let mut rendered = format!(
                                    "exit_code: {}\nruntime: embedded-python-3.12\ncwd: {}\n",
                                    output.exit_code,
                                    cwd.display()
                                );
                                if !output.stdout.trim().is_empty() {
                                    let s: String = output.stdout.chars().take(14_000).collect();
                                    rendered.push_str("\n--- stdout ---\n");
                                    rendered.push_str(&s);
                                }
                                if !output.stderr.trim().is_empty() {
                                    let e: String = output.stderr.chars().take(4_000).collect();
                                    rendered.push_str("\n--- stderr ---\n");
                                    rendered.push_str(&e);
                                }
                                Ok(DispatchOutput::step(rendered, None))
                            }
                            Err(e) => Err(ToolError::ExecutionFailed(e)),
                        };
                    }
                }

                // Execute command with strict timeout & output capture
                let mut cmd = if cfg!(target_os = "windows") {
                    let mut c = tokio::process::Command::new("powershell.exe");
                    c.args(["-NoProfile", "-NonInteractive", "-Command", &command]);
                    #[cfg(target_os = "windows")]
                    {
                        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
                        c.creation_flags(CREATE_NO_WINDOW);
                    }
                    c
                } else {
                    let mut c = tokio::process::Command::new("sh");
                    c.args(["-c", &command]);
                    c
                };
                cmd.current_dir(&cwd);
                cmd.kill_on_drop(true);

                let out_res = tokio::time::timeout(
                    std::time::Duration::from_secs(timeout_secs),
                    cmd.output(),
                )
                .await;

                match out_res {
                    Ok(Ok(output)) => {
                        let code = output.status.code().unwrap_or(-1);
                        let stdout = String::from_utf8_lossy(&output.stdout).into_owned();
                        let stderr = String::from_utf8_lossy(&output.stderr).into_owned();
                        ctx.approval_gate
                            .record_audit(&command, &cwd, "executed", Some(code));
                        let mut rendered = format!("exit_code: {code}\ncwd: {}\n", cwd.display());
                        if !stdout.trim().is_empty() {
                            let s: String = stdout.chars().take(14_000).collect();
                            rendered.push_str("\n--- stdout ---\n");
                            rendered.push_str(&s);
                        }
                        if !stderr.trim().is_empty() {
                            let e: String = stderr.chars().take(4_000).collect();
                            rendered.push_str("\n--- stderr ---\n");
                            rendered.push_str(&e);
                        }
                        if stdout.trim().is_empty() && stderr.trim().is_empty() {
                            rendered.push_str("\n(无标准输出)");
                        }
                        Ok(DispatchOutput::step(rendered, None))
                    }
                    Ok(Err(e)) => Err(ToolError::ExecutionFailed(format!("启动进程失败：{e}"))),
                    Err(_) => {
                        ctx.approval_gate.record_audit(&command, &cwd, "timeout", None);
                        Err(ToolError::ExecutionFailed(format!(
                            "命令执行超过 {timeout_secs} 秒已自动终止"
                        )))
                    }
                }
            }
            "ask_user" => {
                let title = args
                    .get("title")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(String::from);
                let mode = args
                    .get("mode")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(String::from);
                let questions = parse_ask_user_questions(args.get("questions"));
                let options = parse_ask_user_options(args.get("options"));
                let question = args
                    .get("question")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(String::from)
                    .or_else(|| questions.first().map(|q| q.question.clone()))
                    .ok_or_else(|| {
                        ToolError::InvalidArgs(
                            "ask_user 需要提供 `question` 或非空的 `questions` 列表".into(),
                        )
                    })?;
                let allow_multiple = args
                    .get("allowMultiple")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                let allow_custom = args
                    .get("allowCustom")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(true);
                let target_card_id = args
                    .get("targetCardId")
                    .and_then(|v| v.as_str())
                    .map(String::from);

                if let Some(ref tid) = target_card_id {
                    ctx.current_focus.write().await.target_card_id = Some(tid.clone());
                }

                let Some(ref tx) = ctx.ask_user_tx else {
                    return Err(ToolError::ExecutionFailed(
                        "ASK_USER_UNAVAILABLE: 当前非交互通道无法发起选项提问".into(),
                    ));
                };

                let request_id = format!("ask-{}", &Uuid::new_v4().to_string()[..8]);
                let rx = ctx.ask_user_gate.register_pending(request_id.clone()).await;
                let req = AskUserRequest {
                    request_id: request_id.clone(),
                    title: title.clone(),
                    mode: mode.clone(),
                    question: question.clone(),
                    options,
                    allow_multiple,
                    allow_custom,
                    target_card_id,
                    questions: questions.clone(),
                };
                if tx.send(req).await.is_err() {
                    ctx.ask_user_gate.remove_pending(&request_id).await;
                    return Err(ToolError::ExecutionFailed("提问通道已关闭".into()));
                }

                let answer = match tokio::time::timeout(
                    std::time::Duration::from_secs(900),
                    rx,
                )
                .await
                {
                    Ok(Ok(ans)) => ans,
                    _ => {
                        ctx.ask_user_gate.remove_pending(&request_id).await;
                        return Err(ToolError::ExecutionFailed("等待学习者回答超时".into()));
                    }
                };

                if answer.dismissed {
                    Ok(DispatchOutput::step("学习者跳过了本次提问，请继续自然推进讲解。", None))
                } else if !answer.answers.is_empty() {
                    let mut blocks = Vec::new();
                    for (idx, qa) in answer.answers.iter().enumerate() {
                        let q_text = if !qa.question.trim().is_empty() {
                            qa.question.trim().to_string()
                        } else {
                            questions
                                .iter()
                                .find(|q| q.id == qa.id)
                                .map(|q| q.question.clone())
                                .unwrap_or_else(|| format!("第 {} 题", idx + 1))
                        };
                        let mut parts = Vec::new();
                        if !qa.selected.is_empty() {
                            parts.push(format!("已选选项：{}", qa.selected.join(" / ")));
                        }
                        if let Some(txt) = qa.custom_text.as_deref().filter(|s| !s.trim().is_empty()) {
                            parts.push(format!("作答内容：\n{}", txt.trim()));
                        }
                        let ans_body = if parts.is_empty() {
                            "（未填写）".to_string()
                        } else {
                            parts.join("\n")
                        };
                        blocks.push(format!("Q{}. {}\n{}", idx + 1, q_text, ans_body));
                    }
                    let heading = title.as_deref().unwrap_or("苏格拉底多题互动提问");
                    Ok(DispatchOutput::step(
                        format!(
                            "学习者已完成「{}」（共 {} 题）：\n\n{}",
                            heading,
                            answer.answers.len(),
                            blocks.join("\n\n")
                        ),
                        None,
                    ))
                } else {
                    let mut parts = Vec::new();
                    if !answer.selected.is_empty() {
                        parts.push(format!("已选选项：{}", answer.selected.join(" / ")));
                    }
                    if let Some(custom) = answer.custom_text.as_deref().filter(|s| !s.trim().is_empty()) {
                        parts.push(format!("补充回答：\n{custom}"));
                    }
                    let summary = if parts.is_empty() {
                        "学习者已确认继续".to_string()
                    } else {
                        parts.join("\n")
                    };
                    Ok(DispatchOutput::step(
                        format!("学习者回答了你的提问「{question}」→\n{summary}"),
                        None,
                    ))
                }
            }
            "exam_create_paper" => {
                let title = req_str(args, "title")?;
                let subtitle = args
                    .get("subtitle")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(String::from);
                let duration_minutes = args
                    .get("durationMinutes")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(30)
                    .clamp(5, 180) as u32;
                let raw_qs = args
                    .get("questions")
                    .and_then(|v| v.as_array())
                    .filter(|a| !a.is_empty())
                    .ok_or_else(|| ToolError::InvalidArgs("`questions` must be a non-empty array".into()))?;

                let mut questions = Vec::with_capacity(raw_qs.len());
                let mut max_score = 0u32;
                for (i, rq) in raw_qs.iter().enumerate() {
                    let qid = rq
                        .get("id")
                        .and_then(|v| v.as_str())
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(String::from)
                        .unwrap_or_else(|| format!("q-{}", i + 1));
                    let kind = rq
                        .get("kind")
                        .and_then(|v| v.as_str())
                        .filter(|s| {
                            matches!(
                                *s,
                                "single-choice"
                                    | "multi-choice"
                                    | "true-false"
                                    | "fill-blank"
                                    | "short-answer"
                            )
                        })
                        .unwrap_or("single-choice")
                        .to_string();
                    let stem = rq
                        .get("stem")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .trim()
                        .to_string();
                    if stem.is_empty() {
                        continue;
                    }
                    let mut options: Vec<String> = rq
                        .get("options")
                        .and_then(|v| v.as_array())
                        .map(|arr| {
                            arr.iter()
                                .filter_map(|x| x.as_str().map(|s| s.trim().to_string()))
                                .filter(|s| !s.is_empty())
                                .collect()
                        })
                        .unwrap_or_default();
                    if kind == "true-false" && options.is_empty() {
                        options = vec!["正确".into(), "错误".into()];
                    }
                    let correct_answers: Vec<String> = rq
                        .get("correctAnswers")
                        .and_then(|v| v.as_array())
                        .map(|arr| {
                            arr.iter()
                                .filter_map(|x| x.as_str().map(|s| s.trim().to_string()))
                                .filter(|s| !s.is_empty())
                                .collect()
                        })
                        .unwrap_or_default();
                    let points = rq.get("points").and_then(|v| v.as_u64()).unwrap_or(10).clamp(1, 100) as u32;
                    max_score += points;
                    let explanation = rq
                        .get("explanation")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .trim()
                        .to_string();
                    let tags: Vec<String> = rq
                        .get("tags")
                        .and_then(|v| v.as_array())
                        .map(|arr| {
                            arr.iter()
                                .filter_map(|x| x.as_str().map(|s| s.trim().to_string()))
                                .filter(|s| !s.is_empty())
                                .collect()
                        })
                        .unwrap_or_default();
                    questions.push(ExamQuestion {
                        id: qid,
                        kind,
                        stem,
                        options,
                        correct_answers,
                        points,
                        explanation,
                        tags,
                        user_answer: None,
                        user_selections: vec![],
                        earned_points: None,
                        ai_feedback: None,
                        flagged: false,
                    });
                }

                let paper = ExamPaper {
                    id: format!("exam-{}", &Uuid::new_v4().to_string()[..8]),
                    title: title.clone(),
                    subtitle,
                    duration_minutes,
                    questions,
                    submitted: false,
                    submitted_at: None,
                    total_score: None,
                    max_score,
                    overall_feedback: None,
                };
                let q_count = paper.questions.len();
                let mut doc = ctx.document.write().await;
                doc.exam_paper = Some(paper);
                doc.revision += 1;
                let snapshot_doc = doc.clone();
                Ok(DispatchOutput::step(
                    format!("已生成互动试卷《{title}》（共 {q_count} 题，满分 {max_score} 分，建议用时 {duration_minutes} 分钟）。学习者现在可以直接在互动试卷舞台作答并交卷评分。"),
                    Some(StudyUiEffect::CanvasMutated {
                        document: snapshot_doc,
                        focus_target_id: None,
                    }),
                ))
            }
            "exam_grade_submission" => {
                let overall_feedback = req_str(args, "overallFeedback")?;
                let grades = args
                    .get("grades")
                    .and_then(|v| v.as_array())
                    .cloned()
                    .unwrap_or_default();
                let mut doc = ctx.document.write().await;
                let Some(paper) = doc.exam_paper.as_mut() else {
                    return Err(ToolError::ExecutionFailed("当前会话尚无试卷可批改".into()));
                };
                for g in &grades {
                    let Some(qid) = g.get("questionId").and_then(|v| v.as_str()) else {
                        continue;
                    };
                    let earned = g.get("earnedPoints").and_then(|v| v.as_f64()).unwrap_or(0.0) as f32;
                    let fb = g.get("feedback").and_then(|v| v.as_str()).unwrap_or("").to_string();
                    if let Some(q) = paper.questions.iter_mut().find(|q| q.id == qid) {
                        q.earned_points = Some(earned.clamp(0.0, q.points as f32));
                        q.ai_feedback = Some(fb);
                    }
                }
                let sum: f32 = paper
                    .questions
                    .iter()
                    .map(|q| q.earned_points.unwrap_or(0.0))
                    .sum();
                paper.total_score = Some(sum);
                paper.submitted = true;
                paper.overall_feedback = Some(overall_feedback.clone());
                let max_score = paper.max_score;
                doc.revision += 1;
                let snapshot_doc = doc.clone();
                Ok(DispatchOutput::step(
                    format!("已完成主观题批改！最终得分：{sum:.1} / {max_score}。总评：{overall_feedback}"),
                    Some(StudyUiEffect::CanvasMutated {
                        document: snapshot_doc,
                        focus_target_id: None,
                    }),
                ))
            }
            "flashcard_create_deck" => {
                let title = req_str(args, "title")?;
                let description = args
                    .get("description")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(String::from);
                let raw_cards = args
                    .get("cards")
                    .and_then(|v| v.as_array())
                    .filter(|a| !a.is_empty())
                    .ok_or_else(|| ToolError::InvalidArgs("`cards` must be a non-empty array".into()))?;

                let mut cards = Vec::with_capacity(raw_cards.len());
                for (i, rc) in raw_cards.iter().enumerate() {
                    if let Some(item) = parse_flashcard_item(rc, i) {
                        cards.push(item);
                    }
                }
                let mut review_plan = FlashcardReviewPlan::default();
                if let Some(rp) = args.get("reviewPlan").and_then(|v| v.as_object()) {
                    if let Some(v) = rp.get("dailyNewLimit").and_then(|x| x.as_u64()) {
                        review_plan.daily_new_limit = v.clamp(1, 200) as u32;
                    }
                    if let Some(v) = rp.get("dailyReviewLimit").and_then(|x| x.as_u64()) {
                        review_plan.daily_review_limit = v.clamp(1, 400) as u32;
                    }
                    if let Some(v) = rp.get("targetDate").and_then(|x| x.as_str()) {
                        review_plan.target_date = Some(v.to_string());
                    }
                    if let Some(v) = rp.get("reminderTime").and_then(|x| x.as_str()) {
                        review_plan.reminder_time = Some(v.to_string());
                    }
                    if let Some(v) = rp.get("strategyNote").and_then(|x| x.as_str()) {
                        review_plan.strategy_note = Some(v.to_string());
                    }
                }
                let card_count = cards.len();
                let deck = FlashcardDeck {
                    id: format!("fc-{}", &Uuid::new_v4().to_string()[..8]),
                    title: title.clone(),
                    description,
                    cards,
                    review_plan,
                };
                let mut doc = ctx.document.write().await;
                doc.flashcard_deck = Some(deck);
                doc.revision += 1;
                let snapshot_doc = doc.clone();
                Ok(DispatchOutput::step(
                    format!("已创建百词斩风格知识小卡组《{title}》（共 {card_count} 张配图词卡，已制定间隔重复复习计划）。用户可直接进入考释义、拼写默写或翻转背诵模式。"),
                    Some(StudyUiEffect::CanvasMutated {
                        document: snapshot_doc,
                        focus_target_id: None,
                    }),
                ))
            }
            "flashcard_upsert_card" => {
                let mut doc = ctx.document.write().await;
                let fallback_title = format!("{} · 知识词卡", doc.title);
                let deck = doc.flashcard_deck.get_or_insert_with(|| FlashcardDeck {
                    id: format!("fc-{}", &Uuid::new_v4().to_string()[..8]),
                    title: fallback_title,
                    description: None,
                    cards: vec![],
                    review_plan: FlashcardReviewPlan::default(),
                });
                let idx = deck.cards.len();
                let item = parse_flashcard_item(args, idx)
                    .ok_or_else(|| ToolError::InvalidArgs("Missing `term` or `meaning`".into()))?;
                let term = item.term.clone();
                if let Some(existing) = deck.cards.iter_mut().find(|c| c.id == item.id) {
                    *existing = item;
                } else {
                    deck.cards.push(item);
                }
                doc.revision += 1;
                let snapshot_doc = doc.clone();
                Ok(DispatchOutput::step(
                    format!("已更新知识小卡「{term}」"),
                    Some(StudyUiEffect::CanvasMutated {
                        document: snapshot_doc,
                        focus_target_id: None,
                    }),
                ))
            }
            "notebook_create_session" => {
                let title = req_str(args, "title")?;
                let initial_prompt = args
                    .get("initialPrompt")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(String::from);
                let target_stage_raw = args
                    .get("targetStage")
                    .and_then(|v| v.as_str())
                    .unwrap_or("none");
                let (target_stage, teaching_mode) = match target_stage_raw {
                    "canvas" => (StageKind::Canvas, TeachingMode::CanvasStep),
                    "mindmap" => (StageKind::Mindmap, TeachingMode::MindmapStep),
                    "slide" => (StageKind::Slide, TeachingMode::SlideStep),
                    "exam" => (StageKind::Exam, TeachingMode::ExamMode),
                    "flashcard" => (StageKind::Flashcard, TeachingMode::FlashcardMode),
                    "socratic" => (StageKind::Canvas, TeachingMode::SocraticDrill),
                    _ => (StageKind::None, TeachingMode::GeneralChat),
                };
                let skills: Vec<String> = args
                    .get("skills")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|x| x.as_str().map(|s| s.trim().to_string()))
                            .filter(|s| !s.is_empty())
                            .take(2)
                            .collect()
                    })
                    .unwrap_or_default();
                let auto_open = args
                    .get("autoOpen")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(true);
                let session_id = format!("sess-{}", &Uuid::new_v4().to_string()[..8]);
                {
                    let mut doc = ctx.document.write().await;
                    let welcome_mindmap = MindmapDoc {
                        id: format!("mm-{session_id}"),
                        title: title.clone(),
                        root: MindmapNode {
                            id: "mm-root".into(),
                            text: title.clone(),
                            note: Some("核心主题根节点".into()),
                            mastery: Some(DigestionState::AiDraft),
                            collapsed: false,
                            image_url: None,
                            children: vec![],
                        },
                    };
                    let welcome_slide = SlideDeck {
                        id: format!("sl-{session_id}"),
                        title: format!("{title} · 演示文稿"),
                        frames: vec![SlideFrame {
                            id: "frame-1".into(),
                            title: title.clone(),
                            blocks: vec![],
                            notes: None,
                        }],
                    };
                    doc.sessions.insert(
                        0,
                        StudySession {
                            id: session_id.clone(),
                            title: title.clone(),
                            teaching_mode,
                            active_stage: target_stage,
                            messages: vec![],
                            stage_data: Some(SessionStageData {
                                cards: vec![],
                                edges: vec![],
                                mindmap: welcome_mindmap,
                                slide_deck: welcome_slide,
                                exam_paper: None,
                                flashcard_deck: None,
                                steps: vec![],
                                branches: vec![],
                                pin_tags: vec![],
                                ink_strokes: vec![],
                            }),
                            updated_at: Utc::now(),
                        },
                    );
                    doc.revision += 1;
                }
                Ok(DispatchOutput::step(
                    format!(
                        "已新建定向学习会话「{title}」（ID: {session_id}，舞台：{target_stage_raw}，已仅按需注入对应 Skill/Tool）{}",
                        if auto_open { "，正在为你跳转开讲。" } else { "，已加入学习会话列表。" }
                    ),
                    Some(StudyUiEffect::SessionCreated {
                        session_id,
                        title,
                        initial_prompt,
                        target_stage,
                        teaching_mode,
                        skills,
                        auto_open,
                    }),
                ))
            }
            "notebook_resume_session" => {
                let query = req_str(args, "sessionId")?;
                let follow_up_prompt = args
                    .get("followUpPrompt")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(String::from);
                let target_stage = args.get("targetStage").and_then(|v| v.as_str()).map(|s| match s {
                    "canvas" | "socratic" => StageKind::Canvas,
                    "mindmap" => StageKind::Mindmap,
                    "slide" => StageKind::Slide,
                    "exam" => StageKind::Exam,
                    "flashcard" => StageKind::Flashcard,
                    _ => StageKind::None,
                });
                let skills: Vec<String> = args
                    .get("skills")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|x| x.as_str().map(|s| s.trim().to_string()))
                            .filter(|s| !s.is_empty())
                            .take(2)
                            .collect()
                    })
                    .unwrap_or_default();
                let auto_open = args
                    .get("autoOpen")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(true);

                let found = {
                    let doc = ctx.document.read().await;
                    let q_lower = query.to_lowercase();
                    doc.sessions
                        .iter()
                        .find(|s| s.id == query || s.title.to_lowercase().contains(&q_lower))
                        .map(|s| (s.id.clone(), s.title.clone()))
                };
                let Some((session_id, title)) = found else {
                    return Err(ToolError::ExecutionFailed(format!(
                        "未找到匹配 `{query}` 的已有会话，请先确认会话列表或改用 notebook_create_session。"
                    )));
                };
                Ok(DispatchOutput::step(
                    format!("已调取已有学习会话「{title}」（ID: {session_id}），准备继续讲解。"),
                    Some(StudyUiEffect::SessionResumed {
                        session_id,
                        title,
                        follow_up_prompt,
                        target_stage,
                        skills,
                        auto_open,
                    }),
                ))
            }
            "schedule_study_task" => {
                let title = req_str(args, "title")?;
                let topic = req_str(args, "topic")?;
                let prompt = req_str(args, "prompt")?;
                let schedule_label = req_str(args, "scheduleLabel")?;
                let kind = args
                    .get("kind")
                    .and_then(|v| v.as_str())
                    .filter(|s| {
                        matches!(
                            *s,
                            "quiz" | "flashcard-review" | "socratic-check" | "lesson-reminder"
                        )
                    })
                    .unwrap_or("quiz")
                    .to_string();
                let delay_mins = args
                    .get("delayMinutes")
                    .and_then(|v| v.as_i64())
                    .unwrap_or(60)
                    .clamp(1, 43_200);
                let interval_minutes = args
                    .get("intervalMinutes")
                    .and_then(|v| v.as_u64())
                    .map(|n| n.clamp(5, 43_200) as u32);

                let sched = StudySchedule {
                    id: format!("sched-{}", &Uuid::new_v4().to_string()[..8]),
                    title: title.clone(),
                    topic,
                    prompt,
                    kind,
                    schedule_label: schedule_label.clone(),
                    interval_minutes,
                    next_run_at: Utc::now() + Duration::minutes(delay_mins),
                    last_run_at: None,
                    enabled: true,
                    created_at: Utc::now(),
                };
                let sched_id = sched.id.clone();
                let mut doc = ctx.document.write().await;
                doc.schedules.insert(0, sched);
                doc.revision += 1;
                let snapshot_doc = doc.clone();
                Ok(DispatchOutput::step(
                    format!("已安排定时抽查任务「{title}」（周期：{schedule_label}，将在 {delay_mins} 分钟后首次提醒，ID: {sched_id}）"),
                    Some(StudyUiEffect::CanvasMutated {
                        document: snapshot_doc,
                        focus_target_id: None,
                    }),
                ))
            }
            "list_study_schedules" => {
                let doc = ctx.document.read().await;
                if doc.schedules.is_empty() {
                    Ok(DispatchOutput::step("当前笔记本暂无定时抽查任务。", None))
                } else {
                    let lines: Vec<String> = doc
                        .schedules
                        .iter()
                        .map(|s| {
                            format!(
                                "- `{}` 「{}」({}) · {} · 下次触发：{} · 状态：{}",
                                s.id,
                                s.title,
                                s.topic,
                                s.schedule_label,
                                s.next_run_at.format("%m-%d %H:%M"),
                                if s.enabled { "已启用" } else { "已暂停" }
                            )
                        })
                        .collect();
                    Ok(DispatchOutput::step(lines.join("\n"), None))
                }
            }
            "delete_study_schedule" => {
                let sid = req_str(args, "scheduleId")?;
                let mut doc = ctx.document.write().await;
                let before = doc.schedules.len();
                doc.schedules.retain(|s| s.id != sid);
                doc.revision += 1;
                let snapshot_doc = doc.clone();
                if snapshot_doc.schedules.len() < before {
                    Ok(DispatchOutput::step(
                        format!("已取消定时任务 `{sid}`"),
                        Some(StudyUiEffect::CanvasMutated {
                            document: snapshot_doc,
                            focus_target_id: None,
                        }),
                    ))
                } else {
                    Ok(DispatchOutput::step(format!("未找到定时任务 `{sid}`"), None))
                }
            }
            "swarm_dispatch" => {
                if ctx.prefetch {
                    return Err(ToolError::ExecutionFailed(
                        "PREFETCH_BLOCKED: 预取回合不启动 Swarm 子代理，请在正式回合调用。".into(),
                    ));
                }
                let goal = req_str(args, "goal")?;
                let raw_workers = args
                    .get("workers")
                    .and_then(|v| v.as_array())
                    .filter(|a| !a.is_empty())
                    .ok_or_else(|| ToolError::InvalidArgs("`workers` must be a non-empty array".into()))?;
                let specs: Vec<SwarmWorkerSpec> = raw_workers
                    .iter()
                    .filter_map(|w| {
                        let role = w.get("role").and_then(|v| v.as_str())?.trim().to_string();
                        let task = w.get("task").and_then(|v| v.as_str())?.trim().to_string();
                        if role.is_empty() || task.is_empty() {
                            return None;
                        }
                        let focus = w
                            .get("focus")
                            .and_then(|v| v.as_str())
                            .map(|s| s.trim().to_string())
                            .filter(|s| !s.is_empty());
                        Some(SwarmWorkerSpec { role, task, focus })
                    })
                    .collect();
                let Some(ref llm) = ctx.llm else {
                    return Err(ToolError::ExecutionFailed(
                        "SWARM_UNAVAILABLE: 当前上下文未绑定模型注册表".into(),
                    ));
                };
                let ctx_summary = {
                    let doc = ctx.document.read().await;
                    format!(
                        "笔记本《{}》，进度模块 {} 个，资料 {} 份",
                        doc.title,
                        doc.topics.len(),
                        doc.sources.len()
                    )
                };
                let report = swarm::run_swarm_dispatch(
                    Arc::clone(llm),
                    ctx.active_provider.clone(),
                    ctx.active_model.clone(),
                    goal,
                    ctx_summary,
                    specs,
                    ctx.swarm_tx.clone(),
                )
                .await
                .map_err(ToolError::ExecutionFailed)?;
                Ok(DispatchOutput::step(report, None))
            }
            other => Err(ToolError::UnknownTool(other.into())),
        }
    }
}

/// Renders a 44x12 ASCII composition wireframe + overlap diagnostics for 1920x1080 slides
/// (inspired by `kw78/dsh-office-tools` so the model can SEE its own slide geometry).
fn render_slide_wireframe(frame: &SlideFrame) -> String {
    const W: usize = 44;
    const H: usize = 12;
    let mut grid = vec![vec!['.'; W]; H];
    let mut legend = Vec::new();
    let mut overlaps = Vec::new();

    for (idx, b) in frame.blocks.iter().enumerate() {
        let ch = char::from_digit(((idx + 1) % 36) as u32, 36)
            .unwrap_or('#')
            .to_ascii_uppercase();
        let x1 = ((b.x / 1920.0) * W as f64).floor().clamp(0.0, (W - 1) as f64) as usize;
        let x2 = (((b.x + b.width) / 1920.0) * W as f64)
            .ceil()
            .clamp((x1 + 1) as f64, W as f64) as usize;
        let y1 = ((b.y / 1080.0) * H as f64).floor().clamp(0.0, (H - 1) as f64) as usize;
        let y2 = (((b.y + b.height) / 1080.0) * H as f64)
            .ceil()
            .clamp((y1 + 1) as f64, H as f64) as usize;
        for row in grid.iter_mut().take(y2).skip(y1) {
            for cell in row.iter_mut().take(x2).skip(x1) {
                *cell = if *cell == '.' { ch } else { '!' };
            }
        }
        let kind = match b.content {
            SlideBlockContent::Text { .. } => "text",
            SlideBlockContent::Table { .. } => "table",
            SlideBlockContent::Callout { .. } => "callout",
            SlideBlockContent::Image { .. } => "image",
        };
        legend.push(format!(
            "[{ch}] `{}` ({kind}, x={:.0},y={:.0},w={:.0},h={:.0})",
            b.id, b.x, b.y, b.width, b.height
        ));

        for other in frame.blocks.iter().skip(idx + 1) {
            let sep = b.x + b.width + 8.0 <= other.x
                || other.x + other.width + 8.0 <= b.x
                || b.y + b.height + 8.0 <= other.y
                || other.y + other.height + 8.0 <= b.y;
            if !sep {
                overlaps.push(format!("`{}` ∩ `{}`", b.id, other.id));
            }
        }
    }

    let mut out = String::new();
    for row in grid {
        out.push('|');
        for c in row {
            out.push(c);
        }
        out.push_str("|\n");
    }
    out.push_str(&legend.join(" ; "));
    if !overlaps.is_empty() {
        out.push_str(&format!("\n⚠ OVERLAP DETECTED: {}", overlaps.join(", ")));
    }
    out
}

fn parse_slide_block_content(kind: &str, obj: &Value) -> SlideBlockContent {
    match kind {
        "table" => SlideBlockContent::Table {
            headers: obj
                .get("headers")
                .and_then(|v| v.as_array())
                .map(|a| {
                    a.iter()
                        .filter_map(|x| x.as_str().map(String::from))
                        .collect()
                })
                .unwrap_or_default(),
            rows: obj
                .get("rows")
                .and_then(|v| v.as_array())
                .map(|rows| {
                    rows.iter()
                        .filter_map(|r| {
                            r.as_array().map(|cols| {
                                cols.iter()
                                    .filter_map(|c| c.as_str().map(String::from))
                                    .collect()
                            })
                        })
                        .collect()
                })
                .unwrap_or_default(),
        },
        "callout" => SlideBlockContent::Callout {
            title: obj
                .get("title")
                .and_then(|v| v.as_str())
                .unwrap_or("要点")
                .into(),
            body: obj
                .get("body")
                .or_else(|| obj.get("markdown"))
                .and_then(|v| v.as_str())
                .unwrap_or_default()
                .into(),
            tone: obj
                .get("tone")
                .and_then(|v| v.as_str())
                .filter(|s| matches!(*s, "amber" | "cobalt" | "emerald" | "rose"))
                .unwrap_or("amber")
                .into(),
        },
        "image" => SlideBlockContent::Image {
            src: obj
                .get("src")
                .and_then(|v| v.as_str())
                .unwrap_or_default()
                .into(),
            caption: obj
                .get("caption")
                .or_else(|| obj.get("title"))
                .and_then(|v| v.as_str())
                .map(String::from),
        },
        _ => SlideBlockContent::Text {
            markdown: obj
                .get("markdown")
                .and_then(|v| v.as_str())
                .unwrap_or_default()
                .into(),
        },
    }
}

fn req_str(args: &Value, key: &str) -> Result<String, ToolError> {
    args.get(key)
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| ToolError::InvalidArgs(format!("Missing string argument `{key}`")))
}

fn parse_pose(s: &str) -> CompanionPose {
    match s {
        "thinking" => CompanionPose::Thinking,
        "caution" => CompanionPose::Caution,
        "celebrating" => CompanionPose::Celebrating,
        "idle" => CompanionPose::Idle,
        "writing" => CompanionPose::Writing,
        "handover" => CompanionPose::Handover,
        "curious" => CompanionPose::Curious,
        _ => CompanionPose::Explaining,
    }
}

fn mindmap_contains_id(node: &MindmapNode, target: &str) -> bool {
    if node.id == target {
        return true;
    }
    node.children.iter().any(|c| mindmap_contains_id(c, target))
}

fn is_meta_chatter(text: &str) -> bool {
    let t = text.trim();
    t.starts_with("Step ")
        || t.contains("已提交")
        || t.contains("等待用户点击")
        || t.contains("请点击下一步")
        || t.contains("已为你创建卡片")
        || t.contains("已更新画布卡片")
        || t.contains("已拉起")
}

fn parse_flashcard_item(obj: &Value, index: usize) -> Option<FlashcardItem> {
    let term = obj.get("term").and_then(|v| v.as_str())?.trim().to_string();
    let meaning = obj.get("meaning").and_then(|v| v.as_str())?.trim().to_string();
    if term.is_empty() || meaning.is_empty() {
        return None;
    }
    let id = obj
        .get("id")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from)
        .unwrap_or_else(|| format!("card-{}", index + 1));
    let phonetic = obj
        .get("phonetic")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from);
    let part_of_speech = obj
        .get("partOfSpeech")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from);
    let explanation = obj
        .get("explanation")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .unwrap_or("")
        .to_string();
    let example = obj
        .get("example")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from);
    let example_translation = obj
        .get("exampleTranslation")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from);
    let distractors: Vec<String> = obj
        .get("distractors")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|x| x.as_str().map(|s| s.trim().to_string()))
                .filter(|s| !s.is_empty())
                .collect()
        })
        .unwrap_or_default();
    let image_url = obj
        .get("imageUrl")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from);
    let illustration_svg = obj
        .get("illustrationSvg")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| s.contains("<svg") && s.contains("</svg>"))
        .map(String::from);
    let tags: Vec<String> = obj
        .get("tags")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|x| x.as_str().map(|s| s.trim().to_string()))
                .filter(|s| !s.is_empty())
                .collect()
        })
        .unwrap_or_default();
    Some(FlashcardItem {
        id,
        term,
        phonetic,
        part_of_speech,
        meaning,
        explanation,
        example,
        example_translation,
        distractors,
        image_url,
        illustration_svg,
        tags,
        interval_days: 0.0,
        ease_factor: 2.5,
        repetitions: 0,
        next_review_at: Some(Utc::now()),
        mastery: "new".into(),
    })
}

fn upsert_mindmap_recursive(node: &mut MindmapNode, parent_id: &str, new_child: MindmapNode) -> bool {
    if node.id == parent_id {
        if let Some(existing) = node.children.iter_mut().find(|c| c.id == new_child.id) {
            existing.text = new_child.text;
            existing.note = new_child.note;
        } else {
            node.children.push(new_child);
        }
        return true;
    }
    for child in &mut node.children {
        if upsert_mindmap_recursive(child, parent_id, new_child.clone()) {
            return true;
        }
    }
    false
}

fn parse_ask_user_options(val: Option<&Value>) -> Vec<AskUserOption> {
    val.and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|item| {
                    let label = item
                        .get("label")
                        .and_then(|s| s.as_str())
                        .or_else(|| item.as_str())?
                        .trim();
                    if label.is_empty() {
                        return None;
                    }
                    let description = item
                        .get("description")
                        .and_then(|s| s.as_str())
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(String::from);
                    Some(AskUserOption {
                        label: label.to_string(),
                        description,
                    })
                })
                .collect()
        })
        .unwrap_or_default()
}

fn parse_ask_user_questions(val: Option<&Value>) -> Vec<AskUserQuestionItem> {
    val.and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .enumerate()
                .filter_map(|(idx, item)| {
                    let question = item
                        .get("question")
                        .or_else(|| item.get("prompt"))
                        .and_then(|s| s.as_str())
                        .or_else(|| item.as_str())?
                        .trim();
                    if question.is_empty() {
                        return None;
                    }
                    let id = item
                        .get("id")
                        .and_then(|s| s.as_str())
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(String::from)
                        .unwrap_or_else(|| format!("q-{}", idx + 1));
                    let hint = item
                        .get("hint")
                        .and_then(|s| s.as_str())
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(String::from);
                    let placeholder = item
                        .get("placeholder")
                        .and_then(|s| s.as_str())
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(String::from);
                    let options = parse_ask_user_options(item.get("options"));
                    let allow_multiple = item
                        .get("allowMultiple")
                        .and_then(|v| v.as_bool())
                        .unwrap_or(false);
                    let allow_custom = item
                        .get("allowCustom")
                        .and_then(|v| v.as_bool())
                        .unwrap_or(true);
                    Some(AskUserQuestionItem {
                        id,
                        question: question.to_string(),
                        hint,
                        options,
                        allow_multiple,
                        allow_custom,
                        placeholder,
                    })
                })
                .take(8)
                .collect()
        })
        .unwrap_or_default()
}

pub(crate) fn strip_html_tags(input: &str) -> String {
    let mut out = String::with_capacity(input.len().min(32_000));
    let mut in_tag = false;
    for ch in input.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => {
                in_tag = false;
                out.push(' ');
            }
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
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
