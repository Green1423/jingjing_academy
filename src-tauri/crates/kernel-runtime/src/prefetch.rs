use crate::{max_tokens_for_effort, AcademyRuntime, RuntimeEvent, TelemetryStats};
use chrono::Utc;
use futures_util::StreamExt;
use kernel_llm::types::*;
use kernel_tools::{StudyToolContext, ToolRole};
use kernel_vault::{
    CanvasDocument, FocusState, SessionMessage, TeachingMode,
};
use crate::turn::ToolLoopBreaker;
use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use tokio::sync::RwLock;
use tokio_util::sync::CancellationToken;

/// Speculative one-step look-ahead result. It is bound to one exact
/// (notebook, session) turn key and is only consumed when the live view, session
/// and canvas revision still match.
#[derive(Debug, Clone)]
pub(crate) struct PrefetchBuffer {
    pub(crate) job_id: u64,
    pub(crate) turn_key: String,
    /// Exact next-step prompt this buffer was generated for. It is only consumed
    /// when the learner's Next action sends the identical prompt.
    pub(crate) prompt: String,
    pub(crate) base_canvas_rev: u64,
    pub(crate) next_step_number: u32,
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

/// A currently-running speculative next-step job. `Next` arriving while the
/// learner's next Step is still being generated joins this job (same turn key,
/// prompt, view and base revision) instead of cancelling it and starting a
/// duplicate real turn from scratch.
pub(crate) struct PrefetchInflight {
    pub(crate) job_id: u64,
    pub(crate) turn_key: String,
    pub(crate) prompt: String,
    pub(crate) base_canvas_rev: u64,
    pub(crate) notebook_id: String,
    pub(crate) session_id: Option<String>,
    pub(crate) next_step_number: u32,
    /// Becomes `true` once the speculative job has stored or discarded its result.
    pub(crate) done: tokio::sync::watch::Receiver<bool>,
}

/// Backend guard: Step follow-up forks are not speculation targets. Delegated
/// teaching-task classrooms may precompute their next Step; that shadow context
/// carries `is_teaching_branch` so the existing one-Step/finality guards apply.
fn view_is_followup_branch(view: Option<&serde_json::Value>) -> bool {
    let Some(state) = view else { return false };
    let has_parent = state
        .get("branchParentSessionId")
        .and_then(|parent| parent.as_str())
        .is_some_and(|parent| !parent.is_empty());
    // Mainline and delegated teaching-task classrooms are allowed to
    // speculatively generate their next Step (the shadow context carries the
    // teaching-task finality guard). Only Step follow-ups are ineligible.
    // Missing branchKind on a legacy fork means step-followup, matching the
    // frontend sessionBranchKind fallback.
    has_parent && state.get("branchKind").and_then(|kind| kind.as_str()) != Some("teaching-task")
}

#[cfg(test)]
mod tests {
    use super::PrefetchUpdate;

    #[test]
    fn only_step_followup_branches_are_excluded_from_backend_prefetch() {
        use super::view_is_followup_branch;
        use serde_json::json;
        assert!(view_is_followup_branch(Some(&json!({ "branchParentSessionId": "main-1" }))));
        assert!(view_is_followup_branch(Some(&json!({ "branchKind": "step-followup", "branchParentSessionId": "main-1" }))));
        assert!(!view_is_followup_branch(Some(&json!({ "branchKind": "teaching-task", "branchParentSessionId": "main-1" }))));
        assert!(view_is_followup_branch(Some(&json!({ "branchKind": "step-followup", "branchParentSessionId": "teaching-1" }))));
        assert!(!view_is_followup_branch(Some(&json!({ "branchParentSessionId": "" }))));
        assert!(!view_is_followup_branch(Some(&json!({ "stepMode": true }))));
        assert!(!view_is_followup_branch(None));
    }

    #[test]
    fn prefetch_lifecycle_event_is_metadata_only() {
        let update = PrefetchUpdate {
            job_id: 7,
            turn_key: "session:nb:main".into(),
            notebook_id: "nb".into(),
            session_id: Some("main".into()),
            base_canvas_rev: 12,
            next_step_number: 6,
            state: "ready".into(),
            prompt: "继续下一步".into(),
        };
        let json = serde_json::to_value(&update).unwrap();
        let object = json.as_object().unwrap();
        assert_eq!(object.get("nextStepNumber").and_then(|v| v.as_u64()), Some(6));
        assert_eq!(object.get("state").and_then(|v| v.as_str()), Some("ready"));
        for hidden in ["reasoning", "text", "tools"] {
            assert!(!object.contains_key(hidden), "draft field leaked: {hidden}");
        }
    }
}

/// Minimal lifecycle signal for a finished speculation. Draft reasoning, tool
/// transcripts and prose never cross this boundary; only metadata is exposed so
/// the Step bar can show a ready candidate. The full turn is replayed when the
/// learner chooses the candidate and the buffer is consumed.
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrefetchUpdate {
    pub job_id: u64,
    pub turn_key: String,
    pub notebook_id: String,
    pub session_id: Option<String>,
    pub base_canvas_rev: u64,
    pub next_step_number: u32,
    /// queued | ready | discarded | consumed
    pub state: String,
    pub prompt: String,
}

#[derive(Debug, Clone)]
struct PrefetchMeta {
    job_id: u64,
    turn_key: String,
    notebook_id: String,
    session_id: Option<String>,
    base_canvas_rev: u64,
    next_step_number: u32,
    prompt: String,
}

impl PrefetchMeta {
    fn update(&self, state: &str) -> PrefetchUpdate {
        PrefetchUpdate {
            job_id: self.job_id,
            turn_key: self.turn_key.clone(),
            notebook_id: self.notebook_id.clone(),
            session_id: self.session_id.clone(),
            base_canvas_rev: self.base_canvas_rev,
            next_step_number: self.next_step_number,
            state: state.to_string(),
            prompt: self.prompt.clone(),
        }
    }
}

impl PrefetchBuffer {
    pub(crate) fn record_update(&self, state: &str) -> PrefetchUpdate {
        PrefetchUpdate {
            job_id: self.job_id,
            turn_key: self.turn_key.clone(),
            notebook_id: self.resulting_document.id.clone(),
            session_id: self.resulting_document.active_session_id.clone(),
            base_canvas_rev: self.base_canvas_rev,
            next_step_number: self.next_step_number,
            state: state.to_string(),
            prompt: self.prompt.clone(),
        }
    }
}

impl PrefetchInflight {
    pub(crate) fn record_update(&self, state: &str) -> PrefetchUpdate {
        PrefetchUpdate {
            job_id: self.job_id,
            turn_key: self.turn_key.clone(),
            notebook_id: self.notebook_id.clone(),
            session_id: self.session_id.clone(),
            base_canvas_rev: self.base_canvas_rev,
            next_step_number: self.next_step_number,
            state: state.to_string(),
            prompt: self.prompt.clone(),
        }
    }
}

impl AcademyRuntime {
    pub async fn set_prefetch_observer(
        &self,
        tx: Option<tokio::sync::mpsc::UnboundedSender<PrefetchUpdate>>,
    ) {
        *self.prefetch_observer.write().await = tx;
    }

    pub(crate) async fn emit_prefetch_update(&self, update: PrefetchUpdate) {
        let tx = self.prefetch_observer.read().await.clone();
        if let Some(tx) = tx {
            let _ = tx.send(update);
        }
    }

    /// Start (or restart) a speculative next-step roll-out while the learner is still
    /// reading the just-committed Step. Called by the frontend after `TurnFinished`
    /// with the exact prompt its Next button would send. The result stays in a shadow
    /// document in memory; nothing is persisted or shown until the learner actually
    /// presses Next and the prompt + document revision + session all still match.
    pub async fn prefetch_next_step(
        self: &Arc<Self>,
        prompt: String,
        notebook_id: Option<String>,
        session_id: Option<String>,
    ) -> Result<(), String> {
        let prompt = prompt.trim().to_string();
        if prompt.is_empty() {
            return Err("预推演提示为空".into());
        }
        if prompt.chars().count() > 12_000 {
            return Err("预推演提示过长".into());
        }
        if !self.config.read().await.prefetch_next_step {
            return Ok(());
        }
        let (doc, focus) = {
            let doc = self.document.read().await.clone();
            let focus = self.focus.read().await.clone();
            (doc, focus)
        };
        if let Some(nb) = notebook_id.as_deref() {
            if nb != doc.id {
                return Err("预推演请求与当前笔记本不一致".into());
            }
        }
        if let Some(sid) = session_id.as_deref() {
            if doc.active_session_id.as_deref() != Some(sid) {
                return Err("预推演请求与当前会话不一致".into());
            }
        }
        let Some(session) = doc
            .sessions
            .iter()
            .find(|s| Some(s.id.as_str()) == doc.active_session_id.as_deref())
        else {
            return Ok(());
        };
        let session_id = session.id.clone();
        // Speculation is a mainline automatic-generation privilege. Re-check
        // branch metadata in the backend rather than trusting only the mounted
        // UI, including for teaching-task branches.
        if view_is_followup_branch(session.view_state.as_ref()) {
            return Ok(());
        }
        let mode = session.teaching_mode;
        if !matches!(
            mode,
            TeachingMode::CanvasStep | TeachingMode::MindmapStep | TeachingMode::MathStep
        ) {
            return Ok(());
        }
        let turn_key = crate::sessions::session_turn_key(&doc.id, doc.active_session_id.as_deref());
        if self.turn_cancels.read().await.contains_key(&turn_key) {
            // A real turn for this session is still active/streaming; never race it.
            return Ok(());
        }
        // The global `history` slot is empty after a cold reopen (or after saving a
        // different view). Resolve this session's own persisted/hydrated conversation
        // state so restored Step N can still prefetch Step N+1, exactly like run_turn.
        let loaded_state = self
            .load_or_hydrate_session_state(&turn_key, &doc, Some(&session_id), mode)
            .await;
        let history = if loaded_state.history.is_empty() {
            self.history.read().await.clone()
        } else {
            loaded_state.history
        };
        if history.is_empty() {
            return Ok(());
        }
        self.maybe_spawn_prefetch(turn_key, mode, doc, focus, history, prompt)
            .await;
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    pub(crate) async fn maybe_spawn_prefetch(
        self: &Arc<Self>,
        turn_key: String,
        mode: TeachingMode,
        base_doc: CanvasDocument,
        base_focus: FocusState,
        base_history: Vec<Message>,
        next_prompt: String,
    ) {
        self.invalidate_prefetch().await;
        let cfg = self.config.read().await.clone();
        if !cfg.prefetch_next_step {
            return;
        }
        let cancel = CancellationToken::new();
        *self.prefetch_cancel.write().await = Some(cancel.clone());

        let base_rev = base_doc.revision;
        let next_step_number = base_doc.steps.len() as u32 + 1;
        let job_id = self.prefetch_job_seq.fetch_add(1, Ordering::SeqCst) + 1;
        let meta = PrefetchMeta {
            job_id,
            turn_key: turn_key.clone(),
            notebook_id: base_doc.id.clone(),
            session_id: base_doc.active_session_id.clone(),
            base_canvas_rev: base_rev,
            next_step_number,
            prompt: next_prompt.clone(),
        };
        let (done_tx, done_rx) = tokio::sync::watch::channel(false);
        let inflight = Arc::new(PrefetchInflight {
            job_id,
            turn_key: turn_key.clone(),
            prompt: next_prompt.clone(),
            base_canvas_rev: base_rev,
            notebook_id: base_doc.id.clone(),
            session_id: base_doc.active_session_id.clone(),
            next_step_number,
            done: done_rx,
        });
        *self.prefetch_inflight.write().await = Some(Arc::clone(&inflight));
        // Metadata only: the UI may show "next Step loading" after the last
        // timeline node while the shadow job runs. No generated content crosses
        // this event; it also never touches the live document or undo stack.
        self.emit_prefetch_update(meta.update("queued")).await;
        let base_epoch = self.history_epoch.load(Ordering::SeqCst);
        let base_telemetry = self.get_session_telemetry(&base_doc.id, base_doc.active_session_id.as_deref().unwrap_or("default")).await;
        let shadow_view = base_doc.sessions.iter()
            .find(|s| Some(s.id.as_str()) == base_doc.active_session_id.as_deref())
            .and_then(|s| s.view_state.as_ref());
        let shadow_origin_is_branch = shadow_view.and_then(|v| v.get("branchParentSessionId")).and_then(|v| v.as_str()).is_some_and(|p| !p.is_empty());
        let shadow_is_teaching_branch = shadow_view.and_then(|v| v.get("branchKind")).and_then(|v| v.as_str()) == Some("teaching-task");

        let runtime = Arc::clone(self);
        tokio::spawn(async move {
            let mut produced: Option<PrefetchBuffer> = None;
            let task_meta = meta.clone();
            {
                let work = async {
                let shadow_ws = runtime.vault.notebook_workspace_dir(&base_doc.id);
                let shadow_doc = Arc::new(RwLock::new(base_doc.clone()));
                let mut initial_shadow_focus = base_focus.clone();
                initial_shadow_focus.bubble = None;
                initial_shadow_focus.narration_beats.clear();
                let shadow_focus = Arc::new(RwLock::new(initial_shadow_focus));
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
            step_commits_this_turn: Arc::new(AtomicUsize::new(0)),
                    new_mindmap_node_this_step: Arc::new(std::sync::Mutex::new(None)),
                    new_canvas_cards_this_step: Arc::new(std::sync::Mutex::new(Vec::new())),
                    prefetch: true,
                    origin_is_branch: shadow_origin_is_branch,
                    is_teaching_branch: shadow_is_teaching_branch,
                    teaching_branches_this_turn: Arc::new(AtomicUsize::new(0)),
                    cancel: None,
                };

                let mut shadow_history = base_history;
                shadow_history.push(Message::user(next_prompt.clone()));

                let mut recorded_events = Vec::new();
                let mut assistant_text = String::new();
                let mut assistant_reasoning = String::new();
                let mut committed = false;
                let mut handover = false;
                let mut lesson_completed = false;
                let mut tool_session_msgs: Vec<SessionMessage> = Vec::new();
                // A real turn is an agent loop: round 1 may add cards/connect/say, round 2
                // then calls commit_step (and a later round may finalize). Mirror that loop
                // here so the shadow turn actually reaches a committed Step rather than
                // storing a partial first assistant response with no StepSnapshot.
                let mut prefetch_loop_breaker = ToolLoopBreaker::default();
                loop {
                    if cancel.is_cancelled() {
                        return;
                    }
                    let req = GenerateRequest {
                        provider: cfg.provider.clone(),
                        model: cfg.model.clone(),
                        messages: shadow_history.clone(),
                        tools: runtime.tools.schemas_for_role(mode, ToolRole::Prefetch),
                        max_tokens: max_tokens_for_effort(cfg.reasoning_effort),
                        reasoning_effort: cfg.reasoning_effort,
                        session_id: Some(turn_key.clone()),
                    };
                    let mut stream = match runtime.llm.stream(req, cancel.clone()).await {
                        Ok(s) => s,
                        Err(_) => return,
                    };
                    let mut blk = BlockAssembler::default();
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
                    if tool_calls.is_empty() {
                        break;
                    }
                    let round_signature = {
                        let mut hasher = DefaultHasher::new();
                        for (_, name, args) in &tool_calls {
                            name.hash(&mut hasher);
                            args.hash(&mut hasher);
                        }
                        hasher.finish()
                    };
                    let round_start_revision = shadow_doc.read().await.revision;
                    let mut round_had_effect = false;
                    let mut round_all_errors = true;
                    let mut conclude_now = false;
                    for (tc_id, tc_name, tc_args) in tool_calls {
                        if cancel.is_cancelled() {
                            return;
                        }
                        let outcome = runtime
                            .tools
                        .execute_one_allowed_for_role(
                            &tc_id,
                            &tc_name,
                            &tc_args,
                            &shadow_ctx,
                            mode,
                            ToolRole::Prefetch,
                        )
                            .await;
                        if !outcome.is_error {
                            round_all_errors = false;
                            if outcome.ui_effect.is_some() || outcome.concludes_turn {
                                round_had_effect = true;
                            }
                        }
                        if outcome.concludes_turn {
                            if outcome.tool_name == "commit_step" && !outcome.is_error {
                                committed = true;
                            }
                            conclude_now = true;
                        }
                        if outcome.concludes_turn && outcome.suppress_prefetch && !outcome.lesson_completed {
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
                    if conclude_now {
                        break;
                    }
                    let round_made_progress = round_had_effect
                        || shadow_doc.read().await.revision != round_start_revision;
                    if prefetch_loop_breaker
                        .observe(round_signature, round_all_errors, round_made_progress, true)
                        .is_some()
                    {
                        break;
                    }
                }
                if !committed {
                    return;
                }

                // The bubble/pose already come only from authoritative tool effects
                // (`stage_point_and_say` / `commit_step`), mirrored in `recorded_events`;
                // streamed assistant prose is never parsed into narration.
                let final_doc = shadow_doc.read().await.clone();
                let final_focus = shadow_focus.read().await.clone();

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
                produced = Some(PrefetchBuffer {
                    job_id,
                    turn_key,
                    prompt: next_prompt,
                    base_canvas_rev: base_rev,
                    next_step_number,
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
                };
                work.await;
            }
            if let Some(buffer) = produced {
                // Match the promoted assistant record: when the model emitted no
                // prose, the committed Step's tool-authored bubble is its text.
                let ready_update = task_meta.update("ready");
                // Serialize with `invalidate_prefetch`: holding the cancel-state
                // read guard while checking + publishing prevents a cancelled job
                // from resurrecting a stale buffer after an invalidation.
                let cancel_guard = runtime.prefetch_cancel.read().await;
                let mut stored = false;
                if !cancel.is_cancelled() {
                    *runtime.prefetch_slot.write().await = Some(buffer);
                    stored = true;
                }
                drop(cancel_guard);
                if stored {
                    runtime.emit_prefetch_update(ready_update).await;
                } else {
                    runtime
                        .emit_prefetch_update(task_meta.update("discarded"))
                        .await;
                }
            } else {
                runtime
                .emit_prefetch_update(task_meta.update("discarded"))
                    .await;
            }
            {
                let mut current = runtime.prefetch_inflight.write().await;
                if current
                    .as_ref()
                    .is_some_and(|active| Arc::ptr_eq(active, &inflight))
                {
                    *current = None;
                }
            }
            let _ = done_tx.send(true);
        });
    }
}
