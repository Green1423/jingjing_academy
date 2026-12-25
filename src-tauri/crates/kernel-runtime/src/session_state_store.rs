//! Durable per-session conversation state.
//!
//! `AcademyRuntime.session_states` is the hot cache; this module keeps one JSON
//! file per `turn_key` under `<app_data>/session_states/` so a cold start can
//! restore the full model-facing history (tool calls/results included) instead
//! of hydrating a few plain-text messages from `canvas.json`.
//!
//! File names are derived from the turn key with a path-safe encoding: `:` and
//! path separators can never reach the filesystem. Writes go through a unique
//! temporary file followed by a rename, so a crash never leaves torn JSON.

use crate::sessions::SessionConversationState;
use crate::AcademyRuntime;
use serde::{Deserialize, Serialize};
use std::io::Write as _;
use std::path::{Path, PathBuf};

pub(crate) const STATE_DIR_NAME: &str = "session_states";

const STATE_FILE_PREFIX: &str = "state-";
const STATE_FILE_SUFFIX: &str = ".json";
const STATE_FILE_VERSION: u32 = 1;
/// Keys whose lowercase-hex encoding exceeds this are shortened with a 128-bit
/// fingerprint so filenames stay comfortably below Windows' path limits.
const MAX_FULL_HEX_CHARS: usize = 96;
const FULL_HEX_PREFIX_CHARS: usize = 48;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PersistedSessionState<T = SessionConversationState> {
    version: u32,
    turn_key: String,
    state: T,
}

fn hex_encode(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for &b in bytes {
        out.push(HEX[(b >> 4) as usize] as char);
        out.push(HEX[(b & 0x0f) as usize] as char);
    }
    out
}

fn hex_decode(text: &str) -> Option<Vec<u8>> {
    if text.len() % 2 != 0 {
        return None;
    }
    let mut out = Vec::with_capacity(text.len() / 2);
    for pair in text.as_bytes().chunks_exact(2) {
        let hi = (pair[0] as char).to_digit(16)?;
        let lo = (pair[1] as char).to_digit(16)?;
        out.push(((hi << 4) | lo) as u8);
    }
    Some(out)
}

fn fnv1a64(bytes: &[u8], offset_basis: u64) -> u64 {
    let mut hash = offset_basis;
    for &b in bytes {
        hash ^= b as u64;
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    hash
}

/// Maps an arbitrary turn key to a filesystem-safe, case-insensitive-safe stem.
/// Short keys use full hex (injective, no `:`, separators or `..`); long keys
/// keep a hex prefix plus two independent 64-bit fingerprints of the full key.
pub(crate) fn state_file_stem(turn_key: &str) -> String {
    let hex = hex_encode(turn_key.as_bytes());
    if hex.len() <= MAX_FULL_HEX_CHARS {
        format!("{STATE_FILE_PREFIX}{hex}")
    } else {
        let a = fnv1a64(turn_key.as_bytes(), 0xcbf2_9ce4_8422_2325);
        let b = fnv1a64(turn_key.as_bytes(), 0x9e37_79b9_7f4a_7c15);
        format!(
            "{STATE_FILE_PREFIX}{}-{a:016x}{b:016x}",
            &hex[..FULL_HEX_PREFIX_CHARS]
        )
    }
}

pub(crate) fn state_file_path(dir: &Path, turn_key: &str) -> PathBuf {
    dir.join(format!("{}{STATE_FILE_SUFFIX}", state_file_stem(turn_key)))
}

/// Atomically writes the state for `turn_key`: unique temp file, fsync, rename.
pub(crate) fn write_session_state(
    dir: &Path,
    turn_key: &str,
    state: &SessionConversationState,
) -> std::io::Result<PathBuf> {
    std::fs::create_dir_all(dir)?;
    let path = state_file_path(dir, turn_key);
    let envelope = PersistedSessionState {
        version: STATE_FILE_VERSION,
        turn_key: turn_key.to_string(),
        state,
    };
    let payload = serde_json::to_vec(&envelope)
        .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))?;
    let tmp_path = dir.join(format!(
        "{}.{}.tmp",
        state_file_stem(turn_key),
        uuid::Uuid::new_v4()
    ));
    let write_result = (|| -> std::io::Result<()> {
        let mut file = std::fs::File::create(&tmp_path)?;
        file.write_all(&payload)?;
        file.sync_all()?;
        drop(file);
        std::fs::rename(&tmp_path, &path)
    })();
    if let Err(err) = write_result {
        let _ = std::fs::remove_file(&tmp_path);
        return Err(err);
    }
    Ok(path)
}

/// Reads and validates a persisted state. Missing, corrupt, version-mismatched
/// or key-mismatched files all return `None` so callers can use the legacy
/// hydration fallback without crashing.
pub(crate) fn read_session_state(dir: &Path, turn_key: &str) -> Option<SessionConversationState> {
    let raw = std::fs::read(state_file_path(dir, turn_key)).ok()?;
    let envelope: PersistedSessionState = serde_json::from_slice(&raw).ok()?;
    if envelope.version != STATE_FILE_VERSION || envelope.turn_key != turn_key {
        return None;
    }
    Some(envelope.state)
}

pub(crate) fn delete_session_state(dir: &Path, turn_key: &str) {
    remove_state_file(&state_file_path(dir, turn_key));
}

fn remove_state_file(path: &Path) {
    if let Err(error) = std::fs::remove_file(path) {
        if error.kind() != std::io::ErrorKind::NotFound {
            eprintln!("[session-state] 删除会话状态失败：{error}");
        }
    }
}

fn turn_key_from_stem(stem: &str) -> Option<String> {
    let hex = stem.strip_prefix(STATE_FILE_PREFIX)?;
    if hex.len() > MAX_FULL_HEX_CHARS {
        return None;
    }
    String::from_utf8(hex_decode(hex)?).ok()
}

fn envelope_turn_key(path: &Path) -> Option<String> {
    let raw = std::fs::read(path).ok()?;
    // A notebook cleanup only needs ownership, not each cold session's history.
    let envelope: PersistedSessionState<serde::de::IgnoredAny> = serde_json::from_slice(&raw).ok()?;
    if envelope.version != STATE_FILE_VERSION {
        return None;
    }
    Some(envelope.turn_key)
}

/// Deletes every persisted state whose turn key matches `belongs`, including
/// cold files that were never loaded into memory. Hashed (long-key) filenames
/// cannot be decoded, so their envelope's `turn_key` is consulted instead.
pub(crate) fn delete_session_states_where(dir: &Path, belongs: impl Fn(&str) -> bool) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        let Some(stem) = name.strip_suffix(STATE_FILE_SUFFIX) else {
            continue;
        };
        if !stem.starts_with(STATE_FILE_PREFIX) {
            continue;
        }
        let matches = match turn_key_from_stem(stem) {
            Some(key) => belongs(&key),
            None => envelope_turn_key(&path).is_some_and(|key| belongs(&key)),
        };
        if matches {
            remove_state_file(&path);
        }
    }
}

/// Removes every state file (and leftover temp file) written by this module.
pub(crate) fn clear_session_state_files(dir: &Path) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        if name
            .to_str()
            .is_some_and(|n| n.starts_with(STATE_FILE_PREFIX))
        {
            remove_state_file(&entry.path());
        }
    }
}

impl AcademyRuntime {
    /// Session deletion cancels the owner before evicting its cache entry.
    /// Recheck under the same cache lock after every potentially slow turn save.
    pub(crate) async fn publish_turn_state(
        &self,
        key: &str,
        state: SessionConversationState,
        cancel: &tokio_util::sync::CancellationToken,
    ) -> bool {
        {
            let mut states = self.session_states.write().await;
            if cancel.is_cancelled() {
                return false;
            }
            states.insert(key.to_owned(), state);
        }
        self.store_session_state(key).await;
        !cancel.is_cancelled()
    }

    /// Snapshot the latest cached state *after* entering the queue. A queued
    /// write cannot resurrect a cleared key or overwrite a more recent change.
    pub(crate) async fn store_session_state(&self, turn_key: &str) {
        let guard = self.session_io.clone().lock_owned().await;
        let Some(state) = self.session_states.read().await.get(turn_key).cloned() else {
            return;
        };
        let dir = self.session_state_dir.clone();
        let key = turn_key.to_owned();
        match tokio::task::spawn_blocking(move || {
            // Even if the waiting future is dropped, fsync/rename must finish
            // before a subsequent clear can proceed.
            let _guard = guard;
            write_session_state(&dir, &key, &state)
        }).await {
            Ok(Ok(_)) => {}
            Ok(Err(error)) => eprintln!("[session-state] 保存会话状态失败：{error}"),
            Err(error) => eprintln!("[session-state] 保存会话状态任务异常：{error}"),
        }
    }

    pub(crate) async fn load_cached_or_stored_session_state(
        &self,
        turn_key: &str,
    ) -> Option<SessionConversationState> {
        if let Some(state) = self.session_states.read().await.get(turn_key).cloned() {
            return Some(state);
        }
        let _guard = self.session_io.lock().await;
        if let Some(state) = self.session_states.read().await.get(turn_key).cloned() {
            return Some(state);
        }
        let dir = self.session_state_dir.clone();
        let key = turn_key.to_owned();
        let restored = tokio::task::spawn_blocking(move || read_session_state(&dir, &key))
            .await
            .unwrap_or_else(|error| {
                eprintln!("[session-state] 加载会话状态任务异常：{error}");
                None
            })?;
        Some(self.session_states.write().await.entry(turn_key.to_owned())
            .or_insert(restored).clone())
    }

    async fn remove_session_files(
        &self,
        guard: tokio::sync::OwnedMutexGuard<()>,
        remove: impl FnOnce(&Path) + Send + 'static,
    ) {
        let dir = self.session_state_dir.clone();
        if let Err(error) = tokio::task::spawn_blocking(move || {
            let _guard = guard;
            remove(&dir);
        }).await {
            eprintln!("[session-state] 清理会话状态任务异常：{error}");
        }
    }

    pub(crate) async fn remove_stored_session_state(&self, key: String) {
        let guard = self.session_io.clone().lock_owned().await;
        self.session_states.write().await.remove(&key);
        self.remove_session_files(guard, move |dir| delete_session_state(dir, &key)).await;
    }

    pub(crate) async fn remove_stored_session_states_where(
        &self, belongs: impl Fn(&str) -> bool + Send + 'static,
    ) {
        let guard = self.session_io.clone().lock_owned().await;
        self.session_states.write().await.retain(|key, _| !belongs(key));
        self.remove_session_files(guard, move |dir| delete_session_states_where(dir, belongs)).await;
    }

    pub(crate) async fn remove_all_stored_session_states(&self) {
        let guard = self.session_io.clone().lock_owned().await;
        self.session_states.write().await.clear();
        self.remove_session_files(guard, clear_session_state_files).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sessions::{concierge_turn_key, session_turn_key};
    use chrono::Utc;
    use kernel_auth::CredentialManager;
    use kernel_llm::types::{ContentBlock, Message, MessageRole};
    use kernel_llm::LlmRegistry;
    use kernel_skills::SkillRegistry;
    use kernel_vault::{
        SessionMessage, StageKind, StudySession, TeachingMode, VaultStore,
    };
    use std::sync::Arc;
    use tokio::sync::RwLock;
    use uuid::Uuid;

    fn test_dir() -> PathBuf {
        std::env::temp_dir().join(format!("jj_rt_state_{}", Uuid::new_v4()))
    }

    fn rich_state(mode: TeachingMode) -> SessionConversationState {
        let mut st = SessionConversationState::default();
        st.history = vec![
            Message::system("系统头……"),
            Message::user("请推导极限"),
            Message {
                role: MessageRole::Assistant,
                content: vec![
                    ContentBlock::Text {
                        text: "先写一步".into(),
                    },
                    ContentBlock::ToolCall {
                        id: "tc-1".into(),
                        name: "canvas_upsert_card".into(),
                        arguments: "{\"title\":\"极限\"}".into(),
                    },
                ],
                tool_call_id: None,
                is_error: None,
                source_kind: Some("model".into()),
            },
            Message::tool_result("tc-1", "卡片已创建", false),
            Message::user_reminder("teaching-mode-skill", "<skill_content>…</skill_content>"),
        ];
        st.committed_prompt
            .sections
            .insert("academy:identity".into(), (-1000, "身份 section".into()));
        st.committed_prompt.needs_rebuild = true;
        st.last_runtime_ctx = Some("runtime ctx".into());
        st.last_skill_hash = Some("skill-hash".into());
        st.last_injected_mode_skill = Some("teach-canvas-step".into());
        st.teaching_mode = mode;
        st
    }

    fn session_message(id: &str, role: &str, text: &str) -> SessionMessage {
        SessionMessage {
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
            turn_recovery: None,
            attachments: Vec::new(),
            created_at: Utc::now(),
        }
    }

    fn make_runtime(tmp: &Path) -> (Arc<AcademyRuntime>, kernel_vault::CanvasDocument) {
        let vault = Arc::new(VaultStore::new(tmp.join("vault")).unwrap());
        let mut doc = vault.create_notebook("状态测试").unwrap();
        doc.sessions.push(StudySession {
            id: "sess-1".into(),
            title: "会话一".into(),
            teaching_mode: TeachingMode::CanvasStep,
            active_stage: StageKind::Canvas,
            messages: vec![
                session_message("m1", "user", "旧文本问题"),
                session_message("m2", "assistant", "旧文本回答"),
            ],
            stage_data: None,
            view_state: None,
            updated_at: Utc::now(),
        });
        doc.active_session_id = Some("sess-1".into());
        let auth = Arc::new(CredentialManager::new(tmp.to_path_buf()));
        let llm = Arc::new(LlmRegistry::new(Arc::clone(&auth)));
        let skills = Arc::new(RwLock::new(SkillRegistry::new(None, vec![], None)));
        let rt = Arc::new(AcademyRuntime::new(
            tmp.to_path_buf(),
            auth,
            llm,
            vault,
            skills,
            doc.clone(),
        ));
        (rt, doc)
    }

    #[test]
    fn state_file_roundtrip_preserves_tools_sections_and_hashes() {
        let dir = test_dir();
        let key = "session:nb-1:sess-1";
        let state = rich_state(TeachingMode::CanvasStep);
        let path = write_session_state(&dir, key, &state).unwrap();
        assert!(path.is_file());
        let loaded = read_session_state(&dir, key).expect("state must reload");
        assert_eq!(
            serde_json::to_value(&loaded).unwrap(),
            serde_json::to_value(&state).unwrap()
        );
        // Facts the legacy 16-message text hydration used to lose.
        assert!(loaded
            .history
            .iter()
            .any(|m| m.content.iter().any(|b| matches!(b, ContentBlock::ToolCall { .. }))));
        assert!(loaded.history.iter().any(|m| m.role == MessageRole::Tool));
        assert_eq!(
            loaded
                .committed_prompt
                .sections
                .get("academy:identity")
                .unwrap()
                .1,
            "身份 section"
        );
        assert_eq!(loaded.last_skill_hash.as_deref(), Some("skill-hash"));
        assert_eq!(loaded.last_runtime_ctx.as_deref(), Some("runtime ctx"));
        assert_eq!(
            loaded.last_injected_mode_skill.as_deref(),
            Some("teach-canvas-step")
        );
        assert_eq!(loaded.teaching_mode, TeachingMode::CanvasStep);
        delete_session_state(&dir, key);
        assert!(read_session_state(&dir, key).is_none());
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn state_file_stem_is_path_safe_and_distinct_per_turn_key() {
        let keys = [
            "session:nb-1:sess-1",
            "session:nb-1:sess-2",
            "session:nb-2:sess-1",
            "session:nb-1:sess-1:extra",
            "concierge:nb-1:sess-1",
            "session:../..:..\\escape",
            "session:nb-1:sess/../../etc/passwd",
        ];
        let mut stems = std::collections::HashSet::new();
        for key in keys {
            let stem = state_file_stem(key);
            assert!(stem.starts_with(STATE_FILE_PREFIX));
            assert!(
                stem.chars()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-'),
                "unsafe stem: {stem}"
            );
            assert!(!stem.contains(".."));
            assert!(stems.insert(stem), "collision for {key}");
        }
        let dir = test_dir();
        for key in keys {
            assert_eq!(state_file_path(&dir, key).parent(), Some(dir.as_path()));
        }
        // Long keys (allowed IDs are up to 128 bytes each) use the fingerprint branch.
        let long_a = format!("session:nb-1:{}", "a".repeat(120));
        let long_b = format!("session:nb-1:{}", "a".repeat(119) + "b");
        let long_c = format!("session:nb-2:{}", "a".repeat(120));
        assert_ne!(state_file_stem(&long_a), state_file_stem(&long_b));
        assert_ne!(state_file_stem(&long_a), state_file_stem(&long_c));
        assert!(state_file_stem(&long_a).len() < 160);
    }

    #[test]
    fn missing_corrupt_or_mismatched_state_file_returns_none() {
        let dir = test_dir();
        let key = "session:nb-1:sess-1";
        assert!(read_session_state(&dir, key).is_none());
        write_session_state(&dir, key, &rich_state(TeachingMode::CanvasStep)).unwrap();
        std::fs::write(state_file_path(&dir, key), b"{ not json").unwrap();
        assert!(read_session_state(&dir, key).is_none());
        // A valid file for another key copied onto this path must not be accepted.
        let other = "session:nb-1:sess-2";
        write_session_state(&dir, other, &rich_state(TeachingMode::SlideStep)).unwrap();
        std::fs::copy(state_file_path(&dir, other), state_file_path(&dir, key)).unwrap();
        assert!(read_session_state(&dir, key).is_none());
        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test]
    async fn cold_start_restores_persisted_state_instead_of_legacy_text_hydration() {
        let tmp = test_dir();
        let (rt, doc) = make_runtime(&tmp);
        let key = session_turn_key(&doc.id, Some("sess-1"));
        let state = rich_state(TeachingMode::CanvasStep);
        rt.session_states.write().await.insert(key.clone(), state.clone());
        rt.store_session_state(&key).await;
        drop(rt);

        let (reloaded, _) = make_runtime(&tmp);
        assert!(reloaded.session_states.read().await.get(&key).is_none());
        let restored = reloaded
            .load_or_hydrate_session_state(&key, &doc, Some("sess-1"), TeachingMode::GeneralChat)
            .await;
        assert_eq!(
            serde_json::to_value(&restored).unwrap(),
            serde_json::to_value(&state).unwrap()
        );
        assert!(restored.history.iter().any(|m| m.role == MessageRole::Tool));
        assert!(reloaded.session_states.read().await.contains_key(&key));
        drop(reloaded);
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn cold_start_falls_back_to_legacy_hydration_for_missing_or_corrupt_file() {
        let tmp = test_dir();
        let (rt, doc) = make_runtime(&tmp);
        let key = session_turn_key(&doc.id, Some("sess-1"));
        let restored = rt
            .load_or_hydrate_session_state(&key, &doc, Some("sess-1"), TeachingMode::GeneralChat)
            .await;
        assert_eq!(restored.history.len(), 2);
        assert_eq!(restored.history[0].role, MessageRole::User);
        assert_eq!(restored.history[0].plain_text(), "旧文本问题");
        assert_eq!(restored.history[1].plain_text(), "旧文本回答");
        assert_eq!(restored.teaching_mode, TeachingMode::CanvasStep);
        assert!(restored.committed_prompt.sections.is_empty());
        drop(rt);

        std::fs::create_dir_all(tmp.join(STATE_DIR_NAME)).unwrap();
        std::fs::write(state_file_path(&tmp.join(STATE_DIR_NAME), &key), b"garbage").unwrap();
        let (reloaded, _) = make_runtime(&tmp);
        let restored = reloaded
            .load_or_hydrate_session_state(&key, &doc, Some("sess-1"), TeachingMode::GeneralChat)
            .await;
        assert_eq!(restored.history.len(), 2);
        assert_eq!(restored.history[0].plain_text(), "旧文本问题");
        drop(reloaded);
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[test]
    fn stalled_disk_keeps_reads_live_and_writers_ordered() {
        let executor = tokio::runtime::Builder::new_current_thread()
            .enable_all().max_blocking_threads(1).build().unwrap();
        executor.block_on(async {
            let tmp = test_dir();
            let (rt, mut doc) = make_runtime(&tmp);
            let old = doc.clone();
            doc.revision += 1;
            doc.title = "新快照".into();
            let (release, wait) = std::sync::mpsc::channel();
            let (started, ready) = tokio::sync::oneshot::channel();
            let blocker = tokio::task::spawn_blocking(move || {
                started.send(()).unwrap();
                let _ = wait.recv_timeout(std::time::Duration::from_secs(5));
            });
            ready.await.unwrap();
            let writer = rt.set_document(doc.clone());
            tokio::pin!(writer);
            // Poll into the queued blocking save, then inspect the live document.
            tokio::select! {
                biased;
                _ = &mut writer => panic!("blocking pool should still be busy"),
                _ = tokio::task::yield_now() => {}
            }
            assert!(rt.save_gate.try_lock().is_err());
            for _ in 0..100 {
                assert_eq!(rt.document.try_read().unwrap().title, old.title);
            }
            release.send(()).unwrap();
            let (first, late) = tokio::join!(writer, rt.set_document(old));
            first.unwrap();
            late.unwrap();
            blocker.await.unwrap();
            assert_eq!(rt.get_document().await.title, doc.title);
            assert_eq!(rt.vault.load_notebook(&doc.id).unwrap().title, doc.title);
            let index = tmp.join("vault/notebooks.json");
            std::fs::write(index, b"broken").unwrap();
            doc.revision += 1;
            doc.title = "不应发布".into();
            assert!(rt.set_document(doc).await.is_err());
            assert_eq!(rt.get_document().await.title, "新快照");
            std::fs::remove_dir_all(tmp).unwrap();
        });
    }

    #[tokio::test]
    async fn deletion_failure_preserves_hot_and_cold_history_and_turn() {
        let tmp = test_dir();
        let (rt, doc) = make_runtime(&tmp);
        let key = session_turn_key(&doc.id, Some("sess-1"));
        let state = rich_state(TeachingMode::CanvasStep);
        rt.session_states.write().await.insert(key.clone(), state.clone());
        rt.store_session_state(&key).await;
        let token = tokio_util::sync::CancellationToken::new();
        rt.turn_cancels.write().await.insert(key.clone(), (1, token.clone()));
        let index = tmp.join("vault/notebooks.json");
        let original = std::fs::read(&index).unwrap();
        std::fs::write(&index, b"broken index").unwrap();
        assert!(rt.delete_notebook(&doc.id).await.is_err());
        assert!(read_session_state(&rt.session_state_dir, &key).is_some());
        assert!(rt.session_states.read().await.contains_key(&key));
        assert!(!token.is_cancelled());
        assert_eq!(rt.get_document().await.id, doc.id);
        std::fs::write(index, original).unwrap();
        let (remaining, next) = rt.delete_notebook(&doc.id).await.unwrap();
        assert!(remaining.is_empty() && next.is_none());
        assert!(token.is_cancelled());
        assert!(!rt.publish_turn_state(&key, state, &token).await);
        assert!(rt.load_cached_or_stored_session_state(&key).await.is_none());
        assert_eq!(rt.get_document().await.id, VaultStore::empty_placeholder_document().id);
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn deletion_failure_when_successor_is_unreadable_keeps_current_notebook() {
        let tmp = test_dir();
        let (rt, doc) = make_runtime(&tmp);
        let other = rt.vault.create_notebook("下一本").unwrap();
        let path = tmp.join("vault/notebooks").join(&other.id).join("canvas.json");
        std::fs::write(path, b"broken document").unwrap();
        assert!(rt.delete_notebook(&doc.id).await.is_err());
        assert_eq!(rt.get_document().await.id, doc.id);
        assert!(rt.vault.load_notebook(&doc.id).is_ok());
        assert_eq!(rt.vault.list_notebooks().unwrap().len(), 2);
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn queued_write_after_clear_cannot_recreate_cold_history() {
        let tmp = test_dir();
        let (rt, doc) = make_runtime(&tmp);
        let key = session_turn_key(&doc.id, Some("sess-1"));
        rt.session_states.write().await.insert(key.clone(), rich_state(TeachingMode::CanvasStep));
        rt.store_session_state(&key).await;
        assert!(state_file_path(&rt.session_state_dir, &key).exists());
        // Queue both operations before releasing the gate, in FIFO order.
        let gate = rt.session_io.lock().await;
        tokio::join!(
            biased;
            rt.clear_session_state(&doc.id, "sess-1"),
            rt.store_session_state(&key),
            async { drop(gate) },
        );
        assert!(rt.load_cached_or_stored_session_state(&key).await.is_none());
        assert!(!state_file_path(&rt.session_state_dir, &key).exists());
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn clear_reset_and_delete_remove_persisted_state_files() {
        let tmp = test_dir();
        let (rt, doc) = make_runtime(&tmp);
        let key = session_turn_key(&doc.id, Some("sess-1"));
        let other_key = "session:other-notebook:sess-9".to_string();
        let concierge_key = concierge_turn_key(&doc.id, Some("cs-1"));
        // A max-length session id produces the hashed (fingerprint) filename branch.
        let long_key = format!("session:{}:{}", doc.id, "s".repeat(120));
        let state = rich_state(TeachingMode::CanvasStep);
        {
            let mut states = rt.session_states.write().await;
            states.insert(key.clone(), state.clone());
            states.insert(other_key.clone(), state.clone());
        }
        rt.store_session_state(&key).await;
        rt.store_session_state(&other_key).await;
        write_session_state(&rt.session_state_dir, &concierge_key, &state).unwrap();
        write_session_state(&rt.session_state_dir, &long_key, &state).unwrap();

        // set_document view switching must keep the live session-state cache.
        let another = rt.vault.create_notebook("另一个").unwrap();
        rt.set_document(another).await.unwrap();
        assert!(rt.session_states.read().await.contains_key(&key));

        // clear_session_state removes both cache and file for that one session.
        rt.clear_session_state(&doc.id, "sess-1").await;
        assert!(!rt.session_states.read().await.contains_key(&key));
        assert!(read_session_state(&rt.session_state_dir, &key).is_none());
        assert!(read_session_state(&rt.session_state_dir, &other_key).is_some());

        // delete_notebook removes session + concierge files of that notebook (cold ones too).
        rt.delete_notebook(&doc.id).await.unwrap();
        assert!(read_session_state(&rt.session_state_dir, &concierge_key).is_none());
        assert!(read_session_state(&rt.session_state_dir, &long_key).is_none());
        assert!(read_session_state(&rt.session_state_dir, &other_key).is_some());

        // reset_conversation clears the remaining live states and their files.
        rt.reset_conversation().await;
        assert!(rt.session_states.read().await.is_empty());
        assert!(read_session_state(&rt.session_state_dir, &other_key).is_none());
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn fork_session_state_snapshots_parent_context_and_isolates_child() {
        let tmp = test_dir();
        let (rt, doc) = make_runtime(&tmp);
        let parent_key = session_turn_key(&doc.id, Some("main-session"));
        let child_key = session_turn_key(&doc.id, Some("followup-branch"));
        let original = rich_state(TeachingMode::CanvasStep);
        rt.session_states
            .write()
            .await
            .insert(parent_key.clone(), original.clone());

        rt.fork_session_state(&doc.id, "main-session", "followup-branch")
            .await
            .expect("fork should clone the live parent state");
        {
            let mut states = rt.session_states.write().await;
            let child = states.get_mut(&child_key).expect("child state exists");
            assert_eq!(child.history.len(), original.history.len());
            child.history.push(Message::user("只属于追问分支的新消息"));
        }
        let states = rt.session_states.read().await;
        let parent = states.get(&parent_key).expect("parent remains present");
        assert_eq!(parent.history.len(), original.history.len());
        assert!(!parent
            .history
            .iter()
            .any(|message| format!("{message:?}").contains("只属于追问分支的新消息")));
        drop(states);
        assert!(read_session_state(&rt.session_state_dir, &child_key).is_some());
        let _ = std::fs::remove_dir_all(tmp);
    }
}
