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

/// Three-way merge for id-bearing notebook overview lists.
/// - Live additions and live edits always survive.
/// - An unchanged live item accepts the model's edit or deletion.
/// - An item the model did not touch keeps the live value (including a live deletion).
/// - New model items are appended when the live side did not add the same id.
fn merge_by_id<T: Clone + PartialEq>(
    base: &[T],
    live: &[T],
    incoming: &[T],
    key: impl Fn(&T) -> String,
) -> Vec<T> {
    let mut merged = Vec::with_capacity(live.len() + incoming.len());
    for live_item in live {
        let id = key(live_item);
        if let Some(base_item) = base.iter().find(|item| key(item) == id) {
            if live_item == base_item {
                if let Some(incoming_item) = incoming.iter().find(|item| key(item) == id) {
                    merged.push(incoming_item.clone());
                }
            } else {
                merged.push(live_item.clone());
            }
        } else {
            merged.push(live_item.clone());
        }
    }
    for incoming_item in incoming {
        let id = key(incoming_item);
        if !base.iter().any(|item| key(item) == id) && !live.iter().any(|item| key(item) == id) {
            merged.push(incoming_item.clone());
        }
    }
    merged
}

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
    pub attempt_id: Option<String>,
}

impl TurnRetryRequest {
    pub(crate) fn recovery_row<'rows>(
        &self, rows: &'rows [SessionMessage], assistant_id: &str, prompt: &str,
    ) -> Option<&'rows SessionMessage> {
        let mut end = rows.len();
        while end > 0 {
            let last = &rows[end - 1];
            if last.role == "tool" {
                end -= 1;
            } else if end >= 2 && last.id.starts_with("sys-a-") && last.turn_recovery.is_none()
                && rows[end - 2].id.starts_with("sys-u-") && rows[end - 2].text.starts_with("【系统事件】")
            {
                end -= 2;
            } else {
                break;
            }
        }
        let [user, reply] = &rows[prior_turns(&rows[..end]).len()..end] else { return None };
        let marker = reply.turn_recovery.as_ref()?;
        if reply.id != assistant_id
            || self.user_message_id.as_ref().is_some_and(|id| id != &user.id)
            || self.attempt_id.as_deref().is_some_and(|id| marker["attemptId"] != id)
            || marker["preparedPrompt"].as_str().unwrap_or(&user.text) != prompt
        {
            return None;
        }
        Some(reply)
    }
}

pub(crate) const RETRY_PREFIX_KIND: &str = "retry-prefix";

/// Also discard system reminders left in private history by older versions.
pub(crate) fn strip_retry_continuation_reminders(history: &mut Vec<Message>) {
    history.retain(|message| !matches!(message.source_kind.as_deref(),
        Some("retry-continuation" | RETRY_PREFIX_KIND)));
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
            .find(|m| !m.id.starts_with("prefill-") && m.role == "user" && !m.text.trim().is_empty())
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

pub(crate) fn prior_turns(messages: &[SessionMessage]) -> &[SessionMessage] {
    let Some(index) = messages.iter().rposition(|row| row.role != "tool") else {
        return messages;
    };
    let assistant = &messages[index];
    if let Some(marker) = &assistant.turn_recovery {
        if index > 0 && assistant.role == "assistant"
            && marker["assistantId"] == assistant.id
            && messages[index - 1].role == "user"
            && marker["userMessageId"] == messages[index - 1].id
        {
            return &messages[..index - 1];
        }
    }
    messages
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
        // The drawer persists prepared replies before Next commits the graph.
        // Next replaces that pair with normal message IDs. Never hydrate the
        // pending version as an extra completed teaching turn on cold reopen.
        let recent: Vec<_> = prior_turns(&sess.messages).iter().rev()
            .filter(|m| !m.id.starts_with("prefill-")).take(16).collect();
        for m in recent.into_iter().rev() {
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

pub(crate) fn apply_stage_data(doc: &mut CanvasDocument, stage: &SessionStageData) {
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

/// Union `teachingBranchLinks` entries from `source` into `target` (deduping by
/// `sessionId`) without touching any other `view_state` keys. Ensures delegated
/// branch links materialized in Rust survive even when a mainline turn runs in
/// the background or another view is active.
pub(crate) fn merge_teaching_branch_links(target: &mut StudySession, source: &StudySession) {
    let Some(src_links) = source
        .view_state
        .as_ref()
        .and_then(|v| v.get("teachingBranchLinks"))
        .and_then(serde_json::Value::as_object)
    else {
        return;
    };
    if src_links.is_empty() {
        return;
    }
    let mut view = match target.view_state.take() {
        Some(serde_json::Value::Object(map)) => map,
        _ => serde_json::Map::new(),
    };
    let dst_entry = view
        .entry("teachingBranchLinks")
        .or_insert_with(|| serde_json::Value::Object(serde_json::Map::new()));
    if !dst_entry.is_object() {
        *dst_entry = serde_json::Value::Object(serde_json::Map::new());
    }
    if let Some(dst_links) = dst_entry.as_object_mut() {
        for (msg_id, src_arr_val) in src_links {
            let Some(src_arr) = src_arr_val.as_array() else {
                continue;
            };
            let dst_arr_val = dst_links
                .entry(msg_id.clone())
                .or_insert_with(|| serde_json::Value::Array(Vec::new()));
            if !dst_arr_val.is_array() {
                *dst_arr_val = serde_json::Value::Array(Vec::new());
            }
            if let Some(dst_arr) = dst_arr_val.as_array_mut() {
                for item in src_arr {
                    let sid = item.get("sessionId").and_then(serde_json::Value::as_str);
                    if sid.is_some_and(|id| {
                        dst_arr.iter().any(|existing| {
                            existing.get("sessionId").and_then(serde_json::Value::as_str)
                                == Some(id)
                        })
                    }) {
                        continue;
                    }
                    dst_arr.push(item.clone());
                }
            }
        }
    }
    target.view_state = Some(serde_json::Value::Object(view));
}

fn sync_teaching_branch_production(target: &mut StudySession, source: &StudySession) {
    let Some(prod) = source
        .view_state
        .as_ref()
        .and_then(|v| v.get("branchProduction"))
        .and_then(serde_json::Value::as_str)
    else {
        return;
    };
    let is_teaching = target
        .view_state
        .as_ref()
        .and_then(|v| v.get("branchKind"))
        .and_then(serde_json::Value::as_str)
        == Some("teaching-task");
    if !is_teaching {
        return;
    }
    if let Some(serde_json::Value::Object(view)) = target.view_state.as_mut() {
        view.insert(
            "branchProduction".into(),
            serde_json::Value::String(prod.to_string()),
        );
    }
}

/// Upserts messages by `id` (updating existing assistant placeholder or appending new messages)
/// so live UI saves and background Rust saves never duplicate entries.
fn merge_session_messages(target: &mut Vec<SessionMessage>, incoming: &[SessionMessage]) {
    for msg in incoming {
        if let Some(existing) = target.iter_mut().find(|m| m.id == msg.id) {
            let preserved_timeline = (msg.role == "assistant"
                && msg.timeline.is_empty()
                && !existing.timeline.is_empty())
            .then(|| std::mem::take(&mut existing.timeline));
            *existing = msg.clone();
            if let Some(mut timeline) = preserved_timeline {
                use kernel_vault::MessageTimelineEntry;
                for entry in &mut timeline {
                    if let MessageTimelineEntry::Tool { tool_call_id, text, is_error, pending, .. } = entry {
                        if *pending != Some(true) { continue; }
                        let result = incoming.iter().find(|item| item.role == "tool"
                            && item.id.split_once("t-").is_some_and(|(_, id)| id == tool_call_id));
                        *pending = Some(false);
                        *is_error = result.map_or(Some(true), |item| item.is_error);
                        *text = result.map_or_else(|| "工具未返回结果".into(), |item| item.text.clone());
                    }
                }
                let prefix: String = timeline.iter().filter_map(|entry| match entry {
                    MessageTimelineEntry::Text { text } => Some(text.as_str()),
                    _ => None,
                }).collect();
                if let Some(tail) = msg.text.strip_prefix(&prefix) {
                    if let Some(boundary) = timeline.iter().rposition(|entry|
                        matches!(entry, MessageTimelineEntry::System { .. }))
                    {
                        let streamed: String = timeline[boundary + 1..].iter().filter_map(|entry| match entry {
                            MessageTimelineEntry::Reasoning { text } => Some(text.as_str()),
                            _ => None,
                        }).collect();
                        if let Some(rest) = msg.reasoning.as_deref()
                            .and_then(|value| value.strip_prefix(&streamed)).filter(|value| !value.is_empty())
                        {
                            if let Some(MessageTimelineEntry::Reasoning { text }) = timeline.last_mut() {
                                text.push_str(rest);
                            } else {
                                timeline.push(MessageTimelineEntry::Reasoning { text: rest.into() });
                            }
                        }
                        let parts: Vec<_> = timeline.iter().filter_map(|entry| match entry {
                            MessageTimelineEntry::Reasoning { text } => Some(text.as_str()),
                            _ => None,
                        }).collect();
                        existing.reasoning = (!parts.is_empty()).then(|| parts.join("\n\n"));
                    }
                    if !tail.is_empty() {
                        timeline.push(MessageTimelineEntry::Text { text: tail.into() });
                    }
                    existing.timeline = timeline;
                }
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
        let _serial = self.save_gate.lock().await;
        self.cancel_turn(Some(&key)).await;
        self.retire_session_prefetch(&key, "session-cleared").await;
        self.remove_stored_session_state(key).await;
    }

    /// Caller holds save_gate. Never cancel another classroom's shadow job.
    pub(crate) async fn retire_session_prefetch(&self, key: &str, reason: &str) {
        let mut owner = self.prefetch_cancel.write().await;
        let matches = self.prefetch_slot.read().await.as_ref().is_some_and(|buf| buf.turn_key == key)
            || self.prefetch_inflight.read().await.as_ref().is_some_and(|job| job.turn_key == key);
        if matches {
            self.retire_prefetch_locked(&mut owner, reason).await;
        }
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
        let parent_state = match self.load_cached_or_stored_session_state(&parent_key).await {
            Some(state) => state,
            None => {
                let doc = self.snapshot_turn_doc(notebook_id, None).await?;
                let mode = doc.sessions.iter().find(|s| s.id == parent_session_id)
                    .map(|s| s.teaching_mode).unwrap_or_default();
                hydrated_conversation_state(&doc, Some(parent_session_id), mode)
            }
        };
        self.session_states
            .write()
            .await
            .insert(child_key.clone(), parent_state);
        self.store_session_state(&child_key).await;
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
        self.load_cached_or_stored_session_state(turn_key).await.unwrap_or_else(|| {
            hydrated_conversation_state(doc_snapshot, origin_session_id, fallback_teaching_mode)
        })
    }

    /// Snapshots an isolated working `CanvasDocument` for `(origin_notebook_id, origin_session_id)`
    /// so concurrent sessions and notebook switches never corrupt each other's tool mutations.
    pub(crate) async fn snapshot_turn_doc(
        &self,
        origin_notebook_id: &str,
        origin_session_id: Option<&str>,
    ) -> Result<CanvasDocument, String> {
        let live = self.document.read().await;
        let mut doc = if live.id == origin_notebook_id {
            let doc = live.clone();
            drop(live);
            doc
        } else {
            drop(live);
            self.load_origin_snapshot(origin_notebook_id).await?
        };
        if let Some(sid) = origin_session_id {
            let session = doc.sessions.iter().find(|s| s.id == sid)
                .ok_or_else(|| "原会话不存在，已停止本次回合".to_string())?;
            if doc.active_session_id.as_deref() != Some(sid) {
                let stage = session.stage_data.clone()
                    .ok_or_else(|| "原会话缺少舞台快照，已停止本次回合".to_string())?;
                apply_stage_data(&mut doc, &stage);
                doc.active_session_id = Some(sid.to_owned());
            }
        }
        Ok(doc)
    }

    // Serialize read/merge/save, including updates for a notebook no longer open.
    async fn persist_origin_update(
        &self,
        id: &str,
        apply: impl FnOnce(&mut CanvasDocument),
    ) -> Result<(), String> {
        self.persist_origin_update_if_changed(id, |doc| {
            apply(doc);
            true
        }).await
    }

    pub(crate) async fn persist_origin_update_if_changed(
        &self,
        id: &str,
        apply: impl FnOnce(&mut CanvasDocument) -> bool,
    ) -> Result<(), String> {
        let _serial = self.save_gate.lock().await;
        let current = {
            let live = self.document.read().await;
            (live.id == id).then(|| live.clone())
        };
        let publish = current.is_some();
        let mut next = match current {
            Some(doc) => doc,
            None => self.load_origin_snapshot(id).await?,
        };
        if !apply(&mut next) {
            return Ok(());
        }
        let saved = self.persist_vault_snapshot(next).await?;
        if publish {
            let mut doc = self.document.write().await;
            if doc.revision != saved.revision {
                self.invalidate_prefetch_with_reason("revision-changed").await;
            }
            *doc = saved;
        }
        Ok(())
    }

    pub async fn save_turn_progress(
        &self,
        notebook_id: &str,
        session_id: &str,
        concierge: bool,
        attempt_id: &str,
        mut assistant: SessionMessage,
        stopped: bool,
    ) -> Result<(), String> {
        if assistant.role != "assistant" || attempt_id.is_empty() {
            return Err("无效的回复进度".into());
        }
        self.persist_origin_update_if_changed(notebook_id, |doc| {
            let messages = if concierge {
                doc.concierge_sessions.iter_mut().find(|thread| thread.id == session_id)
                    .map(|thread| &mut thread.messages)
            } else {
                doc.sessions.iter_mut().find(|session| session.id == session_id)
                    .map(|session| &mut session.messages)
            };
            let Some(row) = messages.and_then(|rows| rows.iter_mut().rev().find(|item| item.id == assistant.id))
                else { return false };
            if row.role != "assistant" || row.is_error == Some(true)
                || (!stopped && assistant.is_error != Some(true)
                    && (!assistant.text.starts_with(&row.text)
                        || !assistant.reasoning.as_deref().unwrap_or_default()
                            .starts_with(row.reasoning.as_deref().unwrap_or_default())))
                || !row.turn_recovery.as_ref().is_some_and(|turn| turn["attemptId"] == attempt_id)
            {
                return false;
            }
            assistant.turn_recovery = if stopped { None } else { row.turn_recovery.take() };
            *row = assistant;
            true
        }).await
    }

    pub(crate) async fn finish_unsaved_turn(
        &self,
        key: &str,
        run_id: u64,
        cancel: &CancellationToken,
        tx: &tokio::sync::mpsc::Sender<crate::RuntimeEvent>,
        message: String,
    ) {
        use crate::RuntimeEvent;
        self.clear_turn_cancel(key, run_id).await;
        if cancel.is_cancelled() {
            return;
        }
        let _ = tx.send(RuntimeEvent::Error { message }).await;
        let _ = tx.send(RuntimeEvent::TurnFinished {
            step_committed: false, handover: false, lesson_completed: false,
        }).await;
    }

    /// Persists chat/tool records only, without applying any staged document edits.
    /// Used when a commit-required advancement turn ends without commit_step.
    pub(crate) async fn persist_turn_messages_only(
        &self,
        origin_notebook_id: &str,
        origin_session_id: Option<&str>,
        persisted_msgs: &[SessionMessage],
    ) -> Result<(), String> {
        let Some(session_id) = origin_session_id else { return Ok(()) };
        if persisted_msgs.is_empty() {
            return Ok(());
        }
        let apply_to = |doc: &mut CanvasDocument| {
            if let Some(sess) = doc.sessions.iter_mut().find(|s| s.id == session_id) {
                merge_session_messages(&mut sess.messages, persisted_msgs);
                sess.updated_at = Utc::now();
            }
        };
        self.persist_origin_update(origin_notebook_id, apply_to).await
    }

    /// Legacy callers without a baseline retain last-writer-wins behavior for notebook overview lists.
    #[cfg(test)]
    pub(crate) async fn persist_turn_doc_update(
        &self,
        turn_doc: &CanvasDocument,
        origin_notebook_id: &str,
        origin_session_id: Option<&str>,
        launched_stage: Option<StageKind>,
        updated_mode: Option<TeachingMode>,
        persisted_msgs: &[SessionMessage],
    ) {
        self.persist_turn_doc_update_from_base(
            turn_doc,
            None,
            origin_notebook_id,
            origin_session_id,
            launched_stage,
            updated_mode,
            persisted_msgs,
        )
        .await.unwrap();
    }

    /// Persist an isolated turn using the snapshot it started from as a three-way
    /// merge base for topics, focus lessons, schedules, and title.
    #[allow(clippy::too_many_arguments)]
    pub(crate) async fn persist_turn_doc_update_from_base(
        &self,
        turn_doc: &CanvasDocument,
        base_doc: Option<&CanvasDocument>,
        origin_notebook_id: &str,
        origin_session_id: Option<&str>,
        launched_stage: Option<StageKind>,
        updated_mode: Option<TeachingMode>,
        persisted_msgs: &[SessionMessage],
    ) -> Result<(), String> {
        let apply_to = Self::turn_doc_update(
            turn_doc, base_doc, origin_session_id, launched_stage, updated_mode, persisted_msgs,
        );

        self.persist_origin_update(origin_notebook_id, apply_to).await
    }

    pub(crate) fn turn_doc_update<'a>(
        turn_doc: &'a CanvasDocument,
        base_doc: Option<&'a CanvasDocument>,
        origin_session_id: Option<&'a str>,
        launched_stage: Option<StageKind>,
        updated_mode: Option<TeachingMode>,
        persisted_msgs: &'a [SessionMessage],
    ) -> impl Fn(&mut CanvasDocument) + 'a {
        let stage_snap = extract_stage_data(turn_doc);
        let launched_exam = launched_stage == Some(StageKind::Exam);
        move |doc: &mut CanvasDocument| {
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
            // Empty is meaningful. With a base snapshot, apply only the model's
            // delta and preserve concurrent user additions/edits/deletions.
            doc.topics = match base_doc {
                Some(base) => merge_by_id(&base.topics, &doc.topics, &turn_doc.topics, |x| x.id.clone()),
                None => turn_doc.topics.clone(),
            };
            doc.focus_lessons = match base_doc {
                Some(base) => merge_by_id(&base.focus_lessons, &doc.focus_lessons, &turn_doc.focus_lessons, |x| x.id.clone()),
                None => turn_doc.focus_lessons.clone(),
            };
            doc.schedules = match base_doc {
                Some(base) => merge_by_id(&base.schedules, &doc.schedules, &turn_doc.schedules, |x| x.id.clone()),
                None => turn_doc.schedules.clone(),
            };
            if let Some(base) = base_doc {
                if turn_doc.title != base.title && !turn_doc.title.trim().is_empty() && doc.title == base.title {
                    doc.title = turn_doc.title.clone();
                }
                if turn_doc.teaching_requirements != base.teaching_requirements
                    && doc.teaching_requirements == base.teaching_requirements
                {
                    doc.teaching_requirements = turn_doc.teaching_requirements.clone();
                }
            }
            // Concierge tools may append sessions that did not exist in the live
            // notebook yet (notebook_create_session autoOpen:false). Merge by id
            // instead of dropping them; never remove concurrent live additions.
            for added in &turn_doc.sessions {
                // An old snapshot must not recreate a session deleted during this turn.
                if base_doc.is_some_and(|base| base.sessions.iter().any(|s| s.id == added.id)) {
                    continue;
                }
                if !doc.sessions.iter().any(|existing| existing.id == added.id) {
                    doc.sessions.push(added.clone());
                }
            }
            if let Some(sid) = origin_session_id {
                if let Some(turn_sess) = turn_doc.sessions.iter().find(|s| s.id == sid) {
                    if let Some(live_sess) = doc.sessions.iter_mut().find(|s| s.id == sid) {
                        merge_teaching_branch_links(live_sess, turn_sess);
                    }
                }
                // A child may have appeared since the request was built. Keep
                // live files and mode intact, even for an inactive notebook.
                if kernel_tools::mainline_has_branches(doc, Some(sid))
                    || base_doc.is_some_and(|base| kernel_tools::mainline_has_branches(base, Some(sid)))
                {
                    if !persisted_msgs.is_empty() {
                        if let Some(sess) = doc.sessions.iter_mut().find(|s| s.id == sid) {
                            if persisted_msgs.iter().any(|msg| msg.launched_stage.is_some()) {
                                let mut messages = persisted_msgs.to_vec();
                                for message in &mut messages {
                                    message.launched_stage = None;
                                }
                                merge_session_messages(&mut sess.messages, &messages);
                            } else {
                                merge_session_messages(&mut sess.messages, persisted_msgs);
                            }
                            sess.updated_at = Utc::now();
                        }
                    }
                    return;
                }
                if let Some(sess) = doc.sessions.iter_mut().find(|s| s.id == sid) {
                    sess.stage_data = Some(stage_with_live_cards.clone());
                    if let Some(turn_sess) = turn_doc.sessions.iter().find(|s| s.id == sid) {
                        sync_teaching_branch_production(sess, turn_sess);
                    }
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
        }
    }

    /// Persist an isolated Study Concierge (or System Concierge) turn's overview
    /// and chat updates with an optional turn-start snapshot as merge base.
    #[allow(clippy::too_many_arguments)]
    pub(crate) async fn persist_concierge_doc_update_from_base(
        &self,
        turn_doc: &CanvasDocument,
        base_doc: Option<&CanvasDocument>,
        origin_notebook_id: &str,
        concierge_session_id: Option<&str>,
        is_system: bool,
        persisted_msgs: &[SessionMessage],
    ) -> Result<(), String> {
        let apply_to = |doc: &mut CanvasDocument| {
            doc.revision = doc.revision.max(turn_doc.revision);
            doc.merge_exam_papers(&turn_doc.exam_papers);
            for added in &turn_doc.sessions {
                // An old snapshot must not recreate a session deleted during this turn.
                if base_doc.is_some_and(|base| base.sessions.iter().any(|s| s.id == added.id)) {
                    continue;
                }
                if !doc.sessions.iter().any(|existing| existing.id == added.id) {
                    doc.sessions.push(added.clone());
                }
            }
            if let Some(base) = base_doc {
                if turn_doc.title != base.title && !turn_doc.title.trim().is_empty() && doc.title == base.title {
                    doc.title = turn_doc.title.clone();
                }
                if turn_doc.teaching_requirements != base.teaching_requirements
                    && doc.teaching_requirements == base.teaching_requirements
                {
                    doc.teaching_requirements = turn_doc.teaching_requirements.clone();
                }
            } else {
                if !turn_doc.title.trim().is_empty() {
                    doc.title = turn_doc.title.clone();
                }
                doc.teaching_requirements = turn_doc.teaching_requirements.clone();
            }
            doc.topics = match base_doc {
                Some(base) => merge_by_id(&base.topics, &doc.topics, &turn_doc.topics, |x| x.id.clone()),
                None => turn_doc.topics.clone(),
            };
            doc.focus_lessons = match base_doc {
                Some(base) => merge_by_id(&base.focus_lessons, &doc.focus_lessons, &turn_doc.focus_lessons, |x| x.id.clone()),
                None => turn_doc.focus_lessons.clone(),
            };
            doc.schedules = match base_doc {
                Some(base) => merge_by_id(&base.schedules, &doc.schedules, &turn_doc.schedules, |x| x.id.clone()),
                None => turn_doc.schedules.clone(),
            };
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

        self.persist_origin_update(origin_notebook_id, apply_to).await
    }
}

#[cfg(test)]
#[path = "sessions_tests.rs"]
mod tests;
