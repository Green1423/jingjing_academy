use crate::AcademyRuntime;
use chrono::Utc;
use kernel_llm::types::{ContentBlock, Message, MessageRole};
use kernel_prompt::CommittedSectionsState;
use kernel_vault::{
    CanvasCard, CanvasDocument, ConciergeSession, SessionMessage, SessionStageData, StageKind,
    StudySession, TeachingMode,
};
use serde::{Deserialize, Serialize};
use std::sync::atomic::Ordering;
use tokio_util::sync::CancellationToken;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub(crate) struct SessionConversationState {
    pub history: Vec<Message>,
    pub committed_prompt: CommittedSectionsState,
    pub last_runtime_ctx: Option<String>,
    pub last_skill_hash: Option<String>,
    pub last_injected_mode_skill: Option<String>,
    pub teaching_mode: TeachingMode,
    /// Short, durable goal pinned directly after the system head. It is inferred
    /// once from the session's title/first learner request and never summarized.
    pub core_direction: Option<String>,
    /// Explicit user retry marker for a failed turn; never auto-retried.
    pub pending_retry: Option<PendingRetryState>,
}

impl Default for SessionConversationState {
    fn default() -> Self {
        Self {
            history: Vec::new(),
            committed_prompt: CommittedSectionsState::default(),
            last_runtime_ctx: None,
            last_skill_hash: None,
            last_injected_mode_skill: None,
            teaching_mode: TeachingMode::GeneralChat,
            core_direction: None,
            pending_retry: None,
        }
    }
}

/// The paused part of a turn that failed mid-way. Kept in the durable session
/// state so an explicit Retry can continue without duplicating the user prompt
/// or throwing away earlier assistant/tool context.
#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct PendingRetryState {
    pub prompt: String,
    pub assistant_msg_id: Option<String>,
    pub partial_text: String,
}

/// Request payload from the UI for an explicit retry only.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct TurnRetryRequest {
    pub has_partial: bool,
    pub partial_text: Option<String>,
    pub has_tool_progress: bool,
    pub user_message_id: Option<String>,
}

pub(crate) const RETRY_CONTINUATION_KIND: &str = "retry-continuation";
pub(crate) const RETRY_CONTINUATION_TEXT: &str =
    "上一条回复在输出途中被网络或服务错误中断。已输出的部分已保留为上一条助手消息。请紧接它自然续写，不要重复已输出内容，不要重新执行已经成功的工具调用。";

pub(crate) fn retry_continuation_reminder() -> Message {
    Message::user_reminder(RETRY_CONTINUATION_KIND, RETRY_CONTINUATION_TEXT)
}

pub(crate) fn strip_retry_continuation_reminders(history: &mut Vec<Message>) {
    history.retain(|message| message.source_kind.as_deref() != Some(RETRY_CONTINUATION_KIND));
}

fn compact_prompt_text(raw: &str, max_chars: usize) -> String {
    let collapsed = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    if collapsed.chars().count() <= max_chars {
        collapsed
    } else {
        let mut short: String = collapsed.chars().take(max_chars).collect();
        short.push('…');
        short
    }
}

/// Infer one concise direction for a session: its visible subject plus the first
/// real learner request (when that adds information beyond the title or an
/// automatic Step nudge). Capping keeps the pinned system tail tiny.
pub(crate) fn derive_core_direction(
    doc: &CanvasDocument,
    session_id: Option<&str>,
    fallback_prompt: &str,
) -> Option<String> {
    let session = session_id.and_then(|sid| doc.sessions.iter().find(|s| s.id == sid));
    let title = compact_prompt_text(session.map(|s| s.title.as_str()).unwrap_or(""), 64);
    let stored_user = session.and_then(|s| {
        s.messages
            .iter()
            .find(|m| m.role == "user" && !m.text.trim().is_empty())
            .map(|m| m.text.as_str())
    });
    let intent = compact_prompt_text(stored_user.unwrap_or(fallback_prompt), 320);
    let generic = ["开始讲解。", "继续下一步。", "开始数学画板讲解。"]
        .iter()
        .any(|prefix| intent == *prefix || intent.starts_with("请围绕《") || intent.starts_with("请围绕数学画板《"));
    let direction = match (title.is_empty(), intent.is_empty(), generic) {
        (true, true, _) => return None,
        (true, false, _) => intent,
        (false, _, true) => title,
        (false, true, false) => title,
        (false, false, false) if intent.contains(&title) => intent,
        (false, false, false) => format!("{title}：{intent}"),
    };
    Some(compact_prompt_text(&direction, 420))
}

pub fn session_turn_key(notebook_id: &str, session_id: Option<&str>) -> String {
    format!("session:{}:{}", notebook_id, session_id.unwrap_or("default"))
}

pub fn concierge_turn_key(notebook_id: &str, concierge_session_id: Option<&str>) -> String {
    format!(
        "concierge:{}:{}",
        notebook_id,
        concierge_session_id.unwrap_or("default")
    )
}

/// Installs a rebuilt full system prompt at the head of a session's history.
/// Compaction keeps the previous system head until the next rebuild; replace it
/// rather than prepending so history never carries two system heads.
pub(crate) fn install_system_head(history: &mut Vec<Message>, sys_msg: Message) {
    if history
        .first()
        .is_some_and(|m| m.role == MessageRole::System)
    {
        history[0] = sys_msg;
    } else {
        history.insert(0, sys_msg);
    }
}

/// Builds a conversation state from the visible user/assistant text of a
/// session (no transient runtime reminders, mode skills, or tool chatter).
/// Used both for cold hydration and after switching the active stage/file:
/// a mode switch must not leave the new stage's turn with the previous
/// stage's tool list and skill instructions as live context.
pub(crate) fn hydrated_conversation_state(
    doc_snapshot: &CanvasDocument,
    origin_session_id: Option<&str>,
    fallback_teaching_mode: TeachingMode,
) -> SessionConversationState {
    let mut st = SessionConversationState::default();
    if let Some(sess) = doc_snapshot
        .sessions
        .iter()
        .find(|s| Some(s.id.as_str()) == origin_session_id)
    {
        st.teaching_mode = sess.teaching_mode;
        // Hydrate prior turns from persisted session messages on cold reopen (strictly isolated to this session)
        let recent_start = sess.messages.len().saturating_sub(16);
        for m in &sess.messages[recent_start..] {
            if m.role == "user" && !m.text.trim().is_empty() {
                st.history.push(Message::user(&m.text));
            } else if m.role == "assistant" && !m.text.trim().is_empty() {
                st.history.push(Message {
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
    } else {
        st.teaching_mode = fallback_teaching_mode;
    }
    st
}

/// Rotates the active file's Step list into the inactive-file archive and
/// restores the target file's own history. Called whenever the active file
/// changes (manual picker, AI `open_teaching_stage`, or background turn).
pub(crate) fn rotate_step_history(doc: &mut CanvasDocument, from: StageKind, to: StageKind) {
    if from == to {
        return;
    }
    let mut histories = doc.step_histories.take().unwrap_or_default();
    let from_owner = from
        .step_history_key()
        .and_then(|key| doc.stage_file_active_ids.as_ref()?.get(key).cloned());
    let to_owner = to
        .step_history_key()
        .and_then(|key| doc.stage_file_active_ids.as_ref()?.get(key).cloned());
    if let Some(from_key) = from.step_history_key() {
        let storage = from_owner.clone().unwrap_or_else(|| from_key.to_string());
        if storage != from_key {
            histories.remove(from_key);
        }
        if doc.steps.is_empty() {
            histories.remove(&storage);
        } else {
            histories.insert(storage, std::mem::take(&mut doc.steps));
        }
    }
    doc.steps = match (to.step_history_key(), to_owner) {
        (Some(key), Some(owner)) => {
            if key != owner {
                histories.remove(key);
            }
            histories.get(&owner).cloned().unwrap_or_default()
        }
        (Some(key), None) => histories.remove(key).unwrap_or_default(),
        _ => Vec::new(),
    };
    doc.step_histories = Some(histories);
}

/// Clears the persisted Step/focus view fields of one session. Returns true
/// only when there was something Step-related to clear.
fn clear_step_view_state(sess: &mut StudySession) -> bool {
    let Some(serde_json::Value::Object(view)) = sess.view_state.as_mut() else {
        return false;
    };
    let had_step_view = view.get("stepMode").and_then(|v| v.as_bool()).unwrap_or(false)
        || view
            .get("activeStepIndex")
            .and_then(|v| v.as_u64())
            .unwrap_or(0)
            > 0;
    view.insert("stepMode".into(), serde_json::Value::Bool(false));
    view.insert("activeStepIndex".into(), serde_json::Value::from(0));
    view.insert("focusTargetCardId".into(), serde_json::Value::Null);
    view.insert("focusPose".into(), serde_json::Value::String("idle".into()));
    view.insert("focusBubble".into(), serde_json::Value::Null);
    view.insert("lessonCompleted".into(), serde_json::Value::Bool(false));
    view.insert("lessonNextSuggestions".into(), serde_json::Value::Array(vec![]));
    had_step_view
}

fn clear_stale_step_views(doc: &mut CanvasDocument) -> bool {
    let mut changed = false;
    for sess in &mut doc.sessions {
        let stale = {
            let Some(stage) = sess.stage_data.as_ref() else {
                continue;
            };
            let Some(view) = sess.view_state.as_ref() else {
                continue;
            };
            let step_mode = view.get("stepMode").and_then(|v| v.as_bool()).unwrap_or(false);
            let index = view.get("activeStepIndex").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
            step_mode && index > 0 && !stage.steps.iter().any(|s| s.step_index == index)
        };
        if stale && clear_step_view_state(sess) {
            changed = true;
        }
    }
    changed
}

/// One-time migration for pre-1.1.3 documents, which stored one shared Step
/// list for every file in a session. Those untagged steps were historically
/// canvas lessons, so a non-canvas active file is treated as contaminated and
/// the legacy snapshots are archived under `canvas`. The option itself gives
/// us the "already migrated" signal even when the archive is empty.
pub(crate) fn migrate_legacy_step_histories(doc: &mut CanvasDocument) -> bool {
    let mut changed = false;
    for sess in &mut doc.sessions {
        let moved_to_canvas;
        {
            let Some(stage) = sess.stage_data.as_mut() else {
                continue;
            };
            if stage.step_histories.is_some() {
                continue;
            }
            let mut histories = std::collections::BTreeMap::new();
            moved_to_canvas =
                sess.active_stage.step_history_key() != Some("canvas") && !stage.steps.is_empty();
            if moved_to_canvas {
                histories.insert("canvas".to_string(), std::mem::take(&mut stage.steps));
            }
            stage.step_histories = Some(histories);
        }
        // The shared list used to be this file's list. Moving it to the canvas
        // archive leaves the current file with no Step, so any persisted
        // "Step 12 / focus bubble" now points at snapshots that no longer exist.
        // Clear those stale visual fields together with the data migration.
        if moved_to_canvas {
            clear_step_view_state(sess);
        }
        changed = true;
    }
    // Defensive for documents already migrated by an earlier 1.1.3-alpha build:
    // if the persisted Step mode points at a snapshot index the current file no
    // longer has, drop the stale Step/focus view instead of showing "Step 13"
    // with zero steps. activeStepIndex == 0 is a legitimate "start a lesson" state.
    if clear_stale_step_views(doc) {
        changed = true;
    }
    if doc.step_histories.is_none() {
        let active_stage = doc
            .active_session_id
            .as_deref()
            .and_then(|sid| doc.sessions.iter().find(|s| s.id == sid))
            .map(|s| s.active_stage)
            .unwrap_or(StageKind::None);
        let mut histories = std::collections::BTreeMap::new();
        if active_stage.step_history_key() != Some("canvas") && !doc.steps.is_empty() {
            histories.insert("canvas".to_string(), std::mem::take(&mut doc.steps));
        }
        doc.step_histories = Some(histories);
        changed = true;
    }
    let mut reclassified = false;
    for sess in &mut doc.sessions {
        if let Some(stage) = sess.stage_data.as_mut() {
            if reclassify_legacy_canvas_steps(stage, sess.active_stage) {
                reclassified = true;
            }
        }
    }
    if reclassified {
        let synced = doc.active_session_id.as_deref().and_then(|sid| {
            doc.sessions
                .iter()
                .find(|sess| sess.id == sid)
                .and_then(|sess| sess.stage_data.as_ref())
                .map(|stage| (stage.steps.clone(), stage.step_histories.clone()))
        });
        if let Some((steps, histories)) = synced {
            doc.steps = steps;
            doc.step_histories = histories;
        }
        changed = true;
    }
    // Reclassification can shrink the active file (e.g. canvas 13 → 12 after
    // recovering its mindmap Step); re-check the view against the final lists.
    if clear_stale_step_views(doc) {
        changed = true;
    }
    changed
}

/// Repairs mindmap duplicate ids produced by the pre-1.1.3 upsert bug.
/// Both the active working copy and every session snapshot are scanned; the
/// deterministic rename is identical, so copies that were in sync stay in sync.
pub(crate) fn repair_duplicate_mindmap_ids(doc: &mut CanvasDocument) -> bool {
    let mut changed = doc.mindmap.repair_duplicate_ids() > 0;
    for sess in &mut doc.sessions {
        if let Some(stage) = sess.stage_data.as_mut() {
            if stage.mindmap.repair_duplicate_ids() > 0 {
                changed = true;
            }
            if let Some(files) = stage.stage_files.as_mut() {
                for file in files {
                    if let Some(mindmap) = file.mindmap.as_mut() {
                        if mindmap.repair_duplicate_ids() > 0 {
                            changed = true;
                        }
                    }
                }
            }
        }
    }
    changed
}

fn renumber_step_snapshots(steps: &mut Vec<kernel_vault::StepSnapshot>) {
    steps.sort_by_key(|step| step.step_index);
    for (i, step) in steps.iter_mut().enumerate() {
        step.step_index = i as u32 + 1;
    }
}

/// The legacy shared Step list was not all canvas: a canvas list could also
/// contain the mindmap Step created after manually switching files (observed
/// on the 1.1.2-alpha pad: Step 13's focus target was the existing mindmap node
/// `ch1-1`). After the conservative "legacy list → canvas archive" migration,
/// recover snapshots whose focus target uniquely points at a mindmap node (and
/// not any canvas card), put them back on the mindmap timeline, and renumber
/// each file from Step 1 again. No target / ambiguous targets stay on canvas.
fn reclassify_legacy_canvas_steps(
    stage: &mut SessionStageData,
    active_stage: StageKind,
) -> bool {
    let card_ids: std::collections::BTreeSet<String> =
        stage.cards.iter().map(|card| card.id.clone()).collect();
    let mut mindmap_ids = std::collections::BTreeSet::new();
    stage.mindmap.root.visit_ids(&mut |id| {
        mindmap_ids.insert(id.to_string());
    });
    let is_mindmap_target = |step: &kernel_vault::StepSnapshot| {
        step.focus.target_card_id.as_ref().is_some_and(|id| {
            mindmap_ids.contains(id) && !card_ids.contains(id)
        })
    };
    let mut moved: Vec<kernel_vault::StepSnapshot> = Vec::new();

    // Active canvas working list (before any field-level rotation).
    if active_stage == StageKind::Canvas {
        let mut keep = Vec::with_capacity(stage.steps.len());
        for step in stage.steps.drain(..) {
            if is_mindmap_target(&step) {
                moved.push(step);
            } else {
                keep.push(step);
            }
        }
        stage.steps = keep;
    }
    // Or the archive created by this migration, or by the intermediate
    // 1.1.3-alpha build that already ran without target-aware classification.
    if let Some(histories) = stage.step_histories.as_mut() {
        if let Some(canvas_steps) = histories.get_mut("canvas") {
            let mut keep = Vec::with_capacity(canvas_steps.len());
            for step in canvas_steps.drain(..) {
                if is_mindmap_target(&step) {
                    moved.push(step);
                } else {
                    keep.push(step);
                }
            }
            *canvas_steps = keep;
        }
    }
    if moved.is_empty() {
        return false;
    }
    if active_stage == StageKind::Mindmap {
        stage.steps.extend(moved);
    } else if let Some(histories) = stage.step_histories.as_mut() {
        histories.entry("mindmap".to_string()).or_default().extend(moved);
    } else {
        // Cannot happen after migrate_legacy_step_histories made the archive Some.
        return false;
    }
    renumber_step_snapshots(&mut stage.steps);
    if let Some(histories) = stage.step_histories.as_mut() {
        for steps in histories.values_mut() {
            renumber_step_snapshots(steps);
        }
    }
    true
}

fn extract_stage_data(doc: &CanvasDocument) -> SessionStageData {
    SessionStageData {
        cards: doc.cards.clone(),
        edges: doc.edges.clone(),
        mindmap: doc.mindmap.clone(),
        slide_deck: doc.slide_deck.clone(),
        exam_paper: doc.exam_paper.clone(),
        flashcard_deck: doc.flashcard_deck.clone(),
        notes: doc.notes.clone(),
        active_note_id: doc.active_note_id.clone(),
        steps: doc.steps.clone(),
        step_histories: doc.step_histories.clone(),
        stage_files: doc.stage_files.clone(),
        stage_file_active_ids: doc.stage_file_active_ids.clone(),
        stage_file_active_names: doc.stage_file_active_names.clone(),
        branches: doc.branches.clone(),
        pin_tags: doc.pin_tags.clone(),
        ink_strokes: doc.ink_strokes.clone(),
        math_board: doc.math_board.clone(),
    }
}

fn apply_stage_data(doc: &mut CanvasDocument, stage: &SessionStageData) {
    doc.cards = stage.cards.clone();
    doc.edges = stage.edges.clone();
    doc.mindmap = stage.mindmap.clone();
    doc.slide_deck = stage.slide_deck.clone();
    doc.exam_paper = stage.exam_paper.clone();
    doc.flashcard_deck = stage.flashcard_deck.clone();
    doc.notes = stage.notes.clone();
    doc.active_note_id = stage.active_note_id.clone();
    doc.steps = stage.steps.clone();
    doc.step_histories = stage.step_histories.clone();
    doc.stage_files = stage.stage_files.clone();
    doc.stage_file_active_ids = stage.stage_file_active_ids.clone();
    doc.stage_file_active_names = stage.stage_file_active_names.clone();
    doc.branches = stage.branches.clone();
    doc.pin_tags = stage.pin_tags.clone();
    doc.ink_strokes = stage.ink_strokes.clone();
    doc.math_board = stage.math_board.clone();
}

/// Upserts messages by `id` (updating existing assistant placeholder or appending new messages)
/// so live UI saves and background Rust saves never duplicate entries.
fn merge_session_messages(target: &mut Vec<SessionMessage>, incoming: &[SessionMessage]) {
    for msg in incoming {
        if let Some(existing) = target.iter_mut().find(|m| m.id == msg.id) {
            let preserved_timeline = (msg.role == "assistant"
                && msg.timeline.is_empty()
                && !existing.timeline.is_empty())
            .then(|| existing.timeline.clone());
            *existing = msg.clone();
            if let Some(timeline) = preserved_timeline {
                existing.timeline = timeline;
            }
        } else {
            target.push(msg.clone());
        }
    }
}

impl AcademyRuntime {
    /// Registers a cancellation token strictly scoped to `turn_key`.
    /// Only cancels an older in-flight run with the EXACT same `turn_key` — never interrupts other sessions!
    pub(crate) async fn register_turn_cancel(&self, turn_key: &str) -> (u64, CancellationToken) {
        let run_id = self.turn_seq.fetch_add(1, Ordering::SeqCst) + 1;
        let token = CancellationToken::new();
        let mut map = self.turn_cancels.write().await;
        if let Some((_, prev)) = map.insert(turn_key.to_string(), (run_id, token.clone())) {
            prev.cancel();
        }
        (run_id, token)
    }

    pub(crate) async fn clear_turn_cancel(&self, turn_key: &str, run_id: u64) {
        let mut map = self.turn_cancels.write().await;
        if let Some((stored_id, _)) = map.get(turn_key) {
            if *stored_id == run_id {
                map.remove(turn_key);
            }
        }
    }

    /// Cancels either a specific `turn_key` (e.g. when user clicks Stop inside one session)
    /// or all active turns when `turn_key` is `None`.
    pub async fn cancel_turn(&self, turn_key: Option<&str>) {
        let mut map = self.turn_cancels.write().await;
        if let Some(key) = turn_key {
            if let Some((_, tok)) = map.remove(key) {
                tok.cancel();
            }
        } else {
            for (_, (_, tok)) in map.drain() {
                tok.cancel();
            }
        }
    }

    /// Cancels any running turn and frees in-memory conversation state for a deleted session.
    pub async fn clear_session_state(&self, notebook_id: &str, session_id: &str) {
        let key = session_turn_key(notebook_id, Some(session_id));
        self.cancel_turn(Some(&key)).await;
        {
            self.session_states.write().await.remove(&key);
        }
        self.remove_stored_session_state(&key);
    }

    /// Snapshot a mainline session's model context for a hidden Step follow-up fork.
    /// The child's visible `StudySession.messages` stay empty so its drawer shows
    /// only follow-up turns; the cloned history is the private model context.
    pub async fn fork_session_state(
        &self,
        notebook_id: &str,
        parent_session_id: &str,
        child_session_id: &str,
    ) -> Result<(), String> {
        let parent_key = session_turn_key(notebook_id, Some(parent_session_id));
        let child_key = session_turn_key(notebook_id, Some(child_session_id));
        let parent_state = {
            let live = self.session_states.read().await.get(&parent_key).cloned();
            match live {
                Some(state) => state,
                None => match self.load_stored_session_state(&parent_key) {
                    Some(state) => state,
                    None => {
                        // Legacy/restored sessions may have no state file yet. Hydrate
                        // from the mainline session's recent persisted messages.
                        let doc_snapshot = self.document.read().await.clone();
                        let fallback_mode = doc_snapshot
                            .sessions
                            .iter()
                            .find(|session| session.id == parent_session_id)
                            .map(|session| session.teaching_mode)
                            .unwrap_or_default();
                        self.load_or_hydrate_session_state(
                            &parent_key,
                            &doc_snapshot,
                            Some(parent_session_id),
                            fallback_mode,
                        )
                        .await
                    }
                },
            }
        };
        self.session_states
            .write()
            .await
            .insert(child_key.clone(), parent_state.clone());
        self.store_session_state(&child_key, &parent_state);
        Ok(())
    }

    /// Resolves the model-facing conversation state for a turn: live memory first,
    /// then the durable per-session state file, and only when neither exists the
    /// legacy fallback that hydrates recent user/assistant text from `canvas.json`.
    pub(crate) async fn load_or_hydrate_session_state(
        &self,
        turn_key: &str,
        doc_snapshot: &CanvasDocument,
        origin_session_id: Option<&str>,
        fallback_teaching_mode: TeachingMode,
    ) -> SessionConversationState {
        if let Some(existing) = self.session_states.read().await.get(turn_key).cloned() {
            return existing;
        }
        if let Some(restored) = self.load_stored_session_state(turn_key) {
            self.session_states
                .write()
                .await
                .insert(turn_key.to_string(), restored.clone());
            return restored;
        }
        hydrated_conversation_state(doc_snapshot, origin_session_id, fallback_teaching_mode)
    }

    /// Snapshots an isolated working `CanvasDocument` for `(origin_notebook_id, origin_session_id)`
    /// so concurrent sessions and notebook switches never corrupt each other's tool mutations.
    pub(crate) async fn snapshot_turn_doc(
        &self,
        origin_notebook_id: &str,
        origin_session_id: Option<&str>,
    ) -> CanvasDocument {
        let live = self.document.read().await.clone();
        let mut doc = if live.id == origin_notebook_id {
            live
        } else {
            self.vault
                .load_notebook(origin_notebook_id)
                .unwrap_or(live)
        };
        if let Some(sid) = origin_session_id {
            if let Some(sess) = doc.sessions.iter().find(|s| s.id == sid).cloned() {
                if let Some(stage) = &sess.stage_data {
                    apply_stage_data(&mut doc, stage);
                }
            }
            doc.active_session_id = Some(sid.to_string());
        }
        doc
    }

    /// Safely persists an isolated teaching turn's mutations back into the originating notebook
    /// (both live `self.document` if still open AND vault disk storage even if user switched notebooks!).
    /// Persists chat/tool records only, without applying any staged document edits.
    /// Used when a commit-required advancement turn ends without commit_step.
    pub(crate) async fn persist_turn_messages_only(
        &self,
        origin_notebook_id: &str,
        origin_session_id: Option<&str>,
        persisted_msgs: &[SessionMessage],
    ) {
        let Some(session_id) = origin_session_id else { return };
        if persisted_msgs.is_empty() {
            return;
        }
        let apply_to = |doc: &mut CanvasDocument| {
            if let Some(sess) = doc.sessions.iter_mut().find(|s| s.id == session_id) {
                merge_session_messages(&mut sess.messages, persisted_msgs);
                sess.updated_at = Utc::now();
            }
        };
        let mut live = self.document.write().await;
        if live.id == origin_notebook_id {
            apply_to(&mut live);
            let snapshot = live.clone();
            drop(live);
            let _ = self.vault.save_notebook(&snapshot);
        } else {
            drop(live);
            if let Ok(mut disk_doc) = self.vault.load_notebook(origin_notebook_id) {
                apply_to(&mut disk_doc);
                let _ = self.vault.save_notebook(&disk_doc);
            }
        }
    }

    /// Safely persists an isolated teaching turn's mutations back into the originating notebook
    /// (both live `self.document` if still open AND vault disk storage even if user switched notebooks!).
    pub(crate) async fn persist_turn_doc_update(
        &self,
        turn_doc: &CanvasDocument,
        origin_notebook_id: &str,
        origin_session_id: Option<&str>,
        launched_stage: Option<StageKind>,
        updated_mode: Option<TeachingMode>,
        persisted_msgs: &[SessionMessage],
    ) {
        let stage_snap = extract_stage_data(turn_doc);
        let launched_exam = launched_stage == Some(StageKind::Exam);
        let apply_to = |doc: &mut CanvasDocument| {
            // The AI works on an isolated turn snapshot. Cards created/edited by the
            // learner in the live canvas while the model (or a speculative prefetch)
            // was running are absent from that snapshot; AI tools cannot delete cards,
            // so merge missing live cards back before replacing stage data. This
            // prevents a completed turn/prefetch from swallowing existing note cards.
            let live_origin_canvas_id: Option<String> = match origin_session_id {
                Some(sid) if doc.active_session_id.as_deref() == Some(sid) => doc
                    .stage_file_active_ids
                    .as_ref()
                    .and_then(|ids| ids.get("canvas"))
                    .cloned(),
                Some(sid) => doc
                    .sessions
                    .iter()
                    .find(|s| s.id == sid)
                    .and_then(|s| s.stage_data.as_ref())
                    .and_then(|stage| stage.stage_file_active_ids.as_ref())
                    .and_then(|ids| ids.get("canvas"))
                    .cloned(),
                None => doc
                    .stage_file_active_ids
                    .as_ref()
                    .and_then(|ids| ids.get("canvas"))
                    .cloned(),
            };
            let turn_canvas_id = turn_doc
                .stage_file_active_ids
                .as_ref()
                .and_then(|ids| ids.get("canvas"))
                .cloned();
            let live_cards: Vec<CanvasCard> = match origin_session_id {
                Some(sid) if doc.active_session_id.as_deref() == Some(sid) => doc.cards.clone(),
                Some(sid) => doc
                    .sessions
                    .iter()
                    .find(|s| s.id == sid)
                    .and_then(|s| s.stage_data.as_ref())
                    .map(|st| st.cards.clone())
                    .unwrap_or_default(),
                None => doc.cards.clone(),
            };
            let mut stage_with_live_cards = stage_snap.clone();
            // Same-type `study_file_select` changes the active canvas file id.
            // In that case the live cards belong to the outgoing file's archive,
            // not to the newly selected target's working cards.
            let same_live_file = live_origin_canvas_id.is_none()
                || turn_canvas_id.is_none()
                || live_origin_canvas_id == turn_canvas_id;
            if same_live_file {
                for card in live_cards {
                    if !stage_with_live_cards.cards.iter().any(|c| c.id == card.id) {
                        stage_with_live_cards.cards.push(card);
                    }
                }
            } else if let Some(live_id) = live_origin_canvas_id.as_deref() {
                if let Some(file) = stage_with_live_cards
                    .stage_files
                    .as_mut()
                    .and_then(|files| files.iter_mut().find(|file| file.id == live_id))
                {
                    let archived_cards = file.cards.get_or_insert_with(Vec::new);
                    for card in live_cards {
                        if !archived_cards.iter().any(|c| c.id == card.id) {
                            archived_cards.push(card);
                        }
                    }
                }
            }
            doc.revision = doc.revision.max(turn_doc.revision);
            doc.merge_exam_papers(&turn_doc.exam_papers);
            if !turn_doc.topics.is_empty() {
                doc.topics = turn_doc.topics.clone();
            }
            if !turn_doc.focus_lessons.is_empty() {
                doc.focus_lessons = turn_doc.focus_lessons.clone();
            }
            if !turn_doc.schedules.is_empty() {
                doc.schedules = turn_doc.schedules.clone();
            }
            if let Some(sid) = origin_session_id {
                if let Some(sess) = doc.sessions.iter_mut().find(|s| s.id == sid) {
                    sess.stage_data = Some(stage_with_live_cards.clone());
                    if let Some(st) = launched_stage {
                        // `open_teaching_stage(stage=exam)` is only a transient mode switch for
                        // authoring/grading: the paper lives in the notebook exam bank, never on
                        // the teaching stage. Don't persist an Exam active stage.
                        if st != StageKind::Exam
                            && (sess.active_stage == StageKind::None || st != StageKind::None)
                        {
                            sess.active_stage = st;
                        }
                    }
                    if let Some(m) = updated_mode {
                        // Likewise don't make the temporary exam-mode the session's permanent
                        // teaching mode; the original stage keeps its tools after this turn.
                        if !launched_exam {
                            sess.teaching_mode = m;
                        }
                    }
                    if !persisted_msgs.is_empty() {
                        merge_session_messages(&mut sess.messages, persisted_msgs);
                    }
                    sess.updated_at = Utc::now();
                }
                if doc.active_session_id.as_deref() == Some(sid) {
                    apply_stage_data(doc, &stage_with_live_cards);
                }
            } else {
                apply_stage_data(doc, &stage_with_live_cards);
            }
        };

        let mut live_guard = self.document.write().await;
        if live_guard.id == origin_notebook_id {
            apply_to(&mut live_guard);
            let snapshot = live_guard.clone();
            drop(live_guard);
            let _ = self.vault.save_notebook(&snapshot);
        } else {
            drop(live_guard);
            if let Ok(mut disk_doc) = self.vault.load_notebook(origin_notebook_id) {
                apply_to(&mut disk_doc);
                let _ = self.vault.save_notebook(&disk_doc);
            }
        }
    }

    /// Safely persists an isolated Study Concierge (or System Concierge) turn's overview & chat updates
    /// back into the originating notebook — even if the user switched to another notebook mid-turn!
    pub(crate) async fn persist_concierge_doc_update(
        &self,
        turn_doc: &CanvasDocument,
        origin_notebook_id: &str,
        concierge_session_id: Option<&str>,
        is_system: bool,
        persisted_msgs: &[SessionMessage],
    ) {
        let apply_to = |doc: &mut CanvasDocument| {
            doc.revision = doc.revision.max(turn_doc.revision);
            doc.merge_exam_papers(&turn_doc.exam_papers);
            if !turn_doc.title.trim().is_empty() {
                doc.title = turn_doc.title.clone();
            }
            if !turn_doc.topics.is_empty() {
                doc.topics = turn_doc.topics.clone();
            }
            if !turn_doc.focus_lessons.is_empty() {
                doc.focus_lessons = turn_doc.focus_lessons.clone();
            }
            if !turn_doc.schedules.is_empty() {
                doc.schedules = turn_doc.schedules.clone();
            }
            if let Some(cid) = concierge_session_id {
                if !persisted_msgs.is_empty() {
                    if let Some(cs) = doc.concierge_sessions.iter_mut().find(|c| c.id == cid) {
                        merge_session_messages(&mut cs.messages, persisted_msgs);
                        cs.updated_at = Utc::now();
                    } else {
                        doc.concierge_sessions.insert(
                            0,
                            ConciergeSession {
                                id: cid.to_string(),
                                title: if cid == "concierge-exam" {
                                    "命题老师".into()
                                } else if is_system {
                                    "系统".into()
                                } else {
                                    "教务处".into()
                                },
                                is_system,
                                messages: persisted_msgs.to_vec(),
                                updated_at: Utc::now(),
                            },
                        );
                    }
                }
            }
        };

        let mut live_guard = self.document.write().await;
        if live_guard.id == origin_notebook_id {
            apply_to(&mut live_guard);
            let snapshot = live_guard.clone();
            drop(live_guard);
            let _ = self.vault.save_notebook(&snapshot);
        } else {
            drop(live_guard);
            if let Ok(mut disk_doc) = self.vault.load_notebook(origin_notebook_id) {
                apply_to(&mut disk_doc);
                let _ = self.vault.save_notebook(&disk_doc);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use kernel_auth::CredentialManager;
    use kernel_llm::LlmRegistry;
    use kernel_llm::types::{Message, MessageRole};
    use kernel_skills::SkillRegistry;
    use kernel_vault::{
        CanvasCard, CardKind, CompanionPose, DigestionState, ExamPaper, ExamQuestion, FocusState,
        MindmapNode, StepSnapshot, StudySession, VaultStore,
    };
    use std::sync::Arc;
    use tokio::sync::RwLock;
    use uuid::Uuid;

    fn make_test_runtime() -> (AcademyRuntime, std::path::PathBuf) {
        let tmp = std::env::temp_dir().join(format!("jj_rt_keepalive_{}", Uuid::new_v4()));
        let vault = Arc::new(VaultStore::new(tmp.join("vault")).unwrap());
        let doc = vault.create_notebook("笔记本A").unwrap();
        let auth = Arc::new(CredentialManager::new(tmp.clone()));
        let llm = Arc::new(LlmRegistry::new(Arc::clone(&auth)));
        let skills = Arc::new(RwLock::new(SkillRegistry::new(None, vec![], None)));
        let rt = AcademyRuntime::new(tmp.clone(), auth, llm, vault, skills, doc);
        (rt, tmp)
    }

    #[test]
    fn system_head_rebuild_replaces_old_head_instead_of_duplicating() {
        let mut hist = vec![Message::system("旧头"), Message::user("u")];
        install_system_head(&mut hist, Message::system("新头"));
        assert_eq!(hist.len(), 2);
        assert_eq!(hist[0].role, MessageRole::System);
        assert_eq!(hist[0].plain_text(), "新头");
        assert_eq!(hist[1].plain_text(), "u");
        assert_eq!(
            hist.iter()
                .filter(|m| m.role == MessageRole::System)
                .count(),
            1
        );

        let mut without_head = vec![Message::user("u")];
        install_system_head(&mut without_head, Message::system("新头"));
        assert_eq!(without_head.len(), 2);
        assert_eq!(without_head[0].role, MessageRole::System);
        assert_eq!(without_head[0].plain_text(), "新头");
        assert_eq!(without_head[1].plain_text(), "u");
    }

    #[tokio::test]
    async fn concurrent_sessions_do_not_cancel_each_other() {
        let (rt, tmp) = make_test_runtime();
        let k1 = session_turn_key("nb-1", Some("sess-a"));
        let k2 = session_turn_key("nb-1", Some("sess-b"));
        let kc = concierge_turn_key("nb-1", Some("csess-1"));

        let (r1, t1) = rt.register_turn_cancel(&k1).await;
        let (_r2, t2) = rt.register_turn_cancel(&k2).await;
        let (_rc, tc) = rt.register_turn_cancel(&kc).await;

        assert!(!t1.is_cancelled());
        assert!(!t2.is_cancelled());
        assert!(!tc.is_cancelled());

        // Switching sessions / resetting conversation must NOT cancel any running turn!
        rt.reset_conversation().await;
        assert!(!t1.is_cancelled());
        assert!(!t2.is_cancelled());
        assert!(!tc.is_cancelled());

        // Stopping ONLY sess-a leaves sess-b and concierge alive!
        rt.cancel_turn(Some(&k1)).await;
        assert!(t1.is_cancelled());
        assert!(!t2.is_cancelled());
        assert!(!tc.is_cancelled());

        rt.clear_turn_cancel(&k1, r1).await;
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn background_session_persists_to_origin_notebook_after_switch() {
        let (rt, tmp) = make_test_runtime();
        let mut doc_a = rt.get_document().await;
        let sess_id = "sess-bg-1";
        doc_a.sessions.push(StudySession {
            id: sess_id.into(),
            title: "后台推演会话".into(),
            teaching_mode: TeachingMode::CanvasStep,
            active_stage: StageKind::Canvas,
            messages: vec![],
            stage_data: None,
            view_state: None,
            updated_at: Utc::now(),
        });
        doc_a.active_session_id = Some(sess_id.into());
        rt.set_document(doc_a.clone()).await;

        let mut turn_doc = rt.snapshot_turn_doc(&doc_a.id, Some(sess_id)).await;

        // User creates and switches to Notebook B while Notebook A's session is still running!
        let doc_b = rt.vault.create_notebook("笔记本B").unwrap();
        rt.switch_notebook(&doc_b.id).await.unwrap();
        assert_eq!(rt.get_document().await.id, doc_b.id);

        // Background turn in Notebook A produces a new card and assistant message
        turn_doc.cards.push(CanvasCard {
            id: "bg-card-1".into(),
            kind: CardKind::Note,
            title: "后台生成的卡片".into(),
            x: 120.0,
            y: 120.0,
            width: 380.0,
            height: 200.0,
            markdown: "后台保活测试成功".into(),
            digestion: DigestionState::AiDraft,
            source_anchor: None,
            step_badge: Some(1),
            revealed: true,
            manual_height: false,
            locked_preview: false,
            ref_doc_id: None,
        });
        let bg_msg = SessionMessage {
            id: "a-bg-1".into(),
            role: "assistant".into(),
            text: "这是后台完成的讲解回复".into(),
            reasoning: None,
            tool_name: None,
            is_error: None,
            branch_label: None,
            launched_stage: Some(StageKind::Canvas),
            is_lesson_completed: None,
            next_suggestions: None,
            thinking_duration_sec: None,
            timeline: Vec::new(),
            created_at: Utc::now(),
        };

        rt.persist_turn_doc_update(
            &turn_doc,
            &doc_a.id,
            Some(sess_id),
            Some(StageKind::Canvas),
            Some(TeachingMode::CanvasStep),
            &[bg_msg],
        )
        .await;

        // Notebook B must remain untouched!
        let live_b = rt.get_document().await;
        assert_eq!(live_b.id, doc_b.id);
        assert!(!live_b.cards.iter().any(|c| c.id == "bg-card-1"));

        // Reloading Notebook A from disk must contain the background session's card & reply!
        let reloaded_a = rt.vault.load_notebook(&doc_a.id).unwrap();
        let sess = reloaded_a.sessions.iter().find(|s| s.id == sess_id).unwrap();
        assert!(sess
            .stage_data
            .as_ref()
            .unwrap()
            .cards
            .iter()
            .any(|c| c.id == "bg-card-1"));
        assert!(sess
            .messages
            .iter()
            .any(|m| m.id == "a-bg-1" && m.text.contains("后台完成")));

        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn persist_keeps_live_cards_in_outgoing_file_after_ai_file_switch() {
        let (rt, tmp) = make_test_runtime();
        let mut doc = rt.get_document().await;
        let sess_id = "sess-file-switch-merge";
        let card = |id: &str, title: &str| CanvasCard {
            id: id.into(),
            kind: CardKind::Note,
            title: title.into(),
            x: 20.0,
            y: 30.0,
            width: 380.0,
            height: 200.0,
            markdown: title.into(),
            digestion: DigestionState::AiDraft,
            source_anchor: None,
            step_badge: None,
            revealed: true,
            manual_height: false,
            locked_preview: false,
            ref_doc_id: None,
        };
        let mut stage = extract_stage_data(&doc);
        stage.cards = vec![card("card-a", "旧文件 A")];
        stage.edges = vec![];
        stage.stage_file_active_ids = Some(std::collections::BTreeMap::from([(
            "canvas".to_string(),
            "file-a".to_string(),
        )]));
        stage.stage_file_active_names = Some(std::collections::BTreeMap::from([(
            "canvas".to_string(),
            "文件 A.canvas".to_string(),
        )]));
        doc.sessions.push(StudySession {
            id: sess_id.into(),
            title: "文件切换测试".into(),
            teaching_mode: TeachingMode::CanvasStep,
            active_stage: StageKind::Canvas,
            messages: vec![],
            stage_data: Some(stage),
            view_state: None,
            updated_at: Utc::now(),
        });
        doc.active_session_id = Some(sess_id.into());
        doc.cards = vec![card("card-a", "旧文件 A")];
        doc.edges = vec![];
        doc.stage_file_active_ids = Some(std::collections::BTreeMap::from([(
            "canvas".to_string(),
            "file-a".to_string(),
        )]));
        doc.stage_file_active_names = Some(std::collections::BTreeMap::from([(
            "canvas".to_string(),
            "文件 A.canvas".to_string(),
        )]));
        doc.stage_files = Some(vec![]);
        rt.set_document(doc.clone()).await;

        let mut turn_doc = rt.snapshot_turn_doc(&doc.id, Some(sess_id)).await;
        let old_snapshot = kernel_vault::StageFileSnapshot {
            id: "file-a".into(),
            kind: StageKind::Canvas,
            file_name: "文件 A.canvas".into(),
            updated_at: "2026-12-17T00:00:00Z".into(),
            cards: Some(vec![card("card-a", "旧文件 A")]),
            edges: Some(vec![]),
            pin_tags: Some(vec![]),
            ink_strokes: Some(vec![]),
            mindmap: None,
            math_board: None,
            slide_deck: None,
            flashcard_deck: None,
            steps: vec![],
        };
        turn_doc.stage_files = Some(vec![old_snapshot]);
        turn_doc.stage_file_active_ids = Some(std::collections::BTreeMap::from([(
            "canvas".to_string(),
            "file-b".to_string(),
        )]));
        turn_doc.stage_file_active_names = Some(std::collections::BTreeMap::from([(
            "canvas".to_string(),
            "文件 B.canvas".to_string(),
        )]));
        turn_doc.cards = vec![card("card-b", "新文件 B")];
        turn_doc.sync_active_session_stage();

        // Learner adds a note card to live file A while the model is switching.
        let mut live = rt.get_document().await;
        live.cards.push(card("card-live-a", "用户刚写的 A 卡"));
        rt.set_document(live).await;

        rt.persist_turn_doc_update(
            &turn_doc,
            &doc.id,
            Some(sess_id),
            None,
            None,
            &[],
        )
        .await;

        let live = rt.get_document().await;
        assert_eq!(live.cards.len(), 1, "live cards from A must not be merged into B");
        assert_eq!(live.cards[0].id, "card-b");
        let archived = live
            .stage_files
            .as_ref()
            .unwrap()
            .iter()
            .find(|file| file.id == "file-a")
            .unwrap();
        let archived_cards = archived.cards.as_ref().unwrap();
        assert!(archived_cards.iter().any(|card| card.id == "card-a"));
        assert!(archived_cards.iter().any(|card| card.id == "card-live-a"));
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn exam_stage_launch_does_not_persist_exam_stage_or_mode_and_merges_exam_papers() {
        let (rt, tmp) = make_test_runtime();
        let mut doc = rt.get_document().await;
        let sess_id = "sess-exam-temp";
        doc.sessions.push(StudySession {
            id: sess_id.into(),
            title: "画布会话".into(),
            teaching_mode: TeachingMode::CanvasStep,
            active_stage: StageKind::Canvas,
            messages: vec![],
            stage_data: None,
            view_state: None,
            updated_at: Utc::now(),
        });
        doc.active_session_id = Some(sess_id.into());
        rt.set_document(doc.clone()).await;

        let mut turn_doc = rt.snapshot_turn_doc(&doc.id, Some(sess_id)).await;
        turn_doc.exam_papers.insert(
            0,
            ExamPaper {
                id: "exam-persist-1".into(),
                title: "瞬态命题卷".into(),
                subtitle: None,
                duration_minutes: 30,
                questions: vec![ExamQuestion {
                    id: "q-1".into(),
                    kind: "true-false".into(),
                    stem: "1 + 1 = 2".into(),
                    options: vec![],
                    correct_answers: vec!["正确".into()],
                    points: 10,
                    explanation: "显然".into(),
                    tags: vec![],
                    user_answer: None,
                    user_selections: vec![],
                    earned_points: None,
                    ai_feedback: None,
                    flagged: false,
                }],
                submitted: false,
                submitted_at: None,
                total_score: None,
                max_score: 10,
                overall_feedback: None,
                source_session_id: Some(sess_id.into()),
                created_at: Some(Utc::now()),
            },
        );

        // Simulate `open_teaching_stage(stage=exam)` in a canvas-step session:
        // the turn ends with launched_stage=Exam and current_mode=ExamMode.
        rt.persist_turn_doc_update(
            &turn_doc,
            &doc.id,
            Some(sess_id),
            Some(StageKind::Exam),
            Some(TeachingMode::ExamMode),
            &[],
        )
        .await;

        let live = rt.get_document().await;
        let sess = live.sessions.iter().find(|s| s.id == sess_id).unwrap();
        assert_eq!(sess.active_stage, StageKind::Canvas);
        assert_eq!(sess.teaching_mode, TeachingMode::CanvasStep);
        assert!(live.exam_paper.is_none());
        assert_eq!(live.exam_papers.len(), 1);
        assert_eq!(live.exam_papers[0].id, "exam-persist-1");
        assert_eq!(live.exam_papers[0].source_session_id.as_deref(), Some(sess_id));

        // The exam paper must also be durable on disk and loading is migrated/normalized.
        let reloaded = rt.vault.load_notebook(&doc.id).unwrap();
        assert_eq!(reloaded.exam_papers.len(), 1);
        assert_eq!(reloaded.exam_papers[0].id, "exam-persist-1");
        let reloaded_sess = reloaded.sessions.iter().find(|s| s.id == sess_id).unwrap();
        assert_eq!(reloaded_sess.active_stage, StageKind::Canvas);
        assert_eq!(reloaded_sess.teaching_mode, TeachingMode::CanvasStep);

        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn rolled_back_next_step_persists_chat_but_never_document_mutations() {
        let (rt, tmp) = make_test_runtime();
        let mut doc = rt.get_document().await;
        let sid = "sess-rollback";
        doc.sessions.push(StudySession {
            id: sid.into(),
            title: "保持当前 Step".into(),
            teaching_mode: TeachingMode::CanvasStep,
            active_stage: StageKind::Canvas,
            messages: vec![],
            stage_data: None,
            view_state: None,
            updated_at: Utc::now(),
        });
        doc.active_session_id = Some(sid.into());
        rt.set_document(doc.clone()).await;
        let original_revision = doc.revision;
        let original_title = doc.title.clone();
        // A failed next-step draft may have changed its private turn_doc freely;
        // the rollback path must never apply that copy to live or disk storage.
        let mut staged = doc.clone();
        staged.revision += 9;
        staged.title = "绝不能写回的暂存标题".into();
        staged.active_note_id = Some("绝不能写回的暂存笔记".into());
        assert_ne!(staged.title, original_title);
        let record = SessionMessage {
            id: "rollback-assistant".into(),
            role: "assistant".into(),
            text: "本轮没有成功提交，暂存改动已丢弃。".into(),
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
        };
        rt.persist_turn_messages_only(&doc.id, Some(sid), &[record.clone()])
            .await;
        let live = rt.get_document().await;
        assert_eq!(live.title, original_title);
        assert_eq!(live.revision, original_revision);
        assert!(live.active_note_id.is_none());
        assert_eq!(
            live.sessions.iter().find(|s| s.id == sid).unwrap().messages[0].text,
            record.text
        );
        let disk = rt.vault.load_notebook(&doc.id).unwrap();
        assert_eq!(disk.title, original_title);
        assert_eq!(disk.revision, original_revision);
        assert!(disk.active_note_id.is_none());
        assert_eq!(
            disk.sessions.iter().find(|s| s.id == sid).unwrap().messages[0].id,
            "rollback-assistant"
        );
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn math_board_survives_stage_extract_apply_and_background_persist() {
        let (rt, tmp) = make_test_runtime();
        let mut doc = rt.get_document().await;
        let sess_id = "sess-math-bg";
        doc.sessions.push(StudySession {
            id: sess_id.into(),
            title: "数学画板后台会话".into(),
            teaching_mode: TeachingMode::GeneralChat,
            active_stage: StageKind::None,
            messages: vec![],
            stage_data: None,
            view_state: None,
            updated_at: Utc::now(),
        });
        doc.active_session_id = Some(sess_id.into());
        let board = serde_json::json!({
            "version": 1,
            "title": "抛物线",
            "viewport": {"xMin": -6, "xMax": 6, "yMin": -4, "yMax": 4, "showGrid": true, "showAxes": true},
            "objects": [{"id": "p1", "kind": "point", "x": "1", "y": "2", "unknownField": "keep"}],
            "customTopField": {"nested": true}
        });
        doc.math_board = Some(board.clone());
        rt.set_document(doc.clone()).await;

        // set_document -> sync_active_session_stage persisted the board in the session
        // snapshot and on disk.
        let stored = rt.vault.load_notebook(&doc.id).unwrap();
        let stored_sess = stored.sessions.iter().find(|s| s.id == sess_id).unwrap();
        assert_eq!(
            stored_sess
                .stage_data
                .as_ref()
                .unwrap()
                .math_board
                .as_ref(),
            Some(&board)
        );

        // extract_stage_data -> apply_stage_data (used when snapshotting a turn doc).
        let stage = extract_stage_data(&doc);
        assert_eq!(stage.math_board.as_ref(), Some(&board));
        let mut cleared = doc.clone();
        cleared.math_board = None;
        apply_stage_data(&mut cleared, &stage);
        assert_eq!(cleared.math_board, Some(board.clone()));
        assert_eq!(cleared.steps.len(), doc.steps.len());
        assert_eq!(cleared.cards.len(), doc.cards.len());

        // A background turn switches the session to the math stage/mode and adds an
        // object; the updated board must be written to the session snapshot, the live
        // document and the on-disk notebook.
        let mut turn_doc = rt.snapshot_turn_doc(&doc.id, Some(sess_id)).await;
        assert_eq!(turn_doc.math_board, Some(board.clone()));
        let mut updated_board = board.clone();
        updated_board["objects"]
            .as_array_mut()
            .unwrap()
            .push(serde_json::json!({"id": "p2", "kind": "point", "x": "3", "y": "4"}));
        updated_board["objects"][0]["x"] = serde_json::json!("5");
        turn_doc.math_board = Some(updated_board.clone());
        rt.persist_turn_doc_update(
            &turn_doc,
            &doc.id,
            Some(sess_id),
            Some(StageKind::Math),
            Some(TeachingMode::MathStep),
            &[],
        )
        .await;

        let live = rt.get_document().await;
        assert_eq!(live.math_board, Some(updated_board.clone()));
        let live_sess = live.sessions.iter().find(|s| s.id == sess_id).unwrap();
        assert_eq!(live_sess.active_stage, StageKind::Math);
        assert_eq!(live_sess.teaching_mode, TeachingMode::MathStep);
        assert_eq!(
            live_sess.stage_data.as_ref().unwrap().math_board,
            Some(updated_board.clone())
        );

        let reloaded = rt.vault.load_notebook(&doc.id).unwrap();
        assert_eq!(reloaded.math_board, Some(updated_board.clone()));
        let reloaded_sess = reloaded.sessions.iter().find(|s| s.id == sess_id).unwrap();
        assert_eq!(reloaded_sess.active_stage, StageKind::Math);
        assert_eq!(reloaded_sess.teaching_mode, TeachingMode::MathStep);
        let reloaded_stage = reloaded_sess.stage_data.as_ref().unwrap();
        assert_eq!(reloaded_stage.math_board, Some(updated_board.clone()));
        assert_eq!(
            reloaded_stage.math_board.as_ref().unwrap()["objects"]
                .as_array()
                .unwrap()
                .len(),
            2
        );
        assert_eq!(
            reloaded_stage.math_board.as_ref().unwrap()["customTopField"]["nested"],
            true
        );
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[test]
    fn hydration_keeps_visible_text_and_uses_the_current_stage_mode() {
        let tmp = std::env::temp_dir().join(format!("jj_rt_hydrate_{}", Uuid::new_v4()));
        let vault = VaultStore::new(tmp.clone()).unwrap();
        let mut doc = vault.create_notebook("切换上下文测试").unwrap();
        let msg = |id: &str, role: &str, text: &str| SessionMessage {
            id: id.into(),
            role: role.into(),
            text: text.into(),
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
        };
        doc.sessions.push(StudySession {
            id: "sess-hydrate".into(),
            title: "切到导图".into(),
            teaching_mode: TeachingMode::MindmapStep,
            active_stage: StageKind::Mindmap,
            messages: vec![
                msg("u-1", "user", "先讲极限"),
                msg("a-1", "assistant", "好的，这是极限的讲解。"),
                msg("t-1", "tool", "已更新导图节点 mm-1"),
                msg("u-2", "user", "请切换到画布"),
            ],
            stage_data: None,
            view_state: None,
            updated_at: Utc::now(),
        });
        let hydrated = hydrated_conversation_state(
            &doc,
            Some("sess-hydrate"),
            TeachingMode::GeneralChat,
        );
        assert_eq!(hydrated.teaching_mode, TeachingMode::MindmapStep);
        assert_eq!(hydrated.history.len(), 3);
        assert_eq!(hydrated.history[0].plain_text(), "先讲极限");
        assert_eq!(hydrated.history[1].role, MessageRole::Assistant);
        assert_eq!(hydrated.history[2].plain_text(), "请切换到画布");
        assert!(hydrated.last_injected_mode_skill.is_none());
        assert!(hydrated.last_runtime_ctx.is_none());
        let _ = std::fs::remove_dir_all(tmp);
    }

    fn make_step(index: u32, summary: &str) -> StepSnapshot {
        StepSnapshot {
            step_index: index,
            summary: summary.into(),
            canvas_rev: index as u64,
            cards: vec![],
            edges: vec![],
            focus: FocusState {
                tts_bubble: None,
                tts_bubble_signature: None,
                narration_beats: Vec::new(),
                target_card_id: None,
                pose: CompanionPose::Explaining,
                bubble: Some(summary.into()),
                highlighted_edge_id: None,
                handover: false,
            },
            is_final: false,
            next_suggestions: vec![],
            created_at: Utc::now(),
            math_board: None,
            mindmap: None,
        }
    }

    fn doc_with_one_session(active_stage: StageKind) -> CanvasDocument {
        let tmp = std::env::temp_dir().join(format!("jj_step_history_{}", Uuid::new_v4()));
        let vault = VaultStore::new(tmp.join("vault")).unwrap();
        let mut doc = vault.create_notebook("Step 历史隔离测试").unwrap();
        doc.sessions.push(StudySession {
            id: "sess-history".into(),
            title: "多文件".into(),
            teaching_mode: TeachingMode::CanvasStep,
            active_stage,
            messages: vec![],
            stage_data: None,
            view_state: None,
            updated_at: Utc::now(),
        });
        doc.active_session_id = Some("sess-history".into());
        doc
    }

    #[test]
    fn step_history_rotates_between_files_and_restores_each_files_own_steps() {
        let mut doc = doc_with_one_session(StageKind::Canvas);
        doc.steps = vec![make_step(1, "画布第1步"), make_step(2, "画布第2步")];
        doc.sync_active_session_stage();
        // Simulate a pre-1.1.3 document: the field is absent, not an empty map.
        doc.step_histories = None;
        doc.sessions[0].stage_data.as_mut().unwrap().step_histories = None;
        assert!(doc.step_histories.is_none());

        // Legacy docs with a canvas active file keep their steps as canvas's own.
        assert!(migrate_legacy_step_histories(&mut doc));
        assert_eq!(doc.steps.len(), 2);
        assert_eq!(doc.step_histories.as_ref().unwrap().len(), 0);

        rotate_step_history(&mut doc, StageKind::Canvas, StageKind::Mindmap);
        assert!(doc.steps.is_empty());
        assert_eq!(doc.step_histories.as_ref().unwrap()["canvas"].len(), 2);
        // Mindmap starts its own numbering at Step 1, not Step 3.
        doc.steps.push(make_step(1, "导图第1步"));

        rotate_step_history(&mut doc, StageKind::Mindmap, StageKind::Canvas);
        assert_eq!(doc.steps.len(), 2);
        assert_eq!(doc.steps[0].summary, "画布第1步");
        assert_eq!(
            doc.step_histories.as_ref().unwrap()["mindmap"][0].summary,
            "导图第1步"
        );

        rotate_step_history(&mut doc, StageKind::Canvas, StageKind::Mindmap);
        assert_eq!(doc.steps.len(), 1);
        assert_eq!(doc.steps[0].summary, "导图第1步");
        assert_eq!(doc.step_histories.as_ref().unwrap()["canvas"].len(), 2);
    }

    #[test]
    fn legacy_shared_steps_on_a_mindmap_are_archived_as_canvas_steps() {
        let mut doc = doc_with_one_session(StageKind::Canvas);
        doc.steps = vec![make_step(1, "旧画布第1步"), make_step(2, "旧画布第2步")];
        doc.sync_active_session_stage();
        doc.step_histories = None;
        doc.sessions[0].stage_data.as_mut().unwrap().step_histories = None;
        // Simulates the real 1.1.2-alpha pad document: active file is mindmap
        // while the shared Step list still contains old canvas steps.
        doc.sessions[0].active_stage = StageKind::Mindmap;
        doc.sessions[0].teaching_mode = TeachingMode::MindmapStep;
        doc.sessions[0].view_state = Some(serde_json::json!({
            "stepMode": true,
            "activeStepIndex": 2,
            "focusTargetCardId": "old-card",
            "focusPose": "explaining",
            "focusBubble": "旧画布气泡",
            "lessonCompleted": true,
            "lessonNextSuggestions": ["旧画布下一步"]
        }));

        assert!(migrate_legacy_step_histories(&mut doc));
        assert!(doc.steps.is_empty());
        assert_eq!(doc.step_histories.as_ref().unwrap()["canvas"].len(), 2);
        let session_stage = doc.sessions[0].stage_data.as_ref().unwrap();
        assert!(session_stage.steps.is_empty());
        assert_eq!(session_stage.step_histories.as_ref().unwrap()["canvas"].len(), 2);
        let view = doc.sessions[0].view_state.as_ref().unwrap();
        assert_eq!(view["stepMode"], false);
        assert_eq!(view["activeStepIndex"], 0);
        assert!(view["focusTargetCardId"].is_null());
        assert_eq!(view["focusPose"], "idle");
        assert!(view["focusBubble"].is_null());
        assert_eq!(view["lessonCompleted"], false);
        assert_eq!(view["lessonNextSuggestions"], serde_json::json!([]));
        // Subsequent migrations must not keep moving a mindmap's new own Step.
        doc.steps.push(make_step(1, "导图新第1步"));
        assert!(!migrate_legacy_step_histories(&mut doc));
        assert_eq!(doc.steps[0].summary, "导图新第1步");
        // An intermediate 1.1.3-alpha build may have migrated the steps but
        // left the old viewState behind ("Step 13" with zero actual steps).
        doc.sessions[0].view_state = Some(serde_json::json!({
            "stepMode": true,
            "activeStepIndex": 13,
            "focusPose": "explaining",
            "focusBubble": "旧画布气泡"
        }));
        assert!(migrate_legacy_step_histories(&mut doc));
        let view = doc.sessions[0].view_state.as_ref().unwrap();
        assert_eq!(view["stepMode"], false);
        assert_eq!(view["activeStepIndex"], 0);
        assert!(view["focusBubble"].is_null());
        assert!(!migrate_legacy_step_histories(&mut doc));
    }

    #[test]
    fn duplicate_mindmap_ids_are_repaired_deterministically() {
        let mut doc = doc_with_one_session(StageKind::Mindmap);
        let legacy_child = MindmapNode {
            id: "mm-root".into(),
            text: "第1章 n阶行列式".into(),
            note: Some("章节导读".into()),
            mastery: None,
            collapsed: false,
            image_url: None,
            children: vec![],
        };
        doc.mindmap.root.children.push(legacy_child);
        doc.mindmap.root.children.push(MindmapNode {
            id: "mm-root-2".into(),
            text: "正常节点".into(),
            note: None,
            mastery: None,
            collapsed: false,
            image_url: None,
            children: vec![],
        });
        doc.mindmap.root.children.push(MindmapNode {
            id: "mm-root".into(),
            text: "第二个重复节点".into(),
            note: None,
            mastery: None,
            collapsed: false,
            image_url: None,
            children: vec![],
        });
        doc.sync_active_session_stage();

        assert!(repair_duplicate_mindmap_ids(&mut doc));
        let children = &doc.mindmap.root.children;
        assert_eq!(doc.mindmap.root.id, "mm-root");
        // Pre-order keeps the root, and skips an already occupied suffix.
        assert_eq!(children[0].id, "mm-root-3");
        assert_eq!(children[1].id, "mm-root-2");
        assert_eq!(children[2].id, "mm-root-4");
        assert_eq!(children[0].text, "第1章 n阶行列式");
        let active = doc.sessions[0].stage_data.as_ref().unwrap();
        assert_eq!(active.mindmap.root.children[0].id, "mm-root-3");
        let mut ids = std::collections::BTreeSet::new();
        fn collect(node: &MindmapNode, ids: &mut std::collections::BTreeSet<String>) {
            ids.insert(node.id.clone());
            for child in &node.children {
                collect(child, ids);
            }
        }
        collect(&doc.mindmap.root, &mut ids);
        assert_eq!(ids.len(), 4);
        assert!(!repair_duplicate_mindmap_ids(&mut doc));
    }

    #[test]
    fn legacy_mindmap_step_is_recovered_from_canvas_archive_by_focus_target() {
        let mut doc = doc_with_one_session(StageKind::Canvas);
        doc.mindmap.root.children.push(MindmapNode {
            id: "ch1-1".into(),
            text: "§1.1 二阶与三阶行列式".into(),
            note: None,
            mastery: None,
            collapsed: false,
            image_url: None,
            children: vec![],
        });
        let canvas_step = make_step(1, "画布 Step");
        let mut mindmap_step = make_step(2, "导图旧 Step");
        mindmap_step.focus.target_card_id = Some("ch1-1".into());
        doc.steps = vec![canvas_step, mindmap_step];
        doc.sync_active_session_stage();
        doc.step_histories = None;
        doc.sessions[0].stage_data.as_mut().unwrap().step_histories = None;
        doc.sessions[0].active_stage = StageKind::Mindmap;
        doc.sessions[0].teaching_mode = TeachingMode::MindmapStep;
        doc.sessions[0].view_state = Some(serde_json::json!({
            "stepMode": true,
            "activeStepIndex": 2,
            "focusBubble": "旧画布气泡"
        }));

        assert!(migrate_legacy_step_histories(&mut doc));
        assert_eq!(doc.steps.len(), 1);
        assert_eq!(doc.steps[0].summary, "导图旧 Step");
        assert_eq!(doc.steps[0].step_index, 1);
        assert_eq!(doc.steps[0].focus.target_card_id.as_deref(), Some("ch1-1"));
        let stage = doc.sessions[0].stage_data.as_ref().unwrap();
        assert_eq!(stage.steps.len(), 1);
        assert_eq!(stage.steps[0].summary, "导图旧 Step");
        let archived = stage.step_histories.as_ref().unwrap();
        assert_eq!(archived["canvas"].len(), 1);
        assert_eq!(archived["canvas"][0].summary, "画布 Step");
        assert_eq!(archived["canvas"][0].step_index, 1);
        assert!(archived.get("mindmap").is_none());
        let top = doc.step_histories.as_ref().unwrap();
        assert_eq!(top["canvas"].len(), 1);
        assert!(top.get("mindmap").is_none());
        // The stale Step 2 view referred to the mixed legacy list; after the
        // split the mindmap's own Step is Step 1, so the view must not jump there.
        let view = doc.sessions[0].view_state.as_ref().unwrap();
        assert_eq!(view["stepMode"], false);
        assert_eq!(view["activeStepIndex"], 0);
        assert!(view["focusBubble"].is_null());
        // Idempotent: a second load must not move the recovered mindmap Step again.
        assert!(!migrate_legacy_step_histories(&mut doc));
        assert_eq!(doc.steps[0].summary, "导图旧 Step");
    }

    #[test]
    fn pending_retry_reminder_is_stripped_without_touching_real_history() {
        let mut history = vec![
            Message::user("请解释极限"),
            super::retry_continuation_reminder(),
            Message::user_reminder("other-runtime", "保留其它提醒"),
        ];
        assert_eq!(history.len(), 3);
        super::strip_retry_continuation_reminders(&mut history);
        assert_eq!(history.len(), 2);
        assert_eq!(history[0].plain_text(), "请解释极限");
        assert_eq!(history[1].plain_text(), "保留其它提醒");
    }

    #[test]
    fn session_state_without_pending_retry_still_deserializes_and_roundtrips_prefix() {
        let old: SessionConversationState = serde_json::from_str("{}").unwrap();
        assert!(old.pending_retry.is_none());
        let state = SessionConversationState {
            pending_retry: Some(super::PendingRetryState {
                prompt: "请解释极限".into(),
                assistant_msg_id: Some("a-1".into()),
                partial_text: "极限描述的是自变量接近时".into(),
            }),
            ..SessionConversationState::default()
        };
        let json = serde_json::to_string(&state).unwrap();
        let decoded: SessionConversationState = serde_json::from_str(&json).unwrap();
        let pending = decoded.pending_retry.expect("marker survives reload");
        assert_eq!(pending.prompt, "请解释极限");
        assert_eq!(pending.partial_text, "极限描述的是自变量接近时");
        assert!(json.contains("pendingRetry"));
    }
}
