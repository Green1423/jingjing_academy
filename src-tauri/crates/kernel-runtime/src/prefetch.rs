pub(crate) mod chat;
mod resume;
use resume::PrefetchSource;
use crate::{reasoning_resume::ThinkingCheckpoint, AcademyRuntime, RuntimeEvent, TelemetryStats};
use chrono::Utc;
use futures_util::{FutureExt, StreamExt};
use crate::sessions::{strip_retry_continuation_reminders, SessionConversationState};
use std::time::Instant;
use kernel_llm::types::*;
use kernel_tools::{mainline_has_branches, StudyToolContext, ToolRole};
use kernel_vault::{CanvasDocument, FocusState, MessageTimelineEntry, SessionMessage, TeachingMode};
use crate::turn::ToolLoopBreaker;
use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Arc;
use tokio::sync::{mpsc, Mutex, RwLock};
use tokio_util::sync::CancellationToken;

/// Only internal enum codes and explicit lifecycle reasons can reach IPC.
fn sanitize_prefetch_reason(raw: &str) -> String {
    match raw {
        "invalidated" | "config-changed" | "revision-changed" | "view-changed" | "session-cleared"
        | "switch-notebook" | "delete-notebook" | "cancelled" | "superseded" | "reset"
        | "handover" | "loop-breaker" | "no-step-committed" | "unexpected-step-count" | "thinking-limit"
        | "worker-panicked" | "epoch-changed" | "history-changed" | "stale-view" | "save-failed" => raw.into(),
        _ => match raw.split_once(':') {
            Some(("stream-init" | "stream-error", "Auth" | "Quota" | "RateLimit"
                | "ContextWindowExceeded" | "InvalidRequest" | "Server" | "Timeout"
                | "Transport" | "EmptyResponse" | "InvalidToolArguments" | "Aborted")) => raw.into(),
            _ => "unknown".into(),
        },
    }
}

pub(crate) fn is_live_streamable_event(ev: &RuntimeEvent) -> bool {
    matches!(
        ev,
        RuntimeEvent::ThinkingStarted
            | RuntimeEvent::ReasoningDelta { .. }
            | RuntimeEvent::TextDelta { .. }
            | RuntimeEvent::ToolStarted { .. }
            // ToolFinished embeds ui_effect and can trigger stage inference.
            // Release it only after the shadow document commits.
    )
}

#[derive(Debug, Clone)]
pub(crate) struct RecordedPrefetchEvent {
    pub(crate) event: RuntimeEvent,
    pub(crate) sent_live: bool,
}

#[derive(Debug, Clone)]
pub(crate) enum PrefetchTerminal {
    Ready,
    Discarded { reason: String },
    Failed { reason: String },
}

pub(crate) struct PrefetchLiveState {
    pub(crate) events: Vec<RecordedPrefetchEvent>,
    changed: Arc<tokio::sync::Notify>,
    pub(crate) live_tx: Option<mpsc::Sender<RuntimeEvent>>,
    pub(crate) attached_run_id: Option<u64>,
}

impl PrefetchLiveState {
    pub(crate) fn new() -> Self {
        Self {
            events: Vec::new(),
            changed: Arc::new(tokio::sync::Notify::new()),
            live_tx: None,
            attached_run_id: None,
        }
    }

    pub(crate) async fn push_event(&mut self, event: RuntimeEvent) {
        let mut sent_live = false;
        if is_live_streamable_event(&event) {
            if let Some(tx) = self.live_tx.as_ref() {
                if tx.send(event.clone()).await.is_ok() {
                    sent_live = true;
                } else {
                    self.live_tx = None;
                }
            }
        }
        self.events.push(RecordedPrefetchEvent { event, sent_live });
        self.changed.notify_waiters();
    }

    pub(crate) async fn attach(&mut self, run_id: u64, tx: mpsc::Sender<RuntimeEvent>) {
        if self.attached_run_id == Some(run_id) {
            return;
        }
        // sent_live belongs to a single foreground channel. A replacement
        // receiver needs all earlier deltas, including the prior run's.
        if self.attached_run_id.replace(run_id).is_some() {
            for event in &mut self.events {
                event.sent_live = false;
            }
        }
        let mut ok = true;
        for item in &mut self.events {
            if !item.sent_live && is_live_streamable_event(&item.event) {
                if tx.send(item.event.clone()).await.is_ok() {
                    item.sent_live = true;
                } else {
                    ok = false;
                    break;
                }
            }
        }
        self.live_tx = ok.then_some(tx);
    }

    pub(crate) fn detach(&mut self) {
        self.live_tx = None;
    }
}

/// Speculative one-step look-ahead result. It is bound to one exact
/// (notebook, session) turn key and is only consumed when the live view, session
/// and canvas revision still match.
#[derive(Debug, Clone)]
pub(crate) struct PrefetchBuffer {
    chat_save_failed: bool,
    pub(crate) job_id: u64,
    pub(crate) turn_key: String,
    /// Exact next-step prompt this buffer was generated for. It is only consumed
    /// when the learner's Next action sends the identical prompt.
    pub(crate) prompt: String,
    pub(crate) base_canvas_rev: u64,
    pub(crate) base_epoch: u64,
    pub(crate) next_step_number: u32,
    pub(crate) source: Arc<PrefetchSource>,
    pub(crate) resulting_document: CanvasDocument,
    pub(crate) resulting_focus: FocusState,
    /// Complete per-session LLM history after the prefetched step, including the
    /// synthetic next-step user prompt, assistant message and tool results.
    pub(crate) conversation: SessionConversationState,
    pub(crate) generated_start: usize,
    pub(crate) round_stats: Vec<(TelemetryStats, Option<TokenUsage>)>,
    pub(crate) thinking_duration_sec: Option<f64>,
    pub(crate) resulting_mode: TeachingMode,
    pub(crate) recorded_events: Vec<RecordedPrefetchEvent>,
    pub(crate) attached_run_id: Option<u64>,
    pub(crate) resulting_telemetry: TelemetryStats,
    pub(crate) assistant_text: String,
    pub(crate) assistant_reasoning: String,
    pub(crate) tool_session_msgs: Vec<SessionMessage>,
}

/// A currently-running speculative next-step job. `Next` arriving while the
/// learner's next Step is still being generated joins this job (same turn key,
/// prompt, view and base revision) instead of cancelling it and starting a
/// duplicate real turn from scratch.
#[derive(Clone)]
pub(crate) struct PrefetchInflight {
    pub(crate) source: Arc<PrefetchSource>,
    pub(crate) job_id: u64,
    pub(crate) turn_key: String,
    pub(crate) prompt: String,
    pub(crate) base_canvas_rev: u64,
    pub(crate) base_epoch: u64,
    pub(crate) notebook_id: String,
    pub(crate) session_id: Option<String>,
    pub(crate) next_step_number: u32,
    pub(crate) turn_number: u32,
    pub(crate) cancel: CancellationToken,
    pub(crate) terminal_emitted: Arc<AtomicBool>,
    pub(crate) live: Arc<Mutex<PrefetchLiveState>>,
    /// Becomes `Some(...)` once the speculative job has stored, discarded, or failed.
    pub(crate) done: tokio::sync::watch::Receiver<Option<PrefetchTerminal>>,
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
    /// queued | ready | discarded | consumed | failed
    pub state: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

#[derive(Debug, Clone)]
struct PrefetchMeta {
    job_id: u64,
    turn_key: String,
    notebook_id: String,
    session_id: Option<String>,
    base_canvas_rev: u64,
    next_step_number: u32,
}

impl PrefetchMeta {
    fn update(&self, state: &str) -> PrefetchUpdate {
        self.update_with_reason(state, None)
    }

    fn update_with_reason(&self, state: &str, reason: Option<&str>) -> PrefetchUpdate {
        PrefetchUpdate {
            job_id: self.job_id,
            turn_key: self.turn_key.clone(),
            notebook_id: self.notebook_id.clone(),
            session_id: self.session_id.clone(),
            base_canvas_rev: self.base_canvas_rev,
            next_step_number: self.next_step_number,
            state: state.to_string(),
            reason: reason.map(sanitize_prefetch_reason),
        }
    }
}

impl PrefetchBuffer {
    pub(crate) fn record_update(&self, state: &str) -> PrefetchUpdate {
        self.record_update_with_reason(state, None)
    }

    pub(crate) fn record_update_with_reason(
        &self,
        state: &str,
        reason: Option<&str>,
    ) -> PrefetchUpdate {
        PrefetchUpdate {
            job_id: self.job_id,
            turn_key: self.turn_key.clone(),
            notebook_id: self.resulting_document.id.clone(),
            session_id: self.resulting_document.active_session_id.clone(),
            base_canvas_rev: self.base_canvas_rev,
            next_step_number: self.next_step_number,
            state: state.to_string(),
            reason: reason.map(sanitize_prefetch_reason),
        }
    }
}

impl PrefetchInflight {
    pub(crate) fn record_update(&self, state: &str) -> PrefetchUpdate {
        self.record_update_with_reason(state, None)
    }

    pub(crate) fn record_update_with_reason(
        &self,
        state: &str,
        reason: Option<&str>,
    ) -> PrefetchUpdate {
        PrefetchUpdate {
            job_id: self.job_id,
            turn_key: self.turn_key.clone(),
            notebook_id: self.notebook_id.clone(),
            session_id: self.session_id.clone(),
            base_canvas_rev: self.base_canvas_rev,
            next_step_number: self.next_step_number,
            state: state.to_string(),
            reason: reason.map(sanitize_prefetch_reason),
        }
    }
}

/// Acknowledgement and observer events may arrive in either order. The
/// response identifies the exact job even for reuse and very fast failures.
#[derive(Debug, serde::Serialize)]
pub struct PrefetchRegistration {
    pub status: &'static str,
    pub record: Option<PrefetchUpdate>,
}

/// Safe, job-scoped projection of a speculative turn for the classroom drawer.
/// Document mutations, prompts, arguments and runtime history never cross IPC.
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrefetchChatProjection {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pair_id: Option<String>,
    pub replace: bool,
    pub save_failed: bool,
    pub entries: Vec<kernel_vault::MessageTimelineEntry>,
    pub cursor: usize,
    pub ready: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub thinking_duration_sec: Option<f64>,
}

impl PrefetchChatProjection {
    fn from_events(events: &[RecordedPrefetchEvent], cursor: usize, ready: bool) -> Self {
        use MessageTimelineEntry::{Reasoning, Text, Tool};
        let mut entries = Vec::new();
        // Only copy display fields from new events. In particular never clone the
        // document embedded in UiEffect or ToolFinished to update a text row.
        for item in events.iter().skip(cursor) {
            match &item.event {
                RuntimeEvent::ReasoningDelta { delta } => match entries.last_mut() {
                    Some(Reasoning { text }) => text.push_str(delta),
                    _ => entries.push(Reasoning { text: delta.clone() }),
                },
                RuntimeEvent::TextDelta { delta } => match entries.last_mut() {
                    Some(Text { text }) => text.push_str(delta),
                    _ => entries.push(Text { text: delta.clone() }),
                },
                RuntimeEvent::ToolStarted { id, name, arguments } => entries.push(Tool {
                    tool_call_id: id.clone(), tool_name: name.clone(), text: String::new(),
                    arguments: Some(arguments.clone()), is_error: None, pending: Some(true),
                }),
                RuntimeEvent::ToolFinished { outcome } => {
                    if let Some(Tool { text, is_error, pending, .. }) = entries.iter_mut().rev()
                        .find(|entry| matches!(entry, Tool { tool_call_id, pending: Some(true), .. }
                            if tool_call_id == &outcome.tool_call_id))
                    {
                        text.clone_from(&outcome.content);
                        *is_error = Some(outcome.is_error);
                        *pending = Some(false);
                    } else {
                        // The start (and its arguments) was already sent before this cursor.
                        entries.push(Tool {
                            tool_call_id: outcome.tool_call_id.clone(), tool_name: outcome.tool_name.clone(),
                            arguments: None, text: outcome.content.clone(),
                            is_error: Some(outcome.is_error), pending: Some(false),
                        });
                    }
                }
                _ => {}
            }
        }
        Self { entries, cursor: events.len(), ready, thinking_duration_sec: None,
            pair_id: None, replace: false, save_failed: false }
    }

    pub(crate) fn completed(buf: &PrefetchBuffer, cursor: usize) -> Self {
        let mut chat = Self::from_events(&buf.recorded_events, cursor, true);
        chat.thinking_duration_sec = buf.thinking_duration_sec;
        chat.save_failed = buf.chat_save_failed;
        if buf.assistant_text.trim().is_empty() && cursor < chat.cursor {
            if let Some(text) = buf.resulting_document.steps.last().and_then(|s| s.focus.bubble.as_ref()) {
                chat.entries.push(MessageTimelineEntry::Text { text: text.clone() });
            }
        }
        chat
    }
}

impl From<&'static str> for PrefetchRegistration {
    fn from(status: &'static str) -> Self {
        eprintln!("[prefetch] {status}");
        Self { status, record: None }
    }
}

impl AcademyRuntime {
    pub fn set_prefetch_observer_sync(
        &self,
        tx: Option<tokio::sync::mpsc::UnboundedSender<PrefetchUpdate>>,
    ) {
        if let Ok(mut guard) = self.prefetch_observer.write() {
            *guard = tx;
        }
    }

    pub async fn set_prefetch_observer(
        &self,
        tx: Option<tokio::sync::mpsc::UnboundedSender<PrefetchUpdate>>,
    ) {
        self.set_prefetch_observer_sync(tx);
    }

    /// A level-triggered fallback for a lost WebView event. Reuse notifications
    /// never advance the phase. Wait without polling or setting a deadline.
    pub async fn wait_prefetch_change(&self, job_id: u64, state: &str) -> Option<PrefetchUpdate> {
        let mut rx = self.prefetch_latest.subscribe();
        loop {
            let current = rx.borrow_and_update().clone()?;
            if current.job_id != job_id { return None; }
            if current.state != state || !matches!(state, "queued" | "ready") {
                return Some(current);
            }
            rx.changed().await.ok()?;
        }
    }

    /// Read the visible timeline for one exact prefetch job. This is deliberately
    /// separate from the global lifecycle event, which remains metadata-only.
    pub async fn read_prefetch_chat(
        &self,
        job_id: u64,
        notebook_id: &str,
        session_id: &str,
        revision: u64,
        next_step_number: u32,
        cursor: usize,
    ) -> Option<PrefetchChatProjection> {
        loop {
            let active = {
                let doc = self.document.read().await;
                if doc.id != notebook_id { return None; }
                let _owner = self.prefetch_cancel.read().await;
                if let Some(buf) = self.prefetch_slot.read().await.as_ref() {
                    // A reader opened before navigation still addresses the original
                    // job. Only the Step picker and consumer require the current epoch.
                    if buf.job_id != job_id || buf.next_step_number != next_step_number
                        || (buf.base_canvas_rev != revision && buf.source.doc.revision != revision)
                        || buf.source.doc.id != notebook_id
                        || buf.source.doc.active_session_id.as_deref() != Some(session_id)
                        || buf.source.chat_owner(&doc, &buf.prompt).is_none()
                        || cursor > buf.recorded_events.len()
                    {
                        return None;
                    }
                    let mut chat = PrefetchChatProjection::completed(buf, cursor);
                    chat.pair_id = buf.source.chat.as_ref().map(|target| target.id.clone());
                    return Some(chat);
                }
                let Some(job) = self.prefetch_inflight.read().await.clone() else {
                    return self.finished_chat(&doc, job_id, session_id, revision, next_step_number);
                };
                if job.job_id != job_id || job.chat_owner(&doc).is_none()
                    || (job.base_canvas_rev != revision && job.source.doc.revision != revision)
                    || job.next_step_number != next_step_number || job.notebook_id != notebook_id
                    || job.session_id.as_deref() != Some(session_id) || job.cancel.is_cancelled()
                {
                    return None;
                }
                job
            };
            // Never await stream activity under a document or ownership lock.
            // Publication drains the event vector before installing the ready slot.
            let changed = {
                let live = active.live.lock().await;
                if active.cancel.is_cancelled() || live.attached_run_id.is_some() { return None; }
                if cursor < live.events.len() {
                    let mut chat = PrefetchChatProjection::from_events(&live.events, cursor, false);
                    chat.pair_id = active.source.chat.as_ref().map(|target| target.id.clone());
                    return Some(chat);
                }
                Arc::clone(&live.changed).notified_owned()
            };
            let mut done = active.done.clone();
            if done.borrow().is_some() { continue; }
            tokio::select! {
                _ = active.cancel.cancelled() => return None,
                _ = changed => {},
                result = done.changed() => { result.ok()?; }
            }
        }
    }

    pub(crate) async fn emit_prefetch_update(&self, update: PrefetchUpdate) {
        let advanced = self.prefetch_latest.send_if_modified(|last| {
            if last.as_ref().is_some_and(|prev| prev.job_id > update.job_id ||
                (prev.job_id == update.job_id && prev.state == update.state && prev.base_canvas_rev == update.base_canvas_rev)) {
                return false;
            }
            *last = Some(update.clone());
            true
        });
        if advanced {
            eprintln!(
                "[prefetch:{}] {} step={} rev={} reason={}",
                update.job_id, update.state, update.next_step_number, update.base_canvas_rev,
                update.reason.as_deref().unwrap_or("-"),
            );
        }
        let tx = self
            .prefetch_observer
            .read()
            .ok()
            .and_then(|guard| guard.clone());
        if let Some(tx) = tx {
            if tx.send(update).is_err() {
                eprintln!("[prefetch] observer-closed");
            }
        }
    }

    /// Start (or reuse) a speculative next-step roll-out while the learner is still
    /// reading the just-committed Step. Returns `"started"`, `"reused"`, or
    /// `"skipped:<reason>"` so the frontend never permanently locks a key on a skip.
    /// There is intentionally no artificial timeout and no reasoning downgrade.
    pub async fn prefetch_next_step(
        self: &Arc<Self>,
        prompt: String,
        notebook_id: Option<String>,
        session_id: Option<String>,
        expected_revision: u64,
        expected_next_step: u32,
    ) -> Result<PrefetchRegistration, String> {
        let prompt = prompt.trim().to_string();
        if prompt.is_empty() {
            return Err("预推演提示为空".into());
        }
        if prompt.chars().count() > 12_000 {
            return Err("预推演提示过长".into());
        }
        // Order cold hydration with reset, session deletion and foreground commit.
        let _serial = self.save_gate.lock().await;
        if !self.config.read().await.prefetch_next_step {
            return Ok("skipped:disabled".into());
        }
        let (doc, focus) = {
            let doc = self.document.read().await.clone();
            let focus = self.focus.read().await.clone();
            (doc, focus)
        };
        if notebook_id.as_deref() != Some(&doc.id) || session_id != doc.active_session_id
            || doc.revision != expected_revision || doc.steps.len() + 1 != expected_next_step as usize
        {
            return Ok("skipped:stale-view".into());
        }
        let Some(session) = doc
            .sessions
            .iter()
            .find(|s| Some(s.id.as_str()) == doc.active_session_id.as_deref())
        else {
            return Ok("skipped:no-session".into());
        };
        let session_id = session.id.clone();
        // Re-check
        // branch metadata in the backend rather than trusting only the mounted
        // UI, including for teaching-task branches.
        if view_is_followup_branch(session.view_state.as_ref()) {
            return Ok("skipped:branch".into());
        }
        if kernel_tools::mainline_three_tier_file_lock(&doc, Some(&session_id)) {
            return Ok("skipped:three-tier-lock".into());
        }
        if mainline_has_branches(&doc, Some(&session_id)) {
            return Ok("skipped:mainline".into());
        }
        let mode = session.teaching_mode;
        if !matches!(
            mode,
            TeachingMode::CanvasStep | TeachingMode::MindmapStep | TeachingMode::MathStep
        ) {
            return Ok("skipped:mode".into());
        }
        if doc.steps.last().is_none_or(|step| step.is_final) {
            return Ok("skipped:no-next-step".into());
        }
        let turn_key = crate::sessions::session_turn_key(&doc.id, doc.active_session_id.as_deref());
        if self.turn_cancels.read().await.contains_key(&turn_key) {
            // A real turn for this session is still active/streaming; never race it.
            return Ok("skipped:turn-active".into());
        }
        // The global `history` slot is empty after a cold reopen (or after saving a
        // different view). Resolve this session's own persisted/hydrated conversation
        // state so restored Step N can still prefetch Step N+1, exactly like run_turn.
        let loaded_state = self
            .load_or_hydrate_session_state(&turn_key, &doc, Some(&session_id), mode)
            .await;
        // Never substitute a different view's global transcript for a missing
        // session history. The caller can retry when hydration completes.
        if loaded_state.history.is_empty() {
            return Ok("skipped:empty-history".into());
        }
        Ok(self
            .maybe_spawn_prefetch(turn_key, mode, doc, focus, loaded_state, prompt)
            .await)
    }

    #[allow(clippy::too_many_arguments)]
    pub(crate) async fn maybe_spawn_prefetch(
        self: &Arc<Self>,
        turn_key: String,
        mode: TeachingMode,
        base_doc: CanvasDocument,
        base_focus: FocusState,
        mut conversation: SessionConversationState,
        next_prompt: String,
    ) -> PrefetchRegistration {
        let base_rev = base_doc.revision;
        // Revalidate after history hydration. Serialize check + registration,
        // including the interval between retiring the old job and publishing
        // the new one. No model work runs under either guard.
        let view = self.document.read().await;
        if view.id != base_doc.id || view.active_session_id != base_doc.active_session_id
            || view.revision != base_rev
        {
            return "skipped:stale-view".into();
        }
        let mut owner = self.prefetch_cancel.write().await;
        if self.turn_cancels.read().await.contains_key(&turn_key) {
            return "skipped:turn-active".into();
        }
        let base_epoch = self.history_epoch.load(Ordering::SeqCst);

        // Idempotency: if the exact same speculation is already ready or running,
        // keep it alive and re-emit its lifecycle metadata instead of cancelling
        // it and burning duplicate LLM tokens.
        if let Some(ready_update) = {
            let slot = self.prefetch_slot.read().await;
            slot.as_ref().and_then(|buf| {
                let matches = buf.turn_key == turn_key
                    && buf.prompt == next_prompt
                    && buf.base_canvas_rev == base_rev
                    && buf.base_epoch == base_epoch
                    && buf.resulting_document.id == base_doc.id
                    && buf.resulting_document.active_session_id == base_doc.active_session_id;
                matches.then(|| buf.record_update("ready"))
            })
        } {
            self.emit_prefetch_update(ready_update.clone()).await;
            return PrefetchRegistration { status: "reused", record: Some(ready_update) };
        }
        if let Some(queued_update) = {
            let inflight = self.prefetch_inflight.read().await;
            inflight.as_ref().and_then(|active| {
                let matches = active.turn_key == turn_key
                    && active.prompt == next_prompt
                    && active.base_canvas_rev == base_rev
                    && active.base_epoch == base_epoch
                    && active.notebook_id == base_doc.id
                    && active.session_id == base_doc.active_session_id
                    && !active.cancel.is_cancelled()
                    && !active.terminal_emitted.load(Ordering::SeqCst)
                    && active.done.borrow().is_none();
                matches.then(|| active.record_update("queued"))
            })
        } {
            self.emit_prefetch_update(queued_update.clone()).await;
            return PrefetchRegistration { status: "reused", record: Some(queued_update) };
        }

        self.retire_prefetch_locked(&mut owner, "superseded").await;
        let cfg = self.config.read().await.clone();
        if !cfg.prefetch_next_step {
            return "skipped:disabled".into();
        }
        let cancel = CancellationToken::new();
        *owner = Some(cancel.clone());

        let next_step_number = base_doc.steps.len() as u32 + 1;
        let job_id = self.prefetch_job_seq.fetch_add(1, Ordering::SeqCst) + 1;
        let base_telemetry = self
            .get_session_telemetry(
                &base_doc.id,
                base_doc.active_session_id.as_deref().unwrap_or("default"),
            )
            .await;
        let turn_number = base_telemetry.turn_count.saturating_add(1);
        let meta = PrefetchMeta {
            job_id,
            turn_key: turn_key.clone(),
            notebook_id: base_doc.id.clone(),
            session_id: base_doc.active_session_id.clone(),
            base_canvas_rev: base_rev,
            next_step_number,
        };
        let (done_tx, done_rx) = tokio::sync::watch::channel(None);
        let terminal_emitted = Arc::new(AtomicBool::new(false));
        let live = Arc::new(Mutex::new(PrefetchLiveState::new()));
        let source = Arc::new(PrefetchSource {
            chat: chat::ChatTarget::new(&base_doc, &next_prompt, &self.session_id, job_id),
            doc: base_doc,
            config: cfg,
        });
        let base_doc = &source.doc;
        let inflight = Arc::new(PrefetchInflight {
            source: source.clone(),
            job_id,
            turn_key: turn_key.clone(),
            prompt: next_prompt.clone(),
            base_canvas_rev: base_rev,
            base_epoch,
            notebook_id: base_doc.id.clone(),
            session_id: base_doc.active_session_id.clone(),
            next_step_number,
            turn_number,
            cancel: cancel.clone(),
            terminal_emitted: Arc::clone(&terminal_emitted),
            live: Arc::clone(&live),
            done: done_rx,
        });
        *self.prefetch_inflight.write().await = Some(Arc::clone(&inflight));
        // Metadata only: the UI may show "next Step loading" after the last
        // timeline node while the shadow job runs. No generated content crosses
        // this event; it also never touches the live document or undo stack.
        let queued = meta.update("queued");
        self.emit_prefetch_update(queued.clone()).await;
        drop(owner);
        drop(view);
        let shadow_view = base_doc
            .sessions
            .iter()
            .find(|s| Some(s.id.as_str()) == base_doc.active_session_id.as_deref())
            .and_then(|s| s.view_state.as_ref());
        let shadow_origin_is_branch = shadow_view
            .and_then(|v| v.get("branchParentSessionId"))
            .and_then(|v| v.as_str())
            .is_some_and(|p| !p.is_empty());
        let shadow_is_teaching_branch = shadow_view
            .and_then(|v| v.get("branchKind"))
            .and_then(|v| v.as_str())
            == Some("teaching-task");

        let runtime = Arc::clone(self);
        tokio::spawn(async move {
            let base_doc = &source.doc;
            let cfg = &source.config;
            let generate = async {
                conversation.teaching_mode = mode;
                conversation.pending_retry = None;
                strip_retry_continuation_reminders(&mut conversation.history);
                let (_, shadow_ws, reminders) = runtime.prepare_teaching_context(
                    cfg, base_doc, &mut conversation, &next_prompt,
                    None, shadow_is_teaching_branch, false,
                ).await;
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
                    lab: None,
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
                    cancel: Some(cancel.clone()),
                };

                let shadow_ctx = Arc::new(shadow_ctx);
                let shadow_history = &mut conversation.history;
                shadow_history.extend(reminders);
                let generated_start = shadow_history.len();
                let mut tel = base_telemetry;
                tel.turn_count = turn_number;
                let mut round_stats = Vec::new();
                let mut thinking_started: Option<Instant> = None;
                let mut thinking_duration_sec = None;
                shadow_history.push(Message::user(next_prompt.clone()));

                let mut assistant_text = String::new();
                let mut assistant_reasoning = String::new();
                let mut committed = false;
                let mut handover = false;
                let mut lesson_completed = false;
                let mut hit_loop_breaker = false;
                let mut tool_session_msgs: Vec<SessionMessage> = Vec::new();
                // A real turn is an agent loop: round 1 may add cards/connect/say, round 2
                // then calls commit_step (and a later round may finalize). Mirror that loop
                // here so the shadow turn actually reaches a committed Step rather than
                // storing a partial first assistant response with no StepSnapshot.
                // No artificial timeout and full user reasoning_effort are preserved.
                let mut checkpoint = ThinkingCheckpoint::default();
                let tools = runtime.tools.schemas_for_role(mode, ToolRole::Prefetch);
                let mut prefetch_loop_breaker = ToolLoopBreaker::default();
                loop {
                    if cancel.is_cancelled() {
                        return Err(PrefetchTerminal::Discarded {
                            reason: "cancelled".into(),
                        });
                    }
                    let reasoning_start = assistant_reasoning.len();
                    let req = checkpoint.build_request(cfg, shadow_history, &tools, &turn_key);
                    let started = Instant::now();
                    let mut announced_thinking = checkpoint.continuing();
                    let mut stream = match runtime.request_provider_stream(req, cancel.clone()).await {
                        Ok(s) => s,
                        Err(err) => {
                            if cancel.is_cancelled() {
                                return Err(PrefetchTerminal::Discarded {
                                    reason: "cancelled".into(),
                                });
                            }
                            return Err(PrefetchTerminal::Failed {
                                reason: format!("stream-init:{:?}", err.code),
                            });
                        }
                    };
                    let mut blk = BlockAssembler::default();
                    while let Some(item) = stream.next().await {
                        if cancel.is_cancelled() {
                            return Err(PrefetchTerminal::Discarded {
                                reason: "cancelled".into(),
                            });
                        }
                        match item {
                            Ok(chunk) => {
                                blk.push(&chunk);
                                match &chunk {
                                    StreamChunk::TextDelta { delta, .. } => {
                                        if let Some(start) = thinking_started.take() {
                                            thinking_duration_sec = Some(start.elapsed().as_secs_f64().max(1.0).round());
                                        }
                                        assistant_text.push_str(delta);
                                        live.lock()
                                            .await
                                            .push_event(RuntimeEvent::TextDelta {
                                                delta: delta.clone(),
                                            })
                                            .await;
                                    }
                                    StreamChunk::ReasoningDelta { delta, .. } => {
                                        if !announced_thinking {
                                            announced_thinking = true;
                                            thinking_started.get_or_insert_with(Instant::now);
                                            live.lock().await.push_event(RuntimeEvent::ThinkingStarted).await;
                                        }
                                        assistant_reasoning.push_str(delta);
                                        live.lock()
                                            .await
                                            .push_event(RuntimeEvent::ReasoningDelta {
                                                delta: delta.clone(),
                                            })
                                            .await;
                                    }
                                    _ => {}
                                }
                            }
                            // A mid-stream failure must fail/discard the speculative buffer
                            // instead of being treated as a complete assistant message.
                            Err(err) => {
                                if cancel.is_cancelled() {
                                    return Err(PrefetchTerminal::Discarded {
                                        reason: "cancelled".into(),
                                    });
                                }
                                return Err(PrefetchTerminal::Failed {
                                    reason: format!("stream-error:{:?}", err.code),
                                });
                            }
                        }
                    }
                    if cancel.is_cancelled() {
                        return Err(PrefetchTerminal::Discarded {
                            reason: "cancelled".into(),
                        });
                    }
                    let last_usage = tel.finish_model_step(&blk.usage, started.elapsed().as_secs_f64(), cfg);
                    round_stats.push((tel.clone(), last_usage));
                    if blk.thinking_cut_short() {
                        if checkpoint.extend_once(&runtime.llm, cfg, shadow_history, &tools, &blk.usage,
                            &assistant_reasoning[reasoning_start..]).await
                        {
                            continue;
                        }
                        return Err(PrefetchTerminal::Failed { reason: "thinking-limit".into() });
                    }
                    if checkpoint.continuing() && !blk.has_answer_or_tool() {
                        return Err(PrefetchTerminal::Failed { reason: "thinking-limit".into() });
                    }
                    let mut assistant_msg = blk.into_message();
                    checkpoint.complete(&mut assistant_msg);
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
                    let mut batch = crate::tool_batch::ToolBatch::new(
                        tool_calls, &runtime.tools, &shadow_ctx, ToolRole::Prefetch,
                        crate::tool_batch::Events::Prefetch(&live),
                    ).await;
                    while let Some(((tc_id, tc_name, tc_args), read)) = batch.next(mode, &cancel).await {
                        if cancel.is_cancelled() {
                            return Err(PrefetchTerminal::Discarded {
                                reason: "cancelled".into(),
                            });
                        }
                        let reported = read.is_some();
                        let outcome = match read {
                            Some(outcome) => outcome,
                            None => runtime.tools.execute_one_allowed_for_role(
                                &tc_id, &tc_name, &tc_args, &shadow_ctx, mode, ToolRole::Prefetch,
                            ).await,
                        };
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
                        if outcome.concludes_turn
                            && outcome.suppress_prefetch
                            && !outcome.lesson_completed
                        {
                            handover = true;
                        }
                        if outcome.lesson_completed {
                            lesson_completed = true;
                        }
                        if let Some(effect) = &outcome.ui_effect {
                            live.lock()
                                .await
                                .push_event(RuntimeEvent::UiEffect {
                                    effect: effect.clone(),
                                })
                                .await;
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
                            turn_recovery: None,
                            attachments: Vec::new(),
                            created_at: Utc::now(),
                        });
                        if !reported {
                            live.lock().await.push_event(RuntimeEvent::ToolFinished { outcome }).await;
                        }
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
                        hit_loop_breaker = true;
                        break;
                    }
                }
                if !committed {
                    if handover {
                        return Err(PrefetchTerminal::Discarded {
                            reason: "handover".into(),
                        });
                    }
                    let reason = if hit_loop_breaker {
                        "loop-breaker"
                    } else {
                        "no-step-committed"
                    };
                    return Err(PrefetchTerminal::Failed {
                        reason: reason.into(),
                    });
                }

                // The bubble/pose already come only from authoritative tool effects
                // (`stage_point_and_say` / `commit_step`), mirrored in `recorded_events`;
                // streamed assistant prose is never parsed into narration.
                let final_doc = shadow_doc.read().await.clone();
                let final_focus = shadow_focus.read().await.clone();

                if final_doc.steps.len() != next_step_number as usize {
                    return Err(PrefetchTerminal::Failed { reason: "unexpected-step-count".into() });
                }

                // Validate the candidate after saving the classroom transcript. A
                // navigation can discard the former without losing the latter.
                let (mut recorded_events, attached_run_id) = {
                    let mut live_state = live.lock().await;
                    live_state.detach();
                    (
                        std::mem::take(&mut live_state.events),
                        live_state.attached_run_id,
                    )
                };
                recorded_events.push(RecordedPrefetchEvent {
                    event: RuntimeEvent::Telemetry { stats: tel.clone() },
                    sent_live: false,
                });
                recorded_events.push(RecordedPrefetchEvent {
                    event: RuntimeEvent::TurnFinished {
                        step_committed: committed,
                        handover,
                        lesson_completed,
                    },
                    sent_live: false,
                });
                Ok(PrefetchBuffer {
                    chat_save_failed: false,
                    job_id,
                    turn_key,
                    prompt: next_prompt,
                    base_canvas_rev: base_rev,
                    base_epoch,
                    next_step_number,
                    source: source.clone(),
                    resulting_document: final_doc,
                    resulting_focus: final_focus,
                    conversation,
                    generated_start,
                    round_stats,
                    thinking_duration_sec,
                    resulting_mode: mode,
                    recorded_events,
                    attached_run_id,
                    resulting_telemetry: tel,
                    assistant_text,
                    assistant_reasoning,
                    tool_session_msgs,
                })
            };
            // Cancellation must also interrupt a pending stream read or a
            // backpressured live sender. Successful jobs have no time limit.
            let mut cursor = 0;
            let mut outcome: Result<PrefetchBuffer, PrefetchTerminal> = {
                // Keep the generator (including its tool futures and stage snapshots)
                // off the executor's stack while the save timer races the stream.
                let mut generate = std::panic::AssertUnwindSafe(generate).catch_unwind().boxed();
                loop {
                    let delay = if cursor == 0 { 150 } else { 1000 };
                    tokio::select! {
                        biased;
                        _ = cancel.cancelled() => break Err(PrefetchTerminal::Discarded { reason: "cancelled".into() }),
                        result = &mut generate => break result.unwrap_or_else(|_|
                            Err(PrefetchTerminal::Failed { reason: "worker-panicked".into() })),
                        _ = tokio::time::sleep(std::time::Duration::from_millis(delay)) => {
                            if let Some(chat) = inflight.progress(cursor) {
                                let next = chat.cursor;
                                if inflight.save_chat(&runtime, chat).await { cursor = next; }
                            }
                        }
                    }
                }
            };
            // No document/owner locks across a vault write. Foreground Next
            // owns its own row and must not save a second speculative pair.
            if let Ok(buf) = &mut outcome {
                if buf.attached_run_id.is_none() {
                    let chat = PrefetchChatProjection::completed(buf, 0);
                    buf.chat_save_failed = !inflight.save_chat(&runtime, chat).await;
                }
            } else {
                live.lock().await.detach();
                if let Some(chat) = inflight.progress(cursor) {
                    inflight.save_chat(&runtime, chat).await;
                }
            }
            let view = runtime.document.read().await;
            let mut owner = runtime.prefetch_cancel.write().await;
            let mut current = runtime.prefetch_inflight.write().await;
            // The binding can be refreshed on a verified return to this exact
            // classroom. The worker and its cancellation token never change.
            let Some(binding) = current.as_ref().filter(|job| job.job_id == job_id) else { return };
            if let Ok(buffer) = &mut outcome {
                let detached = binding.base_epoch != runtime.history_epoch.load(Ordering::SeqCst);
                if detached && (buffer.attached_run_id.is_some() || binding.chat_owner(&view).is_none()
                    || view.active_session_id == binding.session_id)
                {
                    outcome = Err(PrefetchTerminal::Discarded { reason: "view-changed".into() });
                } else if !detached && (view.id != binding.notebook_id ||
                    view.active_session_id != binding.session_id || view.revision != binding.base_canvas_rev)
                {
                    outcome = Err(PrefetchTerminal::Discarded { reason: "revision-changed".into() });
                } else {
                    buffer.base_epoch = binding.base_epoch;
                    buffer.base_canvas_rev = binding.base_canvas_rev;
                }
            }
            let revision = binding.base_canvas_rev;
            terminal_emitted.store(true, Ordering::SeqCst);
            let terminal = match outcome {
                Ok(buffer) if !cancel.is_cancelled() => {
                    *runtime.prefetch_slot.write().await = Some(buffer);
                    PrefetchTerminal::Ready
                }
                Ok(_) => PrefetchTerminal::Discarded { reason: "cancelled".into() },
                Err(term) => term,
            };
            *current = None;
            drop(current);
            let (state, reason) = match &terminal {
                PrefetchTerminal::Ready => ("ready", None),
                PrefetchTerminal::Discarded { reason } => ("discarded", Some(reason.as_str())),
                PrefetchTerminal::Failed { reason } => ("failed", Some(reason.as_str())),
            };
            if !matches!(terminal, PrefetchTerminal::Ready) {
                *owner = None;
            }
            let mut update = meta.update_with_reason(state, reason);
            update.base_canvas_rev = revision;
            runtime.emit_prefetch_update(update).await;
            let _ = done_tx.send(Some(terminal));
        });
        PrefetchRegistration { status: "started", record: Some(queued) }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::turn_prefetch::PrefetchJoinOutcome;
    use kernel_auth::{CredentialManager, CustomProviderConfig};
    use kernel_llm::LlmRegistry;
    use kernel_skills::SkillRegistry;
    use kernel_vault::VaultStore;
    use std::sync::atomic::AtomicUsize;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;
    use uuid::Uuid;

    #[test]
    fn only_step_followup_branches_are_excluded_from_backend_prefetch() {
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
            reason: None,
        };
        let json = serde_json::to_value(&update).unwrap();
        let object = json.as_object().unwrap();
        assert_eq!(object.get("nextStepNumber").and_then(|v| v.as_u64()), Some(6));
        assert_eq!(object.get("state").and_then(|v| v.as_str()), Some("ready"));
        assert!(!object.contains_key("reason"));
        for hidden in ["prompt", "reasoning", "text", "tools"] {
            assert!(!object.contains_key(hidden), "draft field leaked: {hidden}");
        }

        assert_eq!(sanitize_prefetch_reason("stream-error:Transport"), "stream-error:Transport");
        assert_eq!(sanitize_prefetch_reason("stream-error:Transport private body"), "unknown");
        let failed = PrefetchUpdate {
            state: "failed".into(),
            reason: Some(sanitize_prefetch_reason("stream-error: network\n  reset")),
            ..update
        };
        let failed_json = serde_json::to_value(&failed).unwrap();
        let failed_obj = failed_json.as_object().unwrap();
        assert_eq!(
            failed_obj.get("reason").and_then(|v| v.as_str()),
            Some("unknown")
        );
        for hidden in ["prompt", "reasoning", "text", "tools"] {
            assert!(
                !failed_obj.contains_key(hidden),
                "draft field leaked: {hidden}"
            );
        }
    }

    #[tokio::test]
    async fn maybe_spawn_prefetch_reuses_identical_inflight_and_emits_failed_reason() {
        exercise_mock_prefetch(MockCase::NoCommit).await;
    }

    #[tokio::test]
    async fn cold_join_commits_once_and_keeps_telemetry_history_and_read_script() {
        exercise_mock_prefetch(MockCase::Join).await;
    }

    #[tokio::test]
    async fn stop_mid_stream_retires_joined_job_once() {
        exercise_mock_prefetch(MockCase::Stop).await;
    }

    #[tokio::test]
    async fn ready_reuse_survives_auxiliary_config_but_not_model_change() {
        exercise_mock_prefetch(MockCase::Config).await;
    }

    #[tokio::test]
    async fn clearing_history_only_retires_matching_shadow() {
        exercise_mock_prefetch(MockCase::Clear).await;
    }

    #[tokio::test]
    async fn uploading_material_retires_the_job_for_the_previous_revision() {
        exercise_mock_prefetch(MockCase::Upload).await;
    }

    #[tokio::test]
    async fn ready_turn_replays_refreshed_snapshot_without_second_request() {
        exercise_mock_prefetch(MockCase::Replay).await;
    }

    #[tokio::test]
    async fn failed_ready_save_releases_job_without_publishing_draft_or_retrying_model() {
        exercise_mock_prefetch(MockCase::SaveFailure).await;
    }

    #[tokio::test]
    async fn length_stop_in_joined_step_keeps_staged_narration_and_commits_once() {
        exercise_mock_prefetch(MockCase::ThinkingLimit).await;
    }

    #[derive(Clone, Copy, PartialEq, Eq)]
    enum MockCase { NoCommit, Join, ThinkingLimit, Stop, Config, Clear, Upload, Replay, SaveFailure, Leave, ReturnReady, ReturnChanged, ReturnEarly, SwitchBook }

    #[tokio::test]
    async fn prefill_saves_without_a_webview_and_survives_navigation() {
        exercise_stage_prefetch(MockCase::Leave, "mindmap").await;
    }

    #[tokio::test]
    async fn prefill_ready_before_departure_can_be_consumed_after_return() {
        exercise_mock_prefetch(MockCase::ReturnReady).await;
    }

    #[tokio::test]
    async fn prefill_return_does_not_reuse_an_edited_graph() {
        exercise_stage_prefetch(MockCase::ReturnChanged, "mindmap").await;
    }

    #[tokio::test]
    async fn prefill_rejoins_running_step_after_a_round_trip() {
        exercise_stage_prefetch(MockCase::ReturnEarly, "math").await;
    }

    #[tokio::test]
    async fn prefill_preserves_partial_chat_across_notebooks() {
        exercise_mock_prefetch(MockCase::SwitchBook).await;
    }

    async fn exercise_mock_prefetch(case: MockCase) {
        exercise_stage_prefetch(case, "canvas").await;
    }

    #[tokio::test]
    async fn math_and_mindmap_replay_the_prefilled_step_once() {
        for stage in ["math", "mindmap"] {
            exercise_stage_prefetch(MockCase::Replay, stage).await;
        }
    }

    async fn exercise_stage_prefetch(case: MockCase, stage: &str) {
        let success = case != MockCase::NoCommit;
        let dir = std::env::temp_dir().join(format!("jj_prefetch_reuse_{}", Uuid::new_v4()));
        let _ = std::fs::create_dir_all(&dir);
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let calls = Arc::new(AtomicUsize::new(0));
        let server_calls = Arc::clone(&calls);
        let release = Arc::new(tokio::sync::Notify::new());
        let server_release = Arc::clone(&release);
        let server = tokio::spawn(async move {
            loop {
                let Ok((mut socket, _)) = listener.accept().await else {
                    return;
                };
                let mut buf = Vec::with_capacity(4096);
                let mut chunk = [0u8; 2048];
                while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
                    let Ok(n) = socket.read(&mut chunk).await else {
                        return;
                    };
                    if n == 0 {
                        return;
                    }
                    buf.extend_from_slice(&chunk[..n]);
                }
                if let Some(hdr_end) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                    let headers = String::from_utf8_lossy(&buf[..hdr_end]);
                    let cl = headers
                        .lines()
                        .find_map(|l| {
                            let lower = l.to_ascii_lowercase();
                            lower
                                .strip_prefix("content-length:")
                                .and_then(|v| v.trim().parse::<usize>().ok())
                        })
                        .unwrap_or(0);
                    let mut body_read = buf.len().saturating_sub(hdr_end + 4);
                    while body_read < cl {
                        let Ok(n) = socket.read(&mut chunk).await else {
                            return;
                        };
                        if n == 0 {
                            break;
                        }
                        body_read += n;
                    }
                }
                let round = server_calls.fetch_add(1, Ordering::SeqCst);
                let _ = socket
                    .write_all(
                        b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-cache\r\nConnection: close\r\n\r\n",
                    )
                    .await;
                if case == MockCase::ThinkingLimit && round == 1 {
                    let data = serde_json::json!({
                        "choices":[{"index":0,"delta":{"reasoning_content":"保留已写讲稿"},"finish_reason":"length"}],
                        "usage":{"prompt_tokens":123,"completion_tokens":321}
                    });
                    socket.write_all(format!("data: {data}\n\ndata: [DONE]\n\n").as_bytes()).await.unwrap();
                    continue;
                }
                let _ = socket
                    .write_all(
                        b"data: {\"choices\":[{\"index\":0,\"delta\":{\"content\":\"\xe5\x85\x88\xe7\x9c\x8b\xe5\xae\x9a\xe4\xb9\x89\xe3\x80\x82\"}}]}\n\n",
                    )
                    .await;
                let _ = socket.flush().await;
                if round == 0 { server_release.notified().await; }
                if success {
                    let (name, args) = if round == 0 {
                        ("stage_point_and_say", serde_json::json!({
                            "pose": "explaining", "bubble": "从同一个定义出发，把例子里的每一个量代回去，就能看清楚各项符号与原来条件之间的关系。"
                        }))
                    } else {
                        ("commit_step", serde_json::json!({"summary": "代入示例", "isFinal": true}))
                    };
                    let data = serde_json::json!({
                        "choices":[{"index":0,"delta":{"tool_calls":[{
                            "index":0, "id":format!("call-{round}"), "type":"function",
                            "function":{"name": name, "arguments":args.to_string()}
                        }]}}],
                        "usage":{"prompt_tokens":120,"completion_tokens":15}
                    });
                    let _ = socket.write_all(format!("data: {data}\n\n").as_bytes()).await;
                }
                let _ = socket
                    .write_all(
                        b"data: {\"choices\":[{\"index\":0,\"delta\":{},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n",
                    )
                    .await;
                let _ = socket.shutdown().await;
            }
        });

        let vault = Arc::new(VaultStore::new(dir.join("vault")).unwrap());
        let mut doc = vault.create_notebook("测试笔记本").unwrap();
        if success {
            doc.active_session_id = Some("lesson".into());
            doc.step_histories = Some(Default::default());
            doc.sessions.push(serde_json::from_value(serde_json::json!({
                "id":"lesson", "title":"代入", "teachingMode":format!("{stage}-step"), "activeStage":stage,
                "messages":[{"id":"user","role":"user","text":"学习代入","createdAt":Utc::now()}],
                "updatedAt":Utc::now()
            })).unwrap());
            doc.steps.push(serde_json::from_value(serde_json::json!({
                "stepIndex":1, "summary":"定义", "canvasRev":doc.revision,
                "cards":[], "edges":[], "focus": {"pose":"explaining","handover":false}, "createdAt":Utc::now()
            })).unwrap());
        }
        let auth = Arc::new(CredentialManager::new(dir.clone()));
        auth.upsert_custom_provider(
            CustomProviderConfig {
                id: "custom-prefetch-mock".into(),
                name: "Prefetch Mock".into(),
                protocol: "open-ai-completions".into(),
                base_url: format!("http://{addr}/v1"),
                models: vec!["mock".into()],
                api_key_configured: false,
            },
            Some("test-key".into()),
        )
        .await
        .unwrap();
        let llm = Arc::new(LlmRegistry::new(Arc::clone(&auth)));
        let skills = Arc::new(RwLock::new(SkillRegistry::new(None, vec![], None)));
        let runtime = Arc::new(AcademyRuntime::new(
            dir.clone(),
            auth,
            llm,
            vault,
            skills,
            doc.clone(),
        ));
        {
            let mut cfg = runtime.config.write().await;
            cfg.provider = "custom-prefetch-mock".into();
            cfg.model = "mock".into();
            cfg.prefetch_next_step = true;
        }
        let (tx, mut rx) = mpsc::unbounded_channel();
        runtime.set_prefetch_observer_sync(Some(tx));
        let focus = runtime.focus.read().await.clone();
        let turn_key = crate::sessions::session_turn_key(&doc.id, doc.active_session_id.as_deref());

        if success {
            let start = |rev| runtime.prefetch_next_step(
                "下一步".into(), Some(doc.id.clone()), doc.active_session_id.clone(), rev, 2,
            );
            assert_eq!(start(doc.revision + 1).await.unwrap().status, "skipped:stale-view");
            let ack = start(doc.revision).await.unwrap();
            let job = ack.record.unwrap().job_id;
            assert_eq!(rx.recv().await.unwrap().state, "queued");
            assert!(runtime.wait_prefetch_change(job + 1, "queued").await.is_none());
            let watched = Arc::clone(&runtime);
            let wait = tokio::spawn(async move { watched.wait_prefetch_change(job, "queued").await });
            tokio::task::yield_now().await;
            assert!(!wait.is_finished());
            if matches!(case, MockCase::Leave | MockCase::SwitchBook | MockCase::ReturnEarly
                | MockCase::ReturnReady | MockCase::ReturnChanged) {
                // No UI reader. The provider pauses after its first delta.
                let checkpoint = tokio::time::timeout(std::time::Duration::from_secs(3), async {
                    loop {
                        let saved = runtime.vault.load_notebook(&doc.id).unwrap();
                        if saved.sessions.first().is_some_and(|s| s.messages.len() == 3) {
                            break saved;
                        }
                        tokio::time::sleep(std::time::Duration::from_millis(25)).await;
                    }
                }).await.expect("the first delta should be durable before the provider finishes");
                let row = &checkpoint.sessions[0].messages[2];
                assert_eq!(row.text, "先看定义。");
                assert_eq!(row.is_error, Some(true));
                assert!(row.turn_recovery.is_none());
                if case == MockCase::SwitchBook {
                    let other = runtime.vault.create_notebook("另一本").unwrap();
                    runtime.switch_notebook(&other.id).await.unwrap();
                    release.notify_one();
                    assert_eq!(wait.await.unwrap().unwrap().state, "discarded");
                    assert!(runtime.get_document().await.sessions.is_empty());
                    let reopened = runtime.switch_notebook(&doc.id).await.unwrap();
                    assert_eq!(reopened.sessions[0].messages[2].text, row.text);
                    assert_eq!(reopened.steps.len(), 1);
                } else {
                    if case == MockCase::ReturnReady {
                        release.notify_one();
                        assert_eq!(rx.recv().await.unwrap().state, "ready");
                    }
                    // The navigation save was captured before the first token.
                    let mut hub = doc.clone();
                    hub.sync_active_session_stage();
                    hub.active_session_id = None;
                    runtime.set_document(hub).await.unwrap();
                    assert_eq!(runtime.get_document().await.sessions[0].messages.len(), 3);
                    if matches!(case, MockCase::Leave | MockCase::ReturnChanged) {
                        release.notify_one();
                        assert_eq!(rx.recv().await.unwrap().state, "ready");
                        assert!(runtime.get_document().await.active_session_id.is_none());
                        assert_eq!(runtime.get_document().await.steps.len(), 1);
                    }
                    let mut back = doc.clone();
                    if case == MockCase::ReturnReady {
                        back.steps[0].focus.tts_bubble = Some("返回时读稿已缓存".into());
                    }
                    if case == MockCase::ReturnChanged {
                        back.mindmap.title = "新的教学内容".into();
                    }
                    back.revision += 1;
                    runtime.set_document(back.clone()).await.unwrap();
                    if case == MockCase::ReturnChanged {
                        assert!(runtime.prefetch_slot.read().await.is_none());
                        assert_eq!(runtime.get_document().await.mindmap.title, "新的教学内容");
                        assert_eq!(runtime.get_document().await.steps.len(), 1);
                        server.abort();
                        let _ = std::fs::remove_dir_all(&dir);
                        return;
                    }
                    if case == MockCase::ReturnEarly {
                        let again = start(back.revision).await.unwrap();
                        assert_eq!(again.status, "reused");
                        let queued = again.record.unwrap();
                        assert_eq!((queued.job_id, queued.base_canvas_rev), (job, back.revision));
                        release.notify_one();
                    }
                    let terminal = tokio::time::timeout(std::time::Duration::from_secs(5), wait)
                        .await.unwrap().unwrap().unwrap();
                    assert_eq!(terminal.state, "ready");
                    let again = start(back.revision).await.unwrap();
                    assert_eq!(again.status, "reused");
                    let current = again.record.unwrap();
                    assert_eq!((current.job_id, current.base_canvas_rev, current.state.as_str()),
                        (job, back.revision, "ready"));
                    let mut late = checkpoint;
                    late.revision = back.revision;
                    late.steps.clone_from(&back.steps);
                    runtime.set_document(late).await.unwrap();
                    let saved = runtime.vault.load_notebook(&doc.id).unwrap();
                    assert_eq!(saved.revision, back.revision);
                    assert_eq!(saved.steps.len(), 1);
                    let rows = &saved.sessions[0].messages;
                    assert_eq!(rows.len(), 3);
                    assert_eq!(rows[2].text, "先看定义。先看定义。");
                    assert_ne!(rows[2].is_error, Some(true));
                    assert!(rows[2].timeline.iter().any(|t| matches!(t, MessageTimelineEntry::Tool {
                        tool_name, pending: Some(false), .. } if tool_name == "commit_step")));
                    assert_eq!(calls.load(Ordering::SeqCst), 2);
                    let chat = runtime.read_prefetch_chat(job, &doc.id, "lesson", doc.revision, 2, 0).await.unwrap();
                    assert!(chat.ready);
                    assert!(runtime.read_prefetch_chat(job, &doc.id, "other", doc.revision, 2, 0).await.is_none());
                    if case == MockCase::ReturnReady {
                        // The WebView persists Next before requesting consumption.
                        let mut pending = saved;
                        let rows = &mut pending.sessions[0].messages;
                        rows.push(serde_json::from_value(serde_json::json!({
                            "id":"u-next","role":"user","text":"下一步","createdAt":Utc::now()
                        })).unwrap());
                        rows.push(serde_json::from_value(serde_json::json!({
                            "id":"a-return","role":"assistant","text":"","createdAt":Utc::now(),
                            "turnRecovery":{"assistantId":"a-return","userMessageId":"u-next","isNextStep":true}
                        })).unwrap());
                        runtime.set_document(pending).await.unwrap();
                        assert_eq!(runtime.get_document().await.sessions[0].messages.len(), 5);
                    }
                    let (events, mut stream) = mpsc::channel(32);
                    runtime.run_turn("下一步".into(), true, true, None, Some(doc.id.clone()),
                        doc.active_session_id.clone(), Some("a-return".into()), None, None, events).await;
                    let committed = runtime.get_document().await;
                    assert_eq!(committed.steps.len(), 2);
                    assert!(committed.revision > back.revision);
                    assert_eq!(committed.steps[1].canvas_rev, committed.revision);
                    assert_eq!(committed.steps[0].focus.tts_bubble, back.steps[0].focus.tts_bubble);
                    let mut commits = 0;
                    while let Ok(ev) = stream.try_recv() {
                        if let RuntimeEvent::UiEffect { effect: crate::StudyUiEffect::StepCommitted {snapshot} } = ev {
                            commits += 1;
                            assert_eq!(snapshot.canvas_rev, committed.revision);
                        }
                    }
                    assert_eq!(commits, 1);
                    assert_eq!(calls.load(Ordering::SeqCst), 2);
                    assert!(!committed.sessions[0].messages.iter().any(|m| m.id.starts_with("prefill-")));
                    runtime.set_document(back).await.unwrap();
                    assert_eq!(runtime.get_document().await.steps.len(), 2);
                }
                server.abort();
                let _ = std::fs::remove_dir_all(&dir);
                return;
            }
            if case == MockCase::Config {
                release.notify_one();
                let ready = rx.recv().await.unwrap();
                assert_eq!(ready.state, "ready");
                let mut cfg = runtime.get_config().await;
                cfg.tts_script_model = "other-script".into();
                runtime.update_config(cfg.clone()).await;
                let reused = start(doc.revision).await.unwrap();
                assert_eq!(reused.status, "reused");
                assert_eq!(reused.record.unwrap().job_id, job);
                assert_eq!(rx.recv().await.unwrap().state, "ready");
                cfg.model = "changed".into();
                runtime.update_config(cfg).await;
                assert_eq!(rx.recv().await.unwrap().reason.as_deref(), Some("config-changed"));
                assert!(runtime.prefetch_slot.read().await.is_none());
                assert_eq!(calls.load(Ordering::SeqCst), 2);
                assert!(rx.try_recv().is_err());
                server.abort();
                let _ = std::fs::remove_dir_all(&dir);
                return;
            }
            if case == MockCase::Upload {
                runtime.save_uploaded_study_material(&doc.id, "note.txt", None, "YWJj".into())
                    .await.unwrap();
                assert!(runtime.prefetch_inflight.read().await.is_none());
                assert_eq!(rx.try_recv().unwrap().reason.as_deref(), Some("revision-changed"));
                assert_eq!(wait.await.unwrap().unwrap().state, "discarded");
                assert_eq!(runtime.get_document().await.revision, doc.revision + 1);
                server.abort();
                let _ = std::fs::remove_dir_all(&dir);
                return;
            }
            if case == MockCase::Clear {
                runtime.clear_session_state(&doc.id, "elsewhere").await;
                assert!(runtime.prefetch_inflight.read().await.is_some());
                runtime.clear_session_state(&doc.id, "lesson").await;
                assert_eq!(wait.await.unwrap().unwrap().reason.as_deref(), Some("session-cleared"));
                assert_eq!(rx.recv().await.unwrap().state, "discarded");
                release.notify_one();
                tokio::task::yield_now().await;
                assert!(rx.try_recv().is_err());
                assert!(runtime.prefetch_slot.read().await.is_none());
                assert!(runtime.prefetch_inflight.read().await.is_none());
                server.abort();
                let _ = std::fs::remove_dir_all(&dir);
                return;
            }
            let mut with_tts = doc.clone();
            with_tts.steps[0].focus.tts_bubble = Some("缓存的读稿".into());
            runtime.set_document(with_tts).await.unwrap();
            let (events, mut stream) = mpsc::channel(32);
            if matches!(case, MockCase::Replay | MockCase::SaveFailure) {
                let chat = |cursor| runtime.read_prefetch_chat(job, &doc.id, "lesson", doc.revision, 2, cursor);
                assert!(runtime.read_prefetch_chat(job, &doc.id, "other", doc.revision, 2, 0).await.is_none());
                assert!(runtime.read_prefetch_chat(job + 1, &doc.id, "lesson", doc.revision, 2, 0).await.is_none());
                let first = chat(0).await.unwrap();
                assert!(!first.ready);
                assert!(matches!(&first.entries[..], [kernel_vault::MessageTimelineEntry::Text { text }] if text == "先看定义。"));
                release.notify_one();
                assert_eq!(rx.recv().await.unwrap().state, "ready");
                assert_eq!(wait.await.unwrap().unwrap().state, "ready");
                let rest = chat(first.cursor).await.unwrap();
                assert!(rest.ready);
                let json = serde_json::to_string(&rest).unwrap();
                assert!(json.contains("commit_step"));
                assert_eq!(json.matches("先看定义。").count(), 1);
                assert!(rest.entries.iter().any(|entry| matches!(entry,
                    MessageTimelineEntry::Tool { tool_name, arguments: Some(args), pending: Some(false), .. }
                    if tool_name == "commit_step" && args.contains("代入示例"))));
                for key in ["uiEffect", "document", "history", "sessionId", "prompt"] {
                    assert!(!json.contains(&format!("\"{key}\"")), "{json}");
                }
                assert!(runtime.read_prefetch_chat(job, &doc.id, "lesson", doc.revision + 1, 2, 0).await.is_none());
                assert!(runtime.read_prefetch_chat(job, &doc.id, "lesson", doc.revision, 3, 0).await.is_none());
                assert_eq!(runtime.get_document().await.steps.len(), 1, "{stage} leaked a draft");
                // Simulate a queued snapshot from before the read script was cached.
                runtime.prefetch_slot.write().await.as_mut().unwrap().recorded_events.insert(
                    0, RecordedPrefetchEvent {
                        event: RuntimeEvent::UiEffect {
                            effect: crate::StudyUiEffect::CanvasMutated {
                                document: doc.clone(), focus_target_id: None,
                            },
                        },
                        sent_live: false,
                    },
                );
                if case == MockCase::SaveFailure {
                    std::fs::write(runtime.vault.root().join("notebooks.json"), b"{").unwrap();
                }
                runtime.run_turn("下一步".into(), true, true, None, Some(doc.id.clone()),
                    doc.active_session_id.clone(), Some("a-ready".into()), None, None, events).await;
                assert!(matches!(stream.try_recv(), Ok(RuntimeEvent::TurnStarted { .. })));
                let terminal = rx.try_recv().unwrap();
                assert_eq!(terminal.job_id, job);
                assert!(chat(0).await.is_none());
                if case == MockCase::SaveFailure {
                    assert_eq!(terminal.state, "failed");
                    assert_eq!(terminal.reason.as_deref(), Some("save-failed"));
                    assert!(matches!(stream.try_recv(), Ok(RuntimeEvent::Error { .. })));
                    assert!(matches!(stream.try_recv(), Ok(RuntimeEvent::TurnFinished { step_committed: false, .. })));
                    assert!(stream.try_recv().is_err());
                    assert_eq!(runtime.get_document().await.steps.len(), 1);
                    assert!(runtime.history.read().await.is_empty());
                } else {
                    assert_eq!(terminal.state, "consumed");
                    let Ok(RuntimeEvent::UiEffect { effect: crate::StudyUiEffect::CanvasMutated {
                        document, ..
                    } }) = stream.try_recv() else { panic!("missing committed snapshot") };
                    assert_eq!(document.steps[0].focus.tts_bubble.as_deref(), Some("缓存的读稿"));
                    assert_eq!(runtime.get_document().await.steps.len(), 2);
                }
                assert!(rx.try_recv().is_err());
                assert!(runtime.prefetch_slot.read().await.is_none());
                assert!(runtime.prefetch_cancel.read().await.is_none());
                assert!(runtime.turn_cancels.read().await.is_empty());
                assert_eq!(calls.load(Ordering::SeqCst), 2);
                server.abort();
                let _ = std::fs::remove_dir_all(&dir);
                return;
            }
            let (id, token) = runtime.register_turn_cancel(&turn_key).await;
            let join = runtime.try_apply_prefetched_turn(true, None, "下一步", turn_key.clone(),
                doc.id.clone(), doc.active_session_id.clone(), Some("a-joined".into()), &events, id, &token);
            let (result, ()) = tokio::join!(join, async {
                assert!(matches!(stream.recv().await, Some(RuntimeEvent::TurnStarted { .. })));
                assert!(matches!(stream.recv().await, Some(RuntimeEvent::TextDelta { .. })));
                assert_eq!(runtime.get_document().await.steps.len(), 1);
                if case == MockCase::Stop {
                    runtime.cancel_turn(Some(&turn_key)).await;
                } else {
                    release.notify_one();
                }
            });
            if case == MockCase::Stop {
                assert_eq!(result, PrefetchJoinOutcome::NotUsed);
                assert!(token.is_cancelled());
                assert_eq!(wait.await.unwrap().unwrap().state, "discarded");
                assert_eq!(rx.recv().await.unwrap().reason.as_deref(), Some("cancelled"));
                release.notify_one();
                tokio::task::yield_now().await;
                assert!(rx.try_recv().is_err());
                assert!(stream.try_recv().is_err());
                assert_eq!(runtime.get_document().await.steps.len(), 1);
                assert!(runtime.prefetch_inflight.read().await.is_none());
                assert!(runtime.prefetch_slot.read().await.is_none());
                assert!(runtime.turn_cancels.read().await.is_empty());
                assert_eq!(calls.load(Ordering::SeqCst), 1);
                server.abort();
                let _ = std::fs::remove_dir_all(&dir);
                return;
            }
            assert_eq!(result, PrefetchJoinOutcome::Handled);
            server.abort();
            for state in ["ready", "consumed"] {
                let event = rx.try_recv().unwrap();
                assert_eq!((event.job_id, event.state.as_str()), (job, state));
            }
            assert!(rx.try_recv().is_err());
            assert!(matches!(wait.await.unwrap().unwrap().state.as_str(), "ready" | "consumed"));
            assert_eq!(runtime.wait_prefetch_change(job, "ready").await.unwrap().state, "consumed");
            let expected = if case == MockCase::ThinkingLimit { 3 } else { 2 };
            assert_eq!(calls.load(Ordering::SeqCst), expected);
            let mut tail = Vec::new();
            while let Ok(ev) = stream.try_recv() { tail.push(ev); }
            if case == MockCase::ThinkingLimit {
                assert_eq!(tail.iter().filter(|e| matches!(e, RuntimeEvent::ReasoningDelta { delta }
                    if delta == "保留已写讲稿")).count(), 1);
            }
            assert_eq!(tail.iter().filter(|e| matches!(e, RuntimeEvent::TextDelta { .. })).count(), 1);
            assert_eq!(tail.iter().filter(|e| matches!(e, RuntimeEvent::UiEffect {
                effect: crate::StudyUiEffect::StepCommitted { .. } })).count(), 1);
            assert!(matches!(tail.last(), Some(RuntimeEvent::TurnFinished { step_committed: true, .. })));
            // A delayed optimistic save must never roll a narration-only Step back.
            runtime.set_document(doc.clone()).await.unwrap();
            let saved = runtime.vault.load_notebook(&doc.id).unwrap();
            assert_eq!(saved.steps.len(), 2);
            assert_eq!(saved.steps[0].focus.tts_bubble.as_deref(), Some("缓存的读稿"));
            assert_eq!(saved.sessions[0].messages.iter().filter(|m| m.id == "a-joined").count(), 1);
            let tel = runtime.get_session_telemetry(&doc.id, "lesson").await;
            assert_eq!((tel.turn_count, tel.step_count, tel.total_tokens), (1, expected as u32, 135));
            assert_eq!(std::fs::read_to_string(&runtime.telemetry_log_path).unwrap().lines().count(), expected);
            assert_eq!(std::fs::read_to_string(&runtime.session_log_path).unwrap().lines().count(), 3);
            runtime.session_states.write().await.clear();
            let saved_state = runtime.load_cached_or_stored_session_state(&turn_key).await.unwrap();
            assert!(!serde_json::to_string(&saved_state.history).unwrap().contains("保留已写讲稿"));
            assert!(matches!(saved_state.history[0].role, MessageRole::System));
            assert_eq!(saved_state.history.iter().filter(|m| matches!(m.role, MessageRole::Tool)).count(), 2);
            assert!(runtime.turn_cancels.read().await.is_empty());
            let _ = std::fs::remove_dir_all(&dir);
            return;
        }

        // Force both callers to contend while checking the same revision.
        let register = || runtime.maybe_spawn_prefetch(
            turn_key.clone(),
            TeachingMode::CanvasStep,
            doc.clone(),
            focus.clone(),
            SessionConversationState { history: vec![Message::user("开始")], ..Default::default() },
            "下一步".into(),
        );
        let telemetry = runtime.session_telemetry.write().await;
        let (first, second, ()) = tokio::join!(register(), register(), async {
            tokio::task::yield_now().await;
            drop(telemetry);
        });
        assert_eq!(first.record.unwrap().job_id, second.record.unwrap().job_id);
        assert!(matches!((first.status, second.status), ("started", "reused") | ("reused", "started")));

        // Wait until the first request actually arrived before releasing it.
        for _ in 0..40 {
            if calls.load(Ordering::SeqCst) >= 1 {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(25)).await;
        }
        release.notify_one();
        let mut states = Vec::new();
        while let Ok(Some(ev)) =
            tokio::time::timeout(std::time::Duration::from_secs(5), rx.recv()).await
        {
            let done = ev.state == "failed" || ev.state == "discarded" || ev.state == "ready";
            states.push((ev.state, ev.reason));
            if done {
                break;
            }
        }
        server.abort();
        let _ = std::fs::remove_dir_all(&dir);
        assert_eq!(
            calls.load(Ordering::SeqCst),
            1,
            "reuse must not start a duplicate LLM call"
        );
        assert!(
            states
                .iter()
                .any(|(st, reason)| st == "failed" && reason.as_deref() == Some("no-step-committed")),
            "expected failed/no-step-committed, got {states:?}"
        );
    }

    #[tokio::test]
    async fn try_apply_prefetched_turn_emits_turn_started_and_handles_failed_inflight() {
        let dir = std::env::temp_dir().join(format!("jj_prefetch_join_{}", Uuid::new_v4()));
        let _ = std::fs::create_dir_all(&dir);
        let vault = Arc::new(VaultStore::new(dir.join("vault")).unwrap());
        let doc = vault.create_notebook("加入测试").unwrap();
        let auth = Arc::new(CredentialManager::new(dir.clone()));
        let llm = Arc::new(LlmRegistry::new(Arc::clone(&auth)));
        let skills = Arc::new(RwLock::new(SkillRegistry::new(None, vec![], None)));
        let runtime = Arc::new(AcademyRuntime::new(
            dir.clone(),
            auth,
            llm,
            vault,
            skills,
            doc.clone(),
        ));
        let (obs_tx, mut obs_rx) = mpsc::unbounded_channel();
        runtime.set_prefetch_observer_sync(Some(obs_tx));
        let turn_key = crate::sessions::session_turn_key(&doc.id, doc.active_session_id.as_deref());
        let base_epoch = runtime.history_epoch.load(Ordering::SeqCst);
        let focus = runtime.focus.read().await.clone();

        // 1) Ready buffer emits TurnStarted before replaying buffered deltas & TurnFinished.
        let ready_buf = PrefetchBuffer {
            chat_save_failed: false,
            job_id: 1,
            turn_key: turn_key.clone(),
            prompt: "下一步".into(),
            base_canvas_rev: doc.revision,
            base_epoch,
            next_step_number: 1,
            source: Arc::new(PrefetchSource { doc: doc.clone(), config: runtime.get_config().await, chat: None }),
            resulting_document: doc.clone(),
            resulting_focus: focus.clone(),
            conversation: SessionConversationState {
                history: vec![Message::user("下一步")], ..Default::default()
            },
            generated_start: 0,
            round_stats: vec![],
            thinking_duration_sec: None,
            resulting_mode: TeachingMode::CanvasStep,
            recorded_events: vec![
                RecordedPrefetchEvent {
                    event: RuntimeEvent::TextDelta { delta: "缓存讲解".into() },
                    sent_live: false,
                },
                RecordedPrefetchEvent {
                    event: RuntimeEvent::TurnFinished {
                        step_committed: true,
                        handover: false,
                        lesson_completed: false,
                    },
                    sent_live: false,
                },
            ],
            attached_run_id: None,
            resulting_telemetry: TelemetryStats {
                turn_count: 2,
                step_count: 1,
                usage_step: Some(1),
                tokens_per_sec: 10.0,
                total_tokens: 100,
                cache_hit_pct: 50.0,
                context_usage_pct: 5.0,
                provider: "mock".into(),
                model: "mock".into(),
                reasoning_effort: ReasoningEffort::Max,
                notebook_id: Some(doc.id.clone()),
                session_id: doc.active_session_id.clone(),
            },
            assistant_text: "缓存讲解".into(),
            assistant_reasoning: String::new(),
            tool_session_msgs: Vec::new(),
        };
        // Hold the save gate across TurnStarted so invalidation deterministically
        // wins before the durable commit, even if the consumer already saw ready.
        *runtime.prefetch_slot.write().await = Some(ready_buf.clone());
        let gate = runtime.save_gate.lock().await;
        let (blocked_tx, mut blocked_rx) = mpsc::channel(8);
        let stop = CancellationToken::new();
        let (outcome, ()) = tokio::join!(
            runtime.try_apply_prefetched_turn(true, None, "下一步", turn_key.clone(),
                doc.id.clone(), doc.active_session_id.clone(), None, &blocked_tx, 9, &stop),
            async {
                assert!(matches!(blocked_rx.recv().await, Some(RuntimeEvent::TurnStarted { .. })));
                runtime.invalidate_prefetch_with_reason("config-changed").await;
                drop(gate);
            }
        );
        assert_eq!(outcome, PrefetchJoinOutcome::Handled);
        assert!(matches!(blocked_rx.try_recv(), Ok(RuntimeEvent::Error { .. })));
        assert!(matches!(blocked_rx.try_recv(), Ok(RuntimeEvent::TurnFinished { step_committed: false, .. })));
        assert_eq!(obs_rx.try_recv().unwrap().state, "discarded");
        assert!(obs_rx.try_recv().is_err());
        assert!(runtime.history.read().await.is_empty());

        // Stop while queued behind a save must release the slot immediately,
        // without waiting for unrelated disk work or retiring a replacement.
        let mut waiting = ready_buf.clone();
        waiting.job_id = 2;
        *runtime.prefetch_slot.write().await = Some(waiting);
        let gate = runtime.save_gate.lock().await;
        let stop = CancellationToken::new();
        let (outcome, ()) = tokio::join!(
            runtime.try_apply_prefetched_turn(true, None, "下一步", turn_key.clone(),
                doc.id.clone(), doc.active_session_id.clone(), None, &blocked_tx, 10, &stop),
            async {
                assert!(matches!(blocked_rx.recv().await, Some(RuntimeEvent::TurnStarted { .. })));
                stop.cancel();
            }
        );
        drop(gate);
        assert_eq!(outcome, PrefetchJoinOutcome::NotUsed);
        assert_eq!(obs_rx.try_recv().unwrap().reason.as_deref(), Some("cancelled"));
        assert!(runtime.prefetch_slot.read().await.is_none());
        assert!(runtime.history.read().await.is_empty());

        let mut ready_buf = ready_buf;
        ready_buf.job_id = 3;
        *runtime.prefetch_slot.write().await = Some(ready_buf);
        let (tx, mut rx) = mpsc::channel(16);
        let cancel = CancellationToken::new();
        // Hold the session cache until the vault write and global publication
        // have completed. Stop here must still finish the durable transaction.
        let cache = runtime.session_states.write().await;
        let apply = runtime
            .try_apply_prefetched_turn(
                true,
                None,
                "下一步",
                turn_key.clone(),
                doc.id.clone(),
                doc.active_session_id.clone(),
                Some("a-1".into()),
                &tx,
                10,
                &cancel,
            );
        let (outcome, ()) = tokio::join!(apply, async {
            while runtime.telemetry.read().await.turn_count != 2 {
                tokio::task::yield_now().await;
            }
            cancel.cancel();
            drop(cache);
        });
        assert!(runtime.session_states.read().await.contains_key(&turn_key));
        assert_eq!(runtime.session_telemetry.read().await[&turn_key].turn_count, 2);
        assert_eq!(outcome, PrefetchJoinOutcome::Handled);
        assert!(matches!(obs_rx.try_recv().ok().map(|u| u.state), Some(s) if s == "consumed"));
        assert!(matches!(rx.recv().await, Some(RuntimeEvent::TurnStarted { turn: 2 })));
        assert!(matches!(rx.recv().await, Some(RuntimeEvent::TextDelta { ref delta }) if delta == "缓存讲解"));
        assert!(matches!(rx.recv().await, Some(RuntimeEvent::TurnFinished { step_committed: true, .. })));

        let cancel = CancellationToken::new();
        // 2) Failed inflight job emits TurnStarted + Error + TurnFinished and stops without double turn.
        let (done_tx, done_rx) = tokio::sync::watch::channel(None);
        let live = Arc::new(Mutex::new(PrefetchLiveState::new()));
        let inflight = Arc::new(PrefetchInflight {
            source: Arc::new(PrefetchSource { doc: doc.clone(), config: runtime.get_config().await, chat: None }),
            job_id: 4,
            turn_key: turn_key.clone(),
            prompt: "再下一步".into(),
            base_canvas_rev: doc.revision,
            base_epoch,
            notebook_id: doc.id.clone(),
            session_id: doc.active_session_id.clone(),
            next_step_number: 2,
            turn_number: 3,
            cancel: CancellationToken::new(),
            terminal_emitted: Arc::new(AtomicBool::new(false)),
            live: Arc::clone(&live),
            done: done_rx,
        });
        *runtime.prefetch_inflight.write().await = Some(Arc::clone(&inflight));
        tokio::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(30)).await;
            let _ = done_tx.send(Some(PrefetchTerminal::Failed {
                reason: "stream-error: boom".into(),
            }));
        });
        let (tx2, mut rx2) = mpsc::channel(16);
        let outcome2 = runtime
            .try_apply_prefetched_turn(
                true,
                None,
                "再下一步",
                turn_key,
                doc.id.clone(),
                doc.active_session_id.clone(),
                Some("a-2".into()),
                &tx2,
                11,
                &cancel,
            )
            .await;
        assert_eq!(outcome2, PrefetchJoinOutcome::Handled);
        assert!(matches!(rx2.recv().await, Some(RuntimeEvent::TurnStarted { turn: 3 })));
        assert!(matches!(rx2.recv().await, Some(RuntimeEvent::Error { ref message }) if message.contains("stream-error: boom")));
        assert!(matches!(rx2.recv().await, Some(RuntimeEvent::TurnFinished { step_committed: false, .. })));

        let (done_tx, done) = tokio::sync::watch::channel(Some(PrefetchTerminal::Discarded {
            reason: "revision-changed".into(),
        }));
        let mut job = runtime.prefetch_inflight.write().await.take().unwrap();
        drop(inflight);
        Arc::get_mut(&mut job).unwrap().done = done;
        let key = job.turn_key.clone();
        *runtime.prefetch_inflight.write().await = Some(job);
        let outcome = runtime.try_apply_prefetched_turn(
            true, None, "再下一步", key, doc.id.clone(), doc.active_session_id.clone(),
            None, &tx2, 12, &cancel,
        ).await;
        assert_eq!(outcome, PrefetchJoinOutcome::Handled);
        assert!(matches!(rx2.try_recv(), Ok(RuntimeEvent::TurnStarted { .. })));
        assert!(matches!(rx2.try_recv(), Ok(RuntimeEvent::Error { .. })));
        assert!(matches!(rx2.try_recv(), Ok(RuntimeEvent::TurnFinished { step_committed: false, .. })));
        assert!(rx2.try_recv().is_err());
        drop(done_tx);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn live_attach_replays_buffered_deltas_without_duplicates_and_defers_ui_effects() {
        let mut live = PrefetchLiveState::new();
        live.push_event(RuntimeEvent::TextDelta { delta: "甲".into() }).await;
        live.push_event(RuntimeEvent::UiEffect {
            effect: crate::StudyUiEffect::PointAndSay {
                target_card_id: None,
                pose: crate::CompanionPose::Explaining,
                bubble: "讲解".into(),
            },
        }).await;
        live.push_event(RuntimeEvent::ToolFinished {
            outcome: kernel_tools::ToolOutcome {
                tool_call_id: "tool-1".into(), tool_name: "canvas_upsert_card".into(),
                content: "uncommitted".into(), is_error: false, concludes_turn: false,
                suppress_prefetch: false, lesson_completed: false,
                ui_effect: Some(crate::StudyUiEffect::PointAndSay {
                    target_card_id: None, pose: crate::CompanionPose::Explaining, bubble: "草稿".into(),
                }),
            },
        }).await;
        let (tx, mut rx) = mpsc::channel(16);
        live.attach(42, tx).await;
        live.push_event(RuntimeEvent::TextDelta { delta: "乙".into() }).await;
        live.detach();

        let mut received = Vec::new();
        while let Ok(ev) = rx.try_recv() {
            match ev {
                RuntimeEvent::TextDelta { delta } => received.push(delta),
                other => panic!("unexpected live event: {other:?}"),
            }
        }
        assert_eq!(received, vec!["甲", "乙"]);
        assert_eq!(live.events.len(), 4);
        assert!(live.events[0].sent_live);
        assert!(!live.events[1].sent_live, "UiEffect must wait until commit");
        assert!(!live.events[2].sent_live);
        assert!(live.events[3].sent_live);

        let (replacement, mut replay) = mpsc::channel(8);
        live.attach(43, replacement.clone()).await;
        live.attach(43, replacement).await;
        for expected in ["甲", "乙"] {
            assert!(matches!(replay.try_recv(), Ok(RuntimeEvent::TextDelta { delta }) if delta == expected));
        }
        assert!(replay.try_recv().is_err());
    }
}
