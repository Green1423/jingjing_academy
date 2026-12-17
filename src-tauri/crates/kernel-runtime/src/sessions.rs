use crate::AcademyRuntime;
use chrono::Utc;
use kernel_llm::types::{ContentBlock, Message, MessageRole};
use kernel_prompt::CommittedSectionsState;
use kernel_vault::{
    CanvasCard, CanvasDocument, ConciergeSession, SessionMessage, SessionStageData, StageKind,
    TeachingMode,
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
        }
    }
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
            for card in live_cards {
                if !stage_with_live_cards.cards.iter().any(|c| c.id == card.id) {
                    stage_with_live_cards.cards.push(card);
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
        CanvasCard, CardKind, DigestionState, ExamPaper, ExamQuestion, StudySession, VaultStore,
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
}
