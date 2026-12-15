use crate::sessions::concierge_turn_key;
use crate::visual_feedback::strip_visual_inspect_images;
use crate::{AcademyRuntime, RuntimeEvent, TurnImageInput};
use chrono::Utc;
use futures_util::StreamExt;
use kernel_llm::types::*;
use kernel_tools::{
    AskUserRequest, CommandApprovalRequest, StudyToolContext, SwarmUpdateEvent,
};
use kernel_vault::{SessionMessage, TeachingMode};
use std::sync::atomic::AtomicUsize;
use std::sync::Arc;
use tokio::sync::{mpsc, RwLock};
use uuid::Uuid;

impl AcademyRuntime {
    /// Runs a dedicated Notebook Hub Study Concierge turn (isolated from teaching session history).
    /// Supports both interactive user Concierge threads AND background System Concierge auto-sync!
    pub async fn run_concierge_turn(
        self: &Arc<Self>,
        user_prompt: String,
        notebook_id: Option<String>,
        concierge_session_id: Option<String>,
        is_system: bool,
        assistant_msg_id: Option<String>,
        images: Option<Vec<TurnImageInput>>,
        tx: mpsc::Sender<RuntimeEvent>,
    ) {
        let cfg = self.config.read().await.clone();
        let origin_doc_id = match notebook_id {
            Some(id) => id,
            None => self.document.read().await.id.clone(),
        };
        let effective_cid = concierge_session_id
            .clone()
            .unwrap_or_else(|| {
                if is_system {
                    "concierge-system".into()
                } else {
                    "concierge-academic".into()
                }
            });
        let turn_key = concierge_turn_key(&origin_doc_id, Some(&effective_cid));

        // Scoped cancellation: NEVER cancels any teaching session or any other concierge thread!
        let (run_id, cancel) = self.register_turn_cancel(&turn_key).await;

        let doc_snap = self.snapshot_turn_doc(&origin_doc_id, None).await;
        let turn_doc = Arc::new(RwLock::new(doc_snap.clone()));
        let turn_focus = Arc::new(RwLock::new(self.focus.read().await.clone()));
        let workspace_root = self.vault.notebook_workspace_dir(&doc_snap.id);

        let topics_str = if doc_snap.topics.is_empty() {
            "暂无（可调用 notebook_update_overview 规划）".to_string()
        } else {
            doc_snap
                .topics
                .iter()
                .map(|t| format!("{}({}/{},{})", t.title, t.completed, t.total, t.status))
                .collect::<Vec<_>>()
                .join("、")
        };
        let sessions_str = if doc_snap.sessions.is_empty() {
            "暂无已有讲解会话".to_string()
        } else {
            doc_snap
                .sessions
                .iter()
                .take(12)
                .map(|s| {
                    format!(
                        "`{}` 「{}」(舞台:{:?}, 消息:{}条)",
                        s.id,
                        s.title,
                        s.active_stage,
                        s.messages.len()
                    )
                })
                .collect::<Vec<_>>()
                .join("；")
        };
        let sched_str = if doc_snap.schedules.is_empty() {
            "暂无".to_string()
        } else {
            doc_snap
                .schedules
                .iter()
                .map(|s| format!("`{}` {}({})", s.id, s.title, s.schedule_label))
                .collect::<Vec<_>>()
                .join("、")
        };
        let sources_str = if doc_snap.sources.is_empty() {
            "暂无".to_string()
        } else {
            doc_snap
                .sources
                .iter()
                .map(|s| format!("`{}`({})", s.id, s.title))
                .collect::<Vec<_>>()
                .join("、")
        };

        let sys_role = if is_system {
            if doc_snap.topics.is_empty() && doc_snap.focus_lessons.is_empty() {
                "你是【系统学习管家】，正在为刚新建的笔记本初始化首页展示内容。请结合用户的学习目标与已附加资料（若已附加文件可先调用 `read_study_file` 或 PDF 截图工具 `read_pdf_pages` 了解大纲），立即调用 `notebook_update_overview` 规划并写入结构清晰的「学习进度模块 (`topics`)」与「重点课程 (`focusLessons`)」；若用户提到复习/抽查节奏，也可调用 `schedule_study_task` 安排学习任务。严禁主动拉起新讲解会话；完成后用 2~4 句简洁中文汇报首页已初始化的内容。"
            } else {
                "你是系统自动触发的【系统学习管家】，负责维护并同步本笔记本首页展示内容（进度模块、重点课程、学习任务）。请审视最新事件，立即调用 `notebook_update_overview` 更新对应主题的完成度 (`completed`/`status`) 与下一阶段推荐重点课程，如有必要也可调用 `schedule_study_task` 安排一条复习抽查任务，最后用 2~3 句简洁中文汇报首页已更新的内容（不要调起新会话）。"
            }
        } else {
            "你是「鲸鲸大学堂」笔记本的【教务处学习管家】。\n\
             【核心职责与铁律】\n\
             1. 你只负责「教务规划、更新首页进度与重点课程、安排定时学习任务/抽查、以及把讲解/转化任务布置派发下去」。\n\
             2. **严禁亲自讲解或亲自做转化任务！** 绝对不要在教务处对话框里长篇大论讲知识点、推导公式、写长笔记、或直接把用户上传的图片/PDF/文档转写整理成笔记。\n\
             3. 只要用户要求：讲解某个概念/题目、做自由画布/思维导图/Slide PPT/互动试卷/知识词卡、或者把刚上传的图片/照片/PDF/文档转化为学习笔记或精读，你必须立即调用 `notebook_create_session`（或若已有高度相关的旧会话则调用 `notebook_resume_session`），精准指定单一 `targetStage`（`canvas`/`mindmap`/`slide`/`exam`/`flashcard`/`socratic`/`none`）和最多 2 个必要 `skills`，并在 `initialPrompt` 里清晰交代任务要求与涉及的资料 ID（`sourceId`），把任务布置给专门的学习会话去执行！\n\
             4. 布置完会话后，只需用 1~2 句干练中文告知用户「已为你布置好 XX 专题会话，正在前往开讲/转化」。"
        };

        let sys_prompt = format!(
            "{sys_role}\n当前笔记本：《{}》\n\
             - 进度模块：{}\n\
             - 已有学习会话（可用 notebook_resume_session 调取）：{}\n\
             - 学习任务/定时抽查：{}\n\
             - 学习资料：{}\n\
             请回复精炼干练、条理清晰。",
            doc_snap.title,
            topics_str,
            sessions_str,
            sched_str,
            sources_str
        );

        let mut messages: Vec<Message> = vec![Message::system(sys_prompt)];
        // Load recent messages from the targeted ConciergeSession (or fallback legacy concierge_messages)
        let history_src: &[SessionMessage] = concierge_session_id
            .as_deref()
            .and_then(|cid| doc_snap.concierge_sessions.iter().find(|c| c.id == cid))
            .map(|c| c.messages.as_slice())
            .unwrap_or(&doc_snap.concierge_messages);
        let recent_start = history_src.len().saturating_sub(12);
        for m in &history_src[recent_start..] {
            if m.role == "user" {
                messages.push(Message::user(&m.text));
            } else if m.role == "assistant" && !m.text.trim().is_empty() {
                messages.push(Message {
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
        if attached_imgs.is_empty() {
            messages.push(Message::user(&user_prompt));
        } else {
            messages.push(Message::user_with_images(&user_prompt, attached_imgs));
        }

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

        // Concierge tools (web_search / web_fetch / ask_user, and any hidden dispatch
        // attempt) now go through the same approval gate as teaching turns.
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
            // Interactive Hub turns can ask the learner; automatic System Concierge
            // syncs must fail closed instead of blocking on an invisible prompt.
            approval_tx: if is_system { None } else { Some(approval_tx) },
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
        let concierge_tools = self.tools.schemas_for_mode(TeachingMode::Concierge);
        let mut accumulated_text = String::new();
        let mut tool_msgs: Vec<SessionMessage> = Vec::new();
        let mut visual_inspect_counts: std::collections::HashMap<String, u8> =
            std::collections::HashMap::new();
        let asst_msg_id = assistant_msg_id
            .unwrap_or_else(|| format!("cm-a-{}", &Uuid::new_v4().to_string()[..8]));

        for _sub in 0..10 {
            if cancel.is_cancelled() {
                break;
            }
            let req = GenerateRequest {
                provider: cfg.provider.clone(),
                model: cfg.model.clone(),
                messages: messages.clone(),
                tools: concierge_tools.clone(),
                max_tokens: 8192,
                reasoning_effort: cfg.reasoning_effort,
                session_id: Some(turn_key.clone()),
            };
            let mut stream_res = self.run_with_retry(req, cancel.clone()).await;
            if let Err(ref e) = stream_res {
                let err_lower = e.to_string().to_ascii_lowercase();
                if (err_lower.contains("image")
                    || err_lower.contains("vision")
                    || err_lower.contains("multimodal")
                    || err_lower.contains("unsupported"))
                    && strip_visual_inspect_images(&mut messages)
                {
                    let retry_req = GenerateRequest {
                        provider: cfg.provider.clone(),
                        model: cfg.model.clone(),
                        messages: messages.clone(),
                        tools: concierge_tools.clone(),
                        max_tokens: 8192,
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

            let mut blk = BlockAssembler::default();
            let mut announced_thinking = false;
            let mut stream_failed = false;
            while let Some(item) = stream.next().await {
                match item {
                    Ok(chunk) => {
                        blk.push(&chunk);
                        match &chunk {
                            StreamChunk::ReasoningDelta { delta, .. } => {
                                if !announced_thinking {
                                    announced_thinking = true;
                                    let _ = tx.send(RuntimeEvent::ThinkingStarted).await;
                                }
                                let _ = tx
                                    .send(RuntimeEvent::ReasoningDelta {
                                        delta: delta.clone(),
                                    })
                                    .await;
                            }
                            StreamChunk::TextDelta { delta, .. } => {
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

            let assistant_msg = blk.into_message();
            let tool_calls: Vec<(String, String, String)> = assistant_msg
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
            messages.push(assistant_msg);
            if tool_calls.is_empty() {
                break;
            }
            let mut executed_for_visual: Vec<(String, String)> = Vec::new();
            for (tc_id, tc_name, tc_args) in tool_calls {
                if cancel.is_cancelled() {
                    break;
                }
                let outcome = self
                    .tools
                    .execute_one_allowed(
                        &tc_id,
                        &tc_name,
                        &tc_args,
                        &tool_ctx,
                        TeachingMode::Concierge,
                    )
                    .await;
                if !outcome.is_error {
                    executed_for_visual.push((tc_name.clone(), tc_args.clone()));
                }
                if let Some(effect) = &outcome.ui_effect {
                    let _ = tx
                        .send(RuntimeEvent::UiEffect {
                            effect: effect.clone(),
                        })
                        .await;
                }
                tool_msgs.push(SessionMessage {
                    id: format!("cm-t-{}", outcome.tool_call_id),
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
                    timeline: Vec::new(),
                    created_at: Utc::now(),
                });
                messages.push(Message::tool_result(
                    &outcome.tool_call_id,
                    &outcome.content,
                    outcome.is_error,
                ));
                let _ = tx.send(RuntimeEvent::ToolFinished { outcome }).await;
            }
            let tdoc_snap = turn_doc.read().await.clone();
            self.persist_concierge_doc_update(
                &tdoc_snap,
                &origin_doc_id,
                Some(&effective_cid),
                is_system,
                &[],
            )
            .await;
            if !cancel.is_cancelled() && !executed_for_visual.is_empty() {
                let visual_msgs = self
                    .collect_visual_feedback_messages(
                        &executed_for_visual,
                        &tdoc_snap,
                        &mut visual_inspect_counts,
                        &tx,
                    )
                    .await;
                if !visual_msgs.is_empty() {
                    messages.extend(visual_msgs);
                }
            }
        }

        // Stopped/replaced concierge turns must not overwrite newer state or fire a late
        // TurnFinished (the Hub clears its running flags on cancel itself).
        if cancel.is_cancelled() {
            self.clear_turn_cancel(&turn_key, run_id).await;
            return;
        }

        // Durably persist final concierge reply + overview updates even if user switched notebooks!
        let mut final_msgs = Vec::new();
        if !accumulated_text.trim().is_empty() || !tool_msgs.is_empty() {
            final_msgs.push(SessionMessage {
                id: asst_msg_id,
                role: "assistant".into(),
                text: accumulated_text,
                reasoning: None,
                tool_name: None,
                is_error: None,
                branch_label: None,
                launched_stage: None,
                is_lesson_completed: None,
                next_suggestions: None,
                thinking_duration_sec: None,
                timeline: Vec::new(),
                created_at: Utc::now(),
            });
            final_msgs.extend(tool_msgs);
        }
        let final_tdoc = turn_doc.read().await.clone();
        self.persist_concierge_doc_update(
            &final_tdoc,
            &origin_doc_id,
            Some(&effective_cid),
            is_system,
            &final_msgs,
        )
        .await;
        self.clear_turn_cancel(&turn_key, run_id).await;

        let _ = tx
            .send(RuntimeEvent::TurnFinished {
                step_committed: false,
                handover: false,
                lesson_completed: false,
            })
            .await;
    }
}
