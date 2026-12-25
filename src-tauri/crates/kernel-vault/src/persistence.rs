use super::{ids::safe_file_stem, transaction::Target};
use super::VaultStore;
use crate::models::{CanvasCard, CanvasDocument, NotebookMeta};
use crate::VaultError;
use chrono::Utc;

impl VaultStore {
    pub fn list_notebooks(&self) -> Result<Vec<NotebookMeta>, VaultError> {
        let _guard = self.notebook_guard()?;
        self.read_index()
    }

    fn read_index(&self) -> Result<Vec<NotebookMeta>, VaultError> {
        let index_path = self.root.join("notebooks.json");
        if !index_path.try_exists()? {
            return Ok(Vec::new());
        }
        let raw = std::fs::read_to_string(index_path)?;
        Ok(serde_json::from_str(&raw)?)
    }

    pub fn load_notebook(&self, id: &str) -> Result<CanvasDocument, VaultError> {
        let _guard = self.notebook_guard()?;
        let dir = self.notebook_dir(id);
        let canvas_path = dir.join("canvas.json");
        if !canvas_path.try_exists()? {
            return Err(VaultError::NotFound(id.to_string()));
        }
        let raw = std::fs::read_to_string(&canvas_path)?;
        let mut doc: CanvasDocument = serde_json::from_str(&raw)?;

        // Hydrate isolated per-session card markdown from sessions/<sessionId>/cards/*.md
        let mut active_session_cards: Option<Vec<CanvasCard>> = None;
        for sess in &mut doc.sessions {
            if let Some(stage) = sess.stage_data.as_mut() {
                let sess_cards_dir = dir
                    .join("sessions")
                    .join(safe_file_stem(&sess.id))
                    .join("cards");
                for card in &mut stage.cards {
                    let md_path = sess_cards_dir.join(format!("{}.md", safe_file_stem(&card.id)));
                    if md_path.try_exists()? { card.markdown = std::fs::read_to_string(md_path)?; }
                }
                if doc.active_session_id.as_deref() == Some(sess.id.as_str()) {
                    active_session_cards = Some(stage.cards.clone());
                }
            }
        }

        if let Some(cards) = active_session_cards {
            doc.cards = cards;
        } else {
            // Legacy fallback: hydrate top-level cards from flat cards/*.md
            let cards_dir = dir.join("cards");
            for card in &mut doc.cards {
                let md_path = cards_dir.join(format!("{}.md", safe_file_stem(&card.id)));
                if md_path.try_exists()? { card.markdown = std::fs::read_to_string(md_path)?; }
            }
        }
        // Always return legacy single-paper fields migrated into the notebook's
        // exam collection (and legacy exam stages no longer occupying the stage).
        doc.migrate_legacy_exam_papers();
        Ok(doc)
    }

    /// Open local-first persistence:
    /// - Writes every session's cards to `notebooks/<id>/sessions/<sessionId>/cards/<cardId>.md`
    /// - Writes working cards to `notebooks/<id>/cards/<cardId>.md`
    /// - Writes spatial coordinates, mindmap, slide deck, and Step snapshots to `notebooks/<id>/canvas.json`
    pub fn save_notebook(&self, doc: &CanvasDocument) -> Result<(), VaultError> {
        self.save_with_removals(doc, vec![])
    }

    pub(super) fn save_with_removals(&self, doc: &CanvasDocument, removals: Vec<Target>) -> Result<(), VaultError> {
        if safe_file_stem(&doc.id) != doc.id {
            return Err(VaultError::NotFound(format!(
                "Invalid notebook id: {}",
                doc.id
            )));
        }
        // Never persist legacy single-paper fields: normalize a copy on the way out
        // (only pay for the clone when the document actually still carries legacy data).
        let normalized;
        let doc = if doc.exam_paper.is_some()
            || doc.sessions.iter().any(|s| {
                s.active_stage == crate::models::StageKind::Exam
                    || s.stage_data
                        .as_ref()
                        .is_some_and(|stage| stage.exam_paper.is_some())
            })
        {
            let mut owned = doc.clone();
            owned.migrate_legacy_exam_papers();
            normalized = owned;
            &normalized
        } else {
            doc
        };
        let dir = self.notebook_dir(&doc.id);
        let cards_dir = dir.join("cards");
        let _guard = self.notebook_guard()?;
        let mut list = self.read_index()?;
        let mut metadata_changed = true;
        if let Some(meta) = list.iter_mut().find(|n| n.id == doc.id) {
            metadata_changed = meta.title != doc.title;
            meta.title = doc.title.clone();
            meta.updated_at = Utc::now();
        } else {
            list.push(NotebookMeta {
                id: doc.id.clone(),
                title: doc.title.clone(),
                icon: "book".into(),
                updated_at: Utc::now(),
            });
        }
        let fingerprint = list
            .iter()
            .map(|meta| format!("{}\0{}\0{}\0", meta.id, meta.title, meta.icon))
            .collect::<String>();
        let now = std::time::Instant::now();
        let should_write = metadata_changed || {
            let snapshot = self
                .index_snapshot
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            !matches!(snapshot.as_ref(), Some((previous, at))
                if previous == &fingerprint && now.duration_since(*at) < std::time::Duration::from_secs(10))
        };
        let mut writes = Vec::new();
        let mut changed = Vec::new();
        let cards = doc.cards.iter().map(|c| (None, c)).chain(doc.sessions.iter().flat_map(|sess| {
            sess.stage_data.iter().flat_map(move |stage| stage.cards.iter().map(move |c| (Some(sess.id.clone()), c)))
        }));
        for (session, card) in cards {
            let target = Target::Card(session, card.id.clone());
            let path = target.path(self, &doc.id)?;
            let bytes = card.markdown.as_bytes();
            if let Some(hash) = self.changed_markdown(&path, bytes) {
                writes.push((target, bytes));
                changed.push((path, hash));
            }
        }
        let canvas = serde_json::to_vec(doc)?;
        writes.push((Target::Canvas, &canvas));
        let index;
        if should_write {
            // Set updated_at only when the index is actually committed, so
            // throttled saves cannot make memory claim a timestamp not on disk.
            if let Some(meta) = list.iter_mut().find(|n| n.id == doc.id) {
                meta.updated_at = Utc::now();
            }
            index = serde_json::to_vec_pretty(&list)?;
            writes.push((Target::Index, &index));
        }
        for target in removals {
            writes.push((target, &[]));
        }
        self.commit_notebook_write(&doc.id, writes)?;
        self.written_markdown.lock().unwrap_or_else(|p| p.into_inner()).extend(changed);
        if should_write {
            *self
                .index_snapshot
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner()) =
                Some((fingerprint, now));
        }
        // canvas.json is now authoritative. Reclaim `.md` bodies for cards
        // that were removed/re-keyed or belonged to deleted sessions. Only
        // this notebook's `cards/` directories and `.md` files are touched;
        // a crash before cleanup leaves harmless files for the next save.
        let expected_flat: std::collections::HashSet<String> = doc
            .cards
            .iter()
            .map(|card| format!("{}.md", safe_file_stem(&card.id)))
            .collect();
        self.remove_orphan_markdown(&cards_dir, &expected_flat);
        let sessions_dir = dir.join("sessions");
        let mut live_session_dirs: std::collections::HashSet<String> =
            std::collections::HashSet::new();
        for sess in &doc.sessions {
            let stem = safe_file_stem(&sess.id);
            live_session_dirs.insert(stem.clone());
            let expected: std::collections::HashSet<String> = sess
                .stage_data
                .as_ref()
                .map(|stage| {
                    stage
                        .cards
                        .iter()
                        .map(|card| format!("{}.md", safe_file_stem(&card.id)))
                        .collect()
                })
                .unwrap_or_default();
            self.remove_orphan_markdown(&sessions_dir.join(stem).join("cards"), &expected);
        }
        if let Ok(entries) = std::fs::read_dir(&sessions_dir) {
            for entry in entries.flatten() {
                let Some(name) = entry.file_name().to_str().map(str::to_string) else {
                    continue;
                };
                if live_session_dirs.contains(&name) || !entry.path().is_dir() {
                    continue;
                }
                self.remove_orphan_markdown(
                    &entry.path().join("cards"),
                    &std::collections::HashSet::new(),
                );
            }
        }

        Ok(())
    }

    fn remove_orphan_markdown(
        &self,
        dir: &std::path::Path,
        expected: &std::collections::HashSet<String>,
    ) {
        let Ok(entries) = std::fs::read_dir(dir) else {
            return;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|ext| ext.to_str()) != Some("md") {
                continue;
            }
            let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
                continue;
            };
            if expected.contains(name) {
                continue;
            }
            // Best effort: stale bodies never invalidate a committed canvas.
            if std::fs::remove_file(&path).is_ok() {
                self.written_markdown
                    .lock()
                    .unwrap_or_else(|poisoned| poisoned.into_inner())
                    .remove(&path);
            }
        }
    }

    fn changed_markdown(&self, path: &std::path::Path, bytes: &[u8]) -> Option<(u64, usize)> {
        // FNV-1a 64-bit with length: used only as a dirty check for content we
        // wrote ourselves, never for security or identity.
        let mut hash = 0xcbf29ce484222325u64;
        for byte in bytes {
            hash ^= u64::from(*byte);
            hash = hash.wrapping_mul(0x100000001b3);
        }
        let fingerprint = (hash, bytes.len());
        {
            let cache = self
                .written_markdown
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            if cache.get(path) == Some(&fingerprint) && path.is_file() {
                return None;
            }
        }
        Some(fingerprint)
    }

    pub fn delete_notebook(&self, id: &str) -> Result<(), VaultError> {
        let clean = id.trim();
        if clean.is_empty()
            || clean.contains('/')
            || clean.contains('\\')
            || clean.contains("..")
        {
            return Err(VaultError::NotFound(format!("Invalid notebook id: {id}")));
        }
        let dir = self.notebook_dir(clean);
        let _guard = self.notebook_guard()?;
        let mut list = self.read_index()?;
        let before_len = list.len();
        list.retain(|m| m.id != clean);
        if !dir.try_exists()? && list.len() == before_len {
            return Err(VaultError::NotFound(clean.to_string()));
        }
        let index = serde_json::to_vec_pretty(&list)?;
        self.commit_notebook_write(clean, vec![(Target::Delete, &[]), (Target::Index, &index)])?;
        self.written_markdown.lock().unwrap_or_else(|p| p.into_inner()).retain(|path, _| !path.starts_with(&dir));
        *self.index_snapshot.lock().unwrap_or_else(|p| p.into_inner()) = None;
        Ok(())
    }
}

#[cfg(test)]
mod transaction_tests {
    use super::*;
    use std::fs;

    fn fixture() -> (VaultStore, CanvasDocument) {
        let root = std::env::temp_dir().join(format!("jj_tx_{}", uuid::Uuid::new_v4()));
        let store = VaultStore::new(root).unwrap();
        let doc = store.create_notebook("原版").unwrap();
        (store, doc)
    }

    #[test]
    fn broken_index_cannot_publish_new_card_or_canvas() {
        let (store, mut doc) = fixture();
        let index = store.root.join("notebooks.json");
        let saved = fs::read(&index).unwrap();
        let old = doc.cards[0].markdown.clone();
        fs::write(&index, b"broken").unwrap();
        doc.title = "新版本".into();
        doc.cards[0].markdown = "未提交".into();
        assert!(store.save_notebook(&doc).is_err());
        fs::write(index, saved).unwrap();
        let read = store.load_notebook(&doc.id).unwrap();
        assert_eq!(read.cards[0].markdown, old);
        assert_eq!(read.title, "原版");
        fs::remove_dir_all(store.root()).unwrap();
    }

    #[test]
    fn interrupted_save_and_delete_recover_on_reopen() {
        const KEY: &str = "JJ_TEST_EXIT_AFTER_FIRST_WRITE";
        if let Some(root) = std::env::var_os(KEY) {
            let store = VaultStore::new(root.into()).unwrap();
            let id = store.list_notebooks().unwrap().pop().unwrap().id;
            if std::env::var_os("JJ_TEST_DELETE").is_some() {
                store.delete_notebook(&id).unwrap();
            } else {
                let mut doc = store.load_notebook(&id).unwrap();
                doc.cards[0].markdown = "半次写入".into();
                doc.title = "半次改名".into();
                store.save_notebook(&doc).unwrap();
            }
            panic!("missed interruption point");
        }
        let (store, doc) = fixture();
        for delete in [false, true] {
            let mut child = std::process::Command::new(std::env::current_exe().unwrap());
            child.args(["--exact", "persistence::transaction_tests::interrupted_save_and_delete_recover_on_reopen"])
                .env(KEY, store.root());
            if delete { child.env("JJ_TEST_DELETE", "1"); }
            assert_eq!(child.status().unwrap().code(), Some(67));
            let reopened = VaultStore::new(store.root.clone()).unwrap();
            assert_eq!(reopened.list_notebooks().unwrap()[0].title, doc.title);
            let read = reopened.load_notebook(&doc.id).unwrap();
            assert_eq!(read.title, doc.title);
            assert_eq!(read.cards[0].markdown, doc.cards[0].markdown);
            assert!(!store.root.join(".jj-pending").exists());
        }
        fs::remove_dir_all(store.root()).unwrap();
    }

    #[test]
    fn interrupted_material_removal_restores_source_annotations_and_metadata() {
        const KEY: &str = "JJ_TEST_EXIT_AFTER_SOURCE_MOVE";
        if let Some(root) = std::env::var_os(KEY) {
            let store = VaultStore::new(root.into()).unwrap();
            let id = store.list_notebooks().unwrap().pop().unwrap().id;
            let mut doc = store.load_notebook(&id).unwrap();
            let removed = doc.sources.pop().unwrap();
            doc.revision += 1;
            store.save_after_material_removal(&doc, &removed).unwrap();
            panic!("missed source removal interruption");
        }
        let (store, mut doc) = fixture();
        let src = store.save_uploaded_bytes(&doc.id, "阅读.txt", None, b"read").unwrap();
        store.save_material_annotations(&doc.id, &src.id, &Default::default()).unwrap();
        let note = Target::RemoveAnnotations(src.id.clone()).path(&store, &doc.id).unwrap();
        let saved_note = fs::read(&note).unwrap();
        let file = std::path::PathBuf::from(src.file_path.as_ref().unwrap());
        doc.sources.push(src.clone());
        store.save_notebook(&doc).unwrap();
        let status = std::process::Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "persistence::transaction_tests::interrupted_material_removal_restores_source_annotations_and_metadata"])
            .env(KEY, store.root()).status().unwrap();
        assert_eq!(status.code(), Some(68));
        assert!(!file.exists() && !note.exists());
        let reopened = VaultStore::new(store.root.clone()).unwrap();
        let read = reopened.load_notebook(&doc.id).unwrap();
        assert_eq!(read.sources.last().unwrap().id, src.id);
        assert_eq!(read.revision, doc.revision);
        assert_eq!(fs::read(file).unwrap(), b"read");
        assert_eq!(fs::read(note).unwrap(), saved_note);
        assert!(!store.root.join(".jj-pending").exists());
        fs::remove_dir_all(store.root()).unwrap();
    }

    #[test]
    fn material_journal_accepts_only_single_filenames_and_keeps_other_notebook_files() {
        let (store, mut doc) = fixture();
        for name in ["", ".", "..", "../canvas.json", "a\\b", "C:other"] {
            assert!(Target::RemoveSource(name.into()).path(&store, &doc.id).is_err());
        }
        let mut src = store.save_uploaded_bytes(&doc.id, "阅读.txt", None, b"read").unwrap();
        src.file_path = Some("canvas.json".into());
        src.id = "alias.a".into();
        store.save_material_annotations(&doc.id, &src.id, &Default::default()).unwrap();
        let mut alias = src.clone();
        alias.id = "alias_a".into();
        doc.sources.push(alias);
        store.save_after_material_removal(&doc, &src).unwrap();
        assert!(Target::RemoveAnnotations(src.id).path(&store, &doc.id).unwrap().exists());
        assert!(store.load_notebook(&doc.id).is_ok());
        fs::remove_dir_all(store.root()).unwrap();
    }

    #[test]
    fn concurrent_creations_keep_all_index_entries() {
        let (store, _) = fixture();
        let workers: Vec<_> = (0..8).map(|i| {
            let clone = store.clone();
            std::thread::spawn(move || clone.create_notebook(&i.to_string()).unwrap().id)
        }).collect();
        for worker in workers { store.load_notebook(&worker.join().unwrap()).unwrap(); }
        assert_eq!(store.list_notebooks().unwrap().len(), 9);
        fs::remove_dir_all(store.root()).unwrap();
    }

    #[test]
    fn missing_index_is_rebuilt_inside_throttle_window() {
        let (store, doc) = fixture();
        fs::remove_file(store.root.join("notebooks.json")).unwrap();
        store.save_notebook(&doc).unwrap();
        assert_eq!(store.list_notebooks().unwrap()[0].id, doc.id);
        fs::remove_dir_all(store.root()).unwrap();
    }

    #[test]
    fn failed_later_write_rolls_back_earlier_changes_and_allows_retry() {
        let (store, doc) = fixture();
        let blocked = store.notebook_dir(&doc.id).join("sessions");
        fs::write(&blocked, b"not a directory").unwrap();
        let card = Target::Card(None, doc.cards[0].id.clone());
        let bad = Target::Card(Some("blocked".into()), "extra".into());
        assert!(store.commit_notebook_write(&doc.id, vec![(card, b"partial"), (bad, b"extra")]).is_err());
        fs::remove_file(blocked).unwrap();
        let read = store.load_notebook(&doc.id).unwrap();
        assert_eq!(read.cards[0].markdown, doc.cards[0].markdown);
        store.save_notebook(&doc).unwrap();
        assert!(!store.root.join(".jj-pending").exists());
        fs::remove_dir_all(store.root()).unwrap();
    }
}
