//! Applies a consumed speculative prefetch buffer to the live runtime state.

use super::*;
use crate::prefetch::PrefetchTerminal;
use chrono::Utc;
use kernel_vault::{CanvasDocument, SessionMessage};
use std::sync::atomic::Ordering;
use std::sync::Arc;
use tokio::sync::mpsc;
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum PrefetchJoinOutcome {
    /// Prefetched buffer was consumed (or a joined job ended in error/discard after
    /// streaming live events or attaching). Caller must return without running a second turn.
    Handled,
    /// No matching prefetch was used; caller may proceed with a normal turn (after
    /// checking `cancel.is_cancelled()`).
    NotUsed,
}

// Read scripts and view-only changes may be saved without advancing revision.
// Refresh only snapshots from the same file and the same committed sequence.
fn refresh_step_prefix(draft: &mut CanvasDocument, live: &CanvasDocument) {
    if draft.stage_file_active_ids == live.stage_file_active_ids
        && draft.steps.len() >= live.steps.len()
        && draft.steps.iter().zip(&live.steps).all(|(a, b)| {
            a.step_index == b.step_index && a.canvas_rev == b.canvas_rev && a.created_at == b.created_at
        })
    {
        draft.steps[..live.steps.len()].clone_from_slice(&live.steps);
    }
}

impl AcademyRuntime {
    async fn cancel_joined_job(&self, job_id: u64) {
        let mut owner = self.prefetch_cancel.write().await;
        let ours = self.prefetch_inflight.read().await.as_ref().is_some_and(|job| job.job_id == job_id)
            || self.prefetch_slot.read().await.as_ref().is_some_and(|buf| buf.job_id == job_id);
        if ours {
            self.retire_prefetch_locked(&mut owner, "cancelled").await;
        }
    }

    /// Applies a valid one-step speculative prefetch result to the live runtime state,
    /// or live-attaches to an identical in-flight prefetch job so deltas stream immediately
    /// without starting a duplicate LLM turn.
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
        cancel: &CancellationToken,
    ) -> PrefetchJoinOutcome {
        if cancel.is_cancelled() {
            return PrefetchJoinOutcome::NotUsed;
        }
        if is_next_step && branch_parent_step.is_none() {
            let mut emitted_turn_started = false;
            let mut joined = None;
            loop {
                if cancel.is_cancelled() {
                    if let Some(job_id) = joined {
                        self.cancel_joined_job(job_id).await;
                    }
                    return PrefetchJoinOutcome::NotUsed;
                }
                // Peek only. Keep the slot visible to invalidation through TurnStarted
                // and the save queue. Never wait for channel capacity under a state lock.
                let ready = {
                    let view = self.document.read().await;
                    if view.id != origin_doc_id || view.active_session_id != origin_session_id {
                        break;
                    }
                    let _owner = self.prefetch_cancel.read().await;
                    let slot = self.prefetch_slot.read().await;
                    if let Some(buf) = slot.as_ref() {
                        if joined.is_some_and(|id| id != buf.job_id)
                            || buf.turn_key != turn_key || buf.prompt != user_prompt.trim()
                            || buf.base_canvas_rev != view.revision
                            || buf.base_epoch != self.history_epoch.load(Ordering::SeqCst)
                            || buf.resulting_document.id != origin_doc_id
                            || buf.resulting_document.active_session_id != origin_session_id
                        {
                            break;
                        }
                        Some((buf.job_id, buf.resulting_telemetry.turn_count))
                    } else {
                        None
                    }
                };
                if let Some((job_id, turn)) = ready {
                    if !emitted_turn_started {
                        tokio::select! {
                            biased;
                            _ = cancel.cancelled() => {
                                self.cancel_joined_job(job_id).await;
                                return PrefetchJoinOutcome::NotUsed;
                            }
                            _ = tx.send(RuntimeEvent::TurnStarted { turn }) => {}
                        }
                        emitted_turn_started = true;
                    }
                    let serial = tokio::select! {
                        biased;
                        _ = cancel.cancelled() => {
                            self.cancel_joined_job(job_id).await;
                            return PrefetchJoinOutcome::NotUsed;
                        }
                        guard = self.save_gate.lock() => guard,
                    };
                    let live = self.document.read().await;
                    let maybe_buf = {
                        let mut owner = self.prefetch_cancel.write().await;
                        let mut slot = self.prefetch_slot.write().await;
                        let taken = slot.take_if(|buf| buf.job_id == job_id);
                        if taken.is_some() { *owner = None; }
                        taken
                    };
                    if let Some(mut buf) = maybe_buf {
                        buf.refresh_revisions();
                        let consumed = buf.record_update("consumed");
                        let timeline = PrefetchChatProjection::completed(&buf, 0).entries;
                        let mut resulting_document = buf.resulting_document;
                        let resulting_focus = buf.resulting_focus;
                        let mut conversation = buf.conversation;
                        let resulting_mode = buf.resulting_mode;
                        let mut recorded_events = buf.recorded_events;
                        let attached_run_id = buf.attached_run_id;
                        let resulting_telemetry = buf.resulting_telemetry;
                        let assistant_text = buf.assistant_text;
                        let assistant_reasoning = buf.assistant_reasoning;
                        let tool_session_msgs = buf.tool_session_msgs;

                        let asst_id = assistant_msg_id
                            .unwrap_or_else(|| format!("a-bg-{}", &Uuid::new_v4().to_string()[..8]));
                        let mut lesson_completed = false;
                        let mut launched_stage = None;
                        for item in &recorded_events {
                            match &item.event {
                                RuntimeEvent::TurnFinished {
                                    lesson_completed: lc,
                                    ..
                                } if *lc => {
                                    lesson_completed = true;
                                }
                                RuntimeEvent::UiEffect {
                                    effect: StudyUiEffect::OpenStage { stage, .. },
                                } => {
                                    launched_stage = Some(*stage);
                                }
                                _ => {}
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
                                launched_stage,
                                is_lesson_completed: if lesson_completed { Some(true) } else { None },
                                next_suggestions: resulting_document
                                    .steps
                                    .last()
                                    .map(|s| s.next_suggestions.clone())
                                    .filter(|v| !v.is_empty()),
                                thinking_duration_sec: buf.thinking_duration_sec,
                                timeline,
                                turn_recovery: None,
                                attachments: Vec::new(),
                                created_at: Utc::now(),
                            });
                            persisted.extend(tool_session_msgs);
                        }

                        // TurnStarted may have yielded. Validate and commit in the same
                        // critical section as set_document before publishing any UI effects.
                        if cancel.is_cancelled()
                            || buf.base_epoch != self.history_epoch.load(Ordering::SeqCst)
                            || live.id != origin_doc_id || live.active_session_id != origin_session_id
                            || live.revision != buf.base_canvas_rev
                            || kernel_tools::mainline_has_branches(&live, origin_session_id.as_deref())
                        {
                            drop(live);
                            drop(serial);
                            let mut discarded = consumed;
                            discarded.state = "discarded".into();
                            discarded.reason = Some(if cancel.is_cancelled() { "cancelled" } else { "stale-view" }.into());
                            self.emit_prefetch_update(discarded).await;
                            if cancel.is_cancelled() {
                                return PrefetchJoinOutcome::NotUsed;
                            }
                            break;
                        }
                        // Equal-revision saves can refresh read scripts or camera
                        // snapshots while the worker constructs only the new tail.
                        refresh_step_prefix(&mut resulting_document, &live);
                        for item in &mut recorded_events {
                            if let RuntimeEvent::UiEffect {
                                effect: StudyUiEffect::CanvasMutated { document, .. },
                            } = &mut item.event {
                                refresh_step_prefix(document, &live);
                            }
                        }
                        let mut next = live.clone();
                        drop(live);
                        crate::prefetch::chat::consume_chat(&mut next, &buf.prompt);
                        Self::turn_doc_update(
                            &resulting_document, Some(&buf.source.doc), origin_session_id.as_deref(),
                            launched_stage, Some(resulting_mode), &persisted,
                        )(&mut next);
                        let next = match self.persist_vault_snapshot(next).await {
                            Ok(saved) => saved,
                            Err(reason) => {
                                drop(serial);
                                let mut failed = consumed;
                                failed.state = "failed".into();
                                failed.reason = Some("save-failed".into());
                                self.emit_prefetch_update(failed).await;
                                self.finish_unsaved_turn(&turn_key, run_id, &cancel, &tx, reason).await;
                                return PrefetchJoinOutcome::Handled;
                            }
                        };
                        // Replay must not undo the merge on the next frontend save.
                        for item in &mut recorded_events {
                            if let RuntimeEvent::UiEffect {
                                effect: StudyUiEffect::CanvasMutated { document, .. },
                            } = &mut item.event {
                                document.topics.clone_from(&next.topics);
                                document.focus_lessons.clone_from(&next.focus_lessons);
                                document.schedules.clone_from(&next.schedules);
                                document.title.clone_from(&next.title);
                            }
                        }
                        let mut live = self.document.write().await;
                        *live = next;
                        *self.history.write().await = conversation.history.clone();
                        *self.focus.write().await = resulting_focus;
                        *self.telemetry.write().await = resulting_telemetry.clone();
                        drop(live);
                        // The vault write is the commit point. A late Stop cannot
                        // leave the session cache behind its durable document.
                        conversation.teaching_mode = resulting_mode;
                        self.session_states.write().await.insert(turn_key.clone(), conversation.clone());
                        self.session_telemetry
                            .write()
                            .await
                            .insert(turn_key.clone(), resulting_telemetry.clone());
                        drop(serial);
                        self.emit_prefetch_update(consumed).await;
                        self.store_session_state(&turn_key).await;
                        self.append_session_jsonl("user/message", &serde_json::json!({ "text": user_prompt })).await;
                        for msg in conversation.history.iter().skip(buf.generated_start) {
                            if matches!(msg.role, kernel_llm::types::MessageRole::Assistant) {
                                self.append_session_jsonl("assistant/message",
                                    &serde_json::to_value(msg).unwrap_or_default()).await;
                            }
                        }
                        for (stats, usage) in buf.round_stats {
                            self.persist_telemetry(&turn_key, &stats, usage.as_ref(), Some(&origin_doc_id)).await;
                        }
                        let skip_live_sent = attached_run_id == Some(run_id);
                        for item in recorded_events {
                            if skip_live_sent && item.sent_live {
                                continue;
                            }
                            let _ = tx.send(item.event).await;
                        }
                        self.clear_turn_cancel(&turn_key, run_id).await;
                        return PrefetchJoinOutcome::Handled;
                    }
                    // Invalidation already reported the terminal event.
                    break;
                }

                // No finished buffer yet. If the learner pressed Next while the
                // background prefetch for this exact prompt/view/revision is still
                // running, attach live and join it instead of cancelling and redoing
                // the whole turn.
                // A joined worker has already reported Ready. An empty slot
                // now means it was retired. Never attach this run to a successor.
                if joined.is_some() { break; }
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
                    || active.base_epoch != self.history_epoch.load(Ordering::SeqCst)
                    || active.base_canvas_rev != live_rev
                    || active.notebook_id != live_id
                    || active.session_id != live_session
                    || active.cancel.is_cancelled()
                {
                    break;
                }
                if !emitted_turn_started {
                    tokio::select! {
                        biased;
                        _ = cancel.cancelled() => {
                            self.cancel_joined_job(active.job_id).await;
                            return PrefetchJoinOutcome::NotUsed;
                        }
                        _ = tx.send(RuntimeEvent::TurnStarted { turn: active.turn_number }) => {}
                    }
                    emitted_turn_started = true;
                }
                let join = async {
                    active.live.lock().await.attach(run_id, tx.clone()).await;
                    let mut done = active.done.clone();
                    let result = done.wait_for(|state| state.is_some()).await;
                    result.ok().and_then(|state| state.clone())
                };
                let terminal = tokio::select! {
                    biased;
                    _ = cancel.cancelled() => {
                        self.cancel_joined_job(active.job_id).await;
                        return PrefetchJoinOutcome::NotUsed;
                    }
                    _ = active.cancel.cancelled() => break,
                    terminal = join => match terminal {
                        Some(terminal) => terminal,
                        None => break,
                    },
                };
                match terminal {
                    PrefetchTerminal::Ready => {
                        joined = Some(active.job_id);
                        continue;
                    }
                    PrefetchTerminal::Failed { reason } => {
                        let _ = tx
                            .send(RuntimeEvent::Error {
                                message: if reason == "thinking-limit" {
                                    "下一步思考达到输出上限，未能完成讲解。可点击重试继续。".into()
                                } else {
                                    format!("下一步预取失败：{reason}")
                                },
                            })
                            .await;
                        let _ = tx
                            .send(RuntimeEvent::TurnFinished {
                                step_committed: false,
                                handover: false,
                                lesson_completed: false,
                            })
                            .await;
                        self.clear_turn_cancel(&turn_key, run_id).await;
                        return PrefetchJoinOutcome::Handled;
                    }
                    PrefetchTerminal::Discarded { .. } => break,
                }
            }
            // An attached turn already emitted TurnStarted, even if its first
            // delta never arrived. Never fall through and start a second turn.
            if emitted_turn_started && !cancel.is_cancelled() {
                let _ = tx.send(RuntimeEvent::Error {
                    message: "后台预取已中止，请重试下一步".into(),
                }).await;
                let _ = tx.send(RuntimeEvent::TurnFinished {
                    step_committed: false,
                    handover: false,
                    lesson_completed: false,
                }).await;
                self.clear_turn_cancel(&turn_key, run_id).await;
                return PrefetchJoinOutcome::Handled;
            }
        }
        PrefetchJoinOutcome::NotUsed
    }
}
