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
        let dir = self.notebook_dir(&doc.id);
        let cards_dir = dir.join("cards");
        std::fs::create_dir_all(&cards_dir)?;

        for card in &doc.cards {
            let md_path = cards_dir.join(format!("{}.md", safe_file_stem(&card.id)));
            atomic_write(&md_path, card.markdown.as_bytes())?;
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
                    atomic_write(&md_path, card.markdown.as_bytes())?;
                }
            }
        }

        let canvas_path = dir.join("canvas.json");
        atomic_write(&canvas_path, serde_json::to_string_pretty(doc)?.as_bytes())?;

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
        self.save_index(&list)?;
        Ok(())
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
