use crate::{max_tokens_for_effort, AcademyRuntime, RuntimeEvent, TelemetryStats};
use chrono::Utc;
use futures_util::StreamExt;
use kernel_llm::types::*;
use kernel_tools::{StudyToolContext, StudyUiEffect};
use kernel_vault::{
    CanvasDocument, CompanionPose, FocusState, SessionMessage, TeachingMode,
};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use tokio::sync::{mpsc, RwLock};
use tokio_util::sync::CancellationToken;

/// Speculative one-step look-ahead result. It is bound to one exact
/// (notebook, session) turn key and is only consumed when the live view, session
/// and canvas revision still match.
#[derive(Debug, Clone)]
pub(crate) struct PrefetchBuffer {
    pub(crate) turn_key: String,
    pub(crate) base_canvas_rev: u64,
    pub(crate) resulting_document: CanvasDocument,
    pub(crate) resulting_focus: FocusState,
    /// Complete per-session LLM history after the prefetched step, including the
    /// synthetic next-step user prompt, assistant message and tool results.
    pub(crate) resulting_history: Vec<Message>,
    pub(crate) resulting_mode: TeachingMode,
    pub(crate) recorded_events: Vec<RuntimeEvent>,
    pub(crate) resulting_telemetry: TelemetryStats,
    pub(crate) assistant_text: String,
    pub(crate) assistant_reasoning: String,
    pub(crate) tool_session_msgs: Vec<SessionMessage>,
}

impl AcademyRuntime {
    #[allow(clippy::too_many_arguments)]
    pub(crate) async fn maybe_spawn_prefetch(
        self: &Arc<Self>,
        turn_key: String,
        mode: TeachingMode,
        base_doc: CanvasDocument,
        base_focus: FocusState,
        base_history: Vec<Message>,
        notify_tx: mpsc::Sender<RuntimeEvent>,
    ) {
        self.invalidate_prefetch().await;
        let cfg = self.config.read().await.clone();
        if !cfg.prefetch_next_step {
            return;
        }
        let cancel = CancellationToken::new();
        *self.prefetch_cancel.write().await = Some(cancel.clone());

        let base_rev = base_doc.revision;
        let base_epoch = self.history_epoch.load(Ordering::SeqCst);
        let base_telemetry = self.telemetry.read().await.clone();

        let runtime = Arc::clone(self);
        tokio::spawn(async move {
            let shadow_ws = runtime.vault.notebook_workspace_dir(&base_doc.id);
            let shadow_doc = Arc::new(RwLock::new(base_doc.clone()));
            let shadow_focus = Arc::new(RwLock::new(base_focus.clone()));
            let shadow_ctx = StudyToolContext {
                document: Arc::clone(&shadow_doc),
                skills: Arc::clone(&runtime.skills),
                current_focus: Arc::clone(&shadow_focus),
                auth: Arc::clone(&runtime.auth),
                http: runtime.http.clone(),
                workspace_root: shadow_ws,
                approval_gate: Arc::clone(&runtime.approval_gate),
                // Speculative runs never prompt and never run real side effects.
                approval_tx: None,
                ask_user_gate: Arc::clone(&runtime.ask_user_gate),
                ask_user_tx: None,
                llm: None,
                active_provider: cfg.provider.clone(),
                active_model: cfg.model.clone(),
                web_search_provider: cfg.web_search_provider.clone(),
                swarm_tx: None,
                cards_inserted_this_step: Arc::new(AtomicUsize::new(0)),
                nodes_inserted_this_step: Arc::new(AtomicUsize::new(0)),
                prefetch: true,
            };

            let mut shadow_history = base_history;
            let next_prompt = Message::user(
                "继续下一步（Step 推演），请只推进一个最小认知增量后调用 commit_step。",
            );
            shadow_history.push(next_prompt);

            let req = GenerateRequest {
                provider: cfg.provider.clone(),
                model: cfg.model.clone(),
                messages: shadow_history.clone(),
                tools: runtime.tools.schemas_for_mode(mode),
                max_tokens: max_tokens_for_effort(cfg.reasoning_effort),
                reasoning_effort: cfg.reasoning_effort,
                session_id: Some(turn_key.clone()),
            };

            let Ok(mut stream) = runtime.llm.stream(req, cancel.clone()).await else {
                return;
            };

            let mut recorded_events = Vec::new();
            let mut blk = BlockAssembler::default();
            let mut assistant_text = String::new();
            let mut assistant_reasoning = String::new();
            while let Some(item) = stream.next().await {
                if cancel.is_cancelled() {
                    return;
                }
                match item {
                    Ok(chunk) => {
                        blk.push(&chunk);
                        match &chunk {
                            StreamChunk::TextDelta { delta, .. } => {
                                assistant_text.push_str(delta);
                                recorded_events.push(RuntimeEvent::TextDelta {
                                    delta: delta.clone(),
                                });
                            }
                            StreamChunk::ReasoningDelta { delta, .. } => {
                                assistant_reasoning.push_str(delta);
                                recorded_events.push(RuntimeEvent::ReasoningDelta {
                                    delta: delta.clone(),
                                });
                            }
                            _ => {}
                        }
                    }
                    // A mid-stream failure must discard the speculative buffer
                    // instead of being treated as a complete assistant message.
                    Err(_) => return,
                }
            }
            if cancel.is_cancelled() {
                return;
            }

            let assistant_msg = blk.into_message();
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
            // Same ordering guarantee as a real turn: concluding tools run last so
            // stage_point_and_say has already populated the bubble before the snapshot.
            tool_calls.sort_by_key(|(_, name, _)| {
                if name == "commit_step" || name == "handover_control" {
                    1u8
                } else {
                    0u8
                }
            });
            shadow_history.push(assistant_msg);

            let mut committed = false;
            let mut handover = false;
            let mut lesson_completed = false;
            let mut tool_session_msgs: Vec<SessionMessage> = Vec::new();
            for (tc_id, tc_name, tc_args) in tool_calls {
                if cancel.is_cancelled() {
                    return;
                }
                let outcome = runtime
                    .tools
                    .execute_one_allowed(&tc_id, &tc_name, &tc_args, &shadow_ctx, mode)
                    .await;
                if outcome.concludes_turn {
                    committed = true;
                }
                if outcome.suppress_prefetch && !outcome.lesson_completed {
                    handover = true;
                }
                if outcome.lesson_completed {
                    lesson_completed = true;
                }
                if let Some(effect) = &outcome.ui_effect {
                    recorded_events.push(RuntimeEvent::UiEffect {
                        effect: effect.clone(),
                    });
                }
                shadow_history.push(Message::tool_result(
                    &outcome.tool_call_id,
                    &outcome.content,
                    outcome.is_error,
                ));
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
                    timeline: Vec::new(),
                    created_at: Utc::now(),
                });
                recorded_events.push(RuntimeEvent::ToolFinished { outcome });
            }

            // Mirror the real turn's final narration sync so replaying the prefetched
            // step produces the same bubble/focus as a slow turn.
            let mut final_doc = shadow_doc.read().await.clone();
            let mut final_focus = shadow_focus.read().await.clone();
            let streamed_clean = assistant_text.trim();
            if !streamed_clean.is_empty() {
                let current_len = final_focus
                    .bubble
                    .as_deref()
                    .map(|b| b.trim().chars().count())
                    .unwrap_or(0);
                let streamed_len = streamed_clean.chars().count();
                if current_len == 0 || streamed_len > current_len + 16 {
                    let synced = streamed_clean.to_string();
                    final_focus.bubble = Some(synced.clone());
                    if lesson_completed {
                        final_focus.pose = CompanionPose::Celebrating;
                    }
                    if committed {
                        if let Some(last) = final_doc.steps.last_mut() {
                            last.focus.bubble = Some(synced.clone());
                            if lesson_completed {
                                last.focus.pose = CompanionPose::Celebrating;
                            }
                        }
                    }
                    recorded_events.push(RuntimeEvent::UiEffect {
                        effect: StudyUiEffect::PointAndSay {
                            target_card_id: final_focus.target_card_id.clone(),
                            pose: final_focus.pose,
                            bubble: synced,
                        },
                    });
                }
            }

            let mut tel = base_telemetry;
            tel.turn_count += 1;
            tel.step_count += 1;
            recorded_events.push(RuntimeEvent::Telemetry { stats: tel.clone() });
            recorded_events.push(RuntimeEvent::TurnFinished {
                step_committed: committed,
                handover,
                lesson_completed,
            });

            // Discard the speculative buffer if the user changed view/session or edited
            // the canvas while we were thinking. `set_document` bumps the epoch on view
            // changes, so this is the central guard against polluting another session.
            if cancel.is_cancelled() || runtime.history_epoch.load(Ordering::SeqCst) != base_epoch {
                return;
            }
            {
                let live = runtime.document.read().await;
                if live.id != base_doc.id
                    || live.active_session_id != base_doc.active_session_id
                    || live.revision != base_rev
                {
                    return;
                }
            }
            *runtime.prefetch_slot.write().await = Some(PrefetchBuffer {
                turn_key,
                base_canvas_rev: base_rev,
                resulting_document: final_doc,
                resulting_focus: final_focus,
                resulting_history: shadow_history,
                resulting_mode: mode,
                recorded_events,
                resulting_telemetry: tel,
                assistant_text,
                assistant_reasoning,
                tool_session_msgs,
            });
            let _ = notify_tx.send(RuntimeEvent::PrefetchStatus { ready: true }).await;
        });
    }
}
