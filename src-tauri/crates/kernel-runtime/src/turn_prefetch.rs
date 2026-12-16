//! Applies a consumed speculative prefetch buffer to the live runtime state.

use super::*;
use chrono::Utc;
use kernel_vault::SessionMessage;
use std::sync::Arc;
use tokio::sync::mpsc;
use uuid::Uuid;

impl AcademyRuntime {
    /// Applies a valid one-step speculative prefetch result to the live runtime state.
    /// Returns `true` when the buffer was consumed and the caller should return immediately.
    /// `None` is not returned for a stale buffer: stale buffers are dropped and normal
    /// turn execution continues after `invalidate_prefetch` in the caller.
    #[allow(clippy::too_many_arguments)]
    pub(crate) async fn try_apply_prefetched_turn(
        self: &Arc<Self>,
        is_next_step: bool,
        branch_parent_step: Option<u32>,
        user_prompt: &str,
        turn_key: String,
        origin_doc_id: String,
        origin_session_id: Option<String>,
        assistant_msg_id: Option<String>,
        tx: &mpsc::Sender<RuntimeEvent>,
        run_id: u64,
    ) -> bool {
        if is_next_step && branch_parent_step.is_none() {
            loop {
                let maybe_buf = self.prefetch_slot.write().await.take();
                if let Some(buf) = maybe_buf {
                let live_view = {
                    let live = self.document.read().await;
                    (live.id.clone(), live.active_session_id.clone(), live.revision)
                };
                if buf.turn_key == turn_key
                    && buf.prompt == user_prompt.trim()
                    && buf.base_canvas_rev == live_view.2
                    && buf.resulting_document.id == origin_doc_id
                    && buf.resulting_document.active_session_id == origin_session_id
                    && live_view.0 == origin_doc_id
                    && live_view.1 == origin_session_id
                {
                    self.emit_prefetch_update(crate::prefetch::PrefetchUpdate {
                        job_id: buf.job_id,
                        turn_key: buf.turn_key.clone(),
                        notebook_id: buf.resulting_document.id.clone(),
                        session_id: buf.resulting_document.active_session_id.clone(),
                        base_canvas_rev: buf.base_canvas_rev,
                        next_step_number: buf.next_step_number,
                        state: "consumed".into(),
                        prompt: buf.prompt.clone(),
                        reasoning: String::new(),
                        text: String::new(),
                        tools: Vec::new(),
                    })
                    .await;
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
                    let mut lesson_completed = false;
                    for ev in &recorded_events {
                        if let RuntimeEvent::TurnFinished {
                            lesson_completed: lc,
                            ..
                        } = ev
                        {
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
                            timeline: Vec::new(),
                            created_at: Utc::now(),
                        });
                        persisted.extend(tool_session_msgs);
                    }

                    // Promote the speculative result into the live global state AND the
                    // per-session conversation state (previously the latter was skipped,
                    // so the next slow turn silently lost the prefetched step).
                    let state_snapshot = {
                        let mut states = self.session_states.write().await;
                        let st = states.entry(turn_key.clone()).or_default();
                        st.history = resulting_history.clone();
                        st.teaching_mode = resulting_mode;
                        st.clone()
                    };
                    self.store_session_state(&turn_key, &state_snapshot);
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

                    for ev in recorded_events {
                        let _ = tx.send(ev).await;
                    }
                    self.clear_turn_cancel(&turn_key, run_id).await;
                    return true;
                }
                // Stale buffer was dropped; let the normal turn proceed unless a
                // matching in-flight job exists (handled below).
                continue;
                }

                // No finished buffer yet. If the learner pressed Next while the
                // background prefetch for this exact prompt/view/revision is still
                // running, join it instead of cancelling and redoing the whole turn.
                let active = self.prefetch_inflight.read().await.clone();
                let Some(active) = active else {
                    // Re-check slot: the job may have stored its buffer right after
                    // our take and before it cleared `prefetch_inflight`.
                    if self.prefetch_slot.read().await.is_some() {
                        continue;
                    }
                    break;
                };
                let (live_id, live_session, live_rev) = {
                    let live = self.document.read().await;
                    (
                        live.id.clone(),
                        live.active_session_id.clone(),
                        live.revision,
                    )
                };
                if live_id != origin_doc_id
                    || live_session != origin_session_id
                    || active.turn_key != turn_key
                    || active.prompt != user_prompt.trim()
                    || active.base_canvas_rev != live_rev
                    || active.notebook_id != live_id
                    || active.session_id != live_session
                {
                    break;
                }
                let mut done = active.done.clone();
                if *done.borrow() {
                    tokio::task::yield_now().await;
                    continue;
                }
                if done.changed().await.is_err() {
                    break;
                }
            }
        }
        false
    }
}
