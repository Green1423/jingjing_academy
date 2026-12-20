use super::ids::{atomic_write, safe_file_stem};
use super::VaultStore;
use crate::models::{CanvasCard, CanvasDocument, NotebookMeta};
use crate::VaultError;
use chrono::Utc;

impl VaultStore {
    pub fn list_notebooks(&self) -> Result<Vec<NotebookMeta>, VaultError> {
        let index_path = self.root.join("notebooks.json");
        if !index_path.exists() {
            return Ok(Vec::new());
        }
        let raw = std::fs::read_to_string(index_path)?;
        Ok(serde_json::from_str(&raw)?)
    }

    fn save_index(&self, list: &[NotebookMeta]) -> Result<(), VaultError> {
        let index_path = self.root.join("notebooks.json");
        atomic_write(&index_path, serde_json::to_string_pretty(list)?.as_bytes())?;
        Ok(())
    }

    pub fn load_notebook(&self, id: &str) -> Result<CanvasDocument, VaultError> {
        let dir = self.notebook_dir(id);
        let canvas_path = dir.join("canvas.json");
        if !canvas_path.exists() {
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
                    if md_path.exists() {
                        if let Ok(md) = std::fs::read_to_string(&md_path) {
                            card.markdown = md;
                        }
                    }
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
                if md_path.exists() {
                    if let Ok(md) = std::fs::read_to_string(&md_path) {
                        card.markdown = md;
                    }
                }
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
        std::fs::create_dir_all(&cards_dir)?;

        for card in &doc.cards {
            let md_path = cards_dir.join(format!("{}.md", safe_file_stem(&card.id)));
            self.write_markdown_if_changed(&md_path, card.markdown.as_bytes())?;
        }

        for sess in &doc.sessions {
            if let Some(stage) = &sess.stage_data {
                let sess_cards_dir = dir
                    .join("sessions")
                    .join(safe_file_stem(&sess.id))
                    .join("cards");
                std::fs::create_dir_all(&sess_cards_dir)?;
                for card in &stage.cards {
                    let md_path = sess_cards_dir.join(format!("{}.md", safe_file_stem(&card.id)));
                    self.write_markdown_if_changed(&md_path, card.markdown.as_bytes())?;
                }
            }
        }

        let canvas_path = dir.join("canvas.json");
        // Compact bytes are valid for every reader and avoid indentation CPU
        // and 25–40% extra flash writes on Android.
        atomic_write(&canvas_path, &serde_json::to_vec(doc)?)?;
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

        let mut list = self.list_notebooks()?;
        if let Some(meta) = list.iter_mut().find(|n| n.id == doc.id) {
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
        let should_write = {
            let snapshot = self
                .index_snapshot
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            !matches!(snapshot.as_ref(), Some((previous, at))
                if previous == &fingerprint && now.duration_since(*at) < std::time::Duration::from_secs(10))
        };
        if should_write {
            // Set updated_at only when the index is actually committed, so
            // throttled saves cannot make memory claim a timestamp not on disk.
            if let Some(meta) = list.iter_mut().find(|n| n.id == doc.id) {
                meta.updated_at = Utc::now();
            }
            self.save_index(&list)?;
            *self
                .index_snapshot
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner()) =
                Some((fingerprint, now));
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

    fn write_markdown_if_changed(&self, path: &std::path::Path, bytes: &[u8]) -> Result<bool, VaultError> {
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
                return Ok(false);
            }
        }
        atomic_write(path, bytes)?;
        self.written_markdown
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .insert(path.to_path_buf(), fingerprint);
        Ok(true)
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
        let mut list = self.list_notebooks()?;
        let before_len = list.len();
        list.retain(|m| m.id != clean);
        if !dir.exists() && list.len() == before_len {
            return Err(VaultError::NotFound(clean.to_string()));
        }
        if dir.exists() {
            std::fs::remove_dir_all(&dir)?;
        }
        self.save_index(&list)?;
        Ok(())
    }
}
