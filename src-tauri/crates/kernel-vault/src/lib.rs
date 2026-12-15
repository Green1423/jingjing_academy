mod extractors;
mod ids;
mod materials;
pub mod models;
mod persistence;
pub mod samples;
mod skills_seed;

pub use models::*;
pub use samples::build_sample_transformer_notebook;

use std::path::{Path, PathBuf};
use uuid::Uuid;

pub struct VaultStore {
    root: PathBuf,
}

impl VaultStore {
    pub fn new(root: PathBuf) -> Result<Self, VaultError> {
        let notebooks_dir = root.join("notebooks");
        std::fs::create_dir_all(&notebooks_dir).map_err(|e| {
            VaultError::Io(std::io::Error::new(
                e.kind(),
                format!("create vault notebooks dir {}: {e}", notebooks_dir.display()),
            ))
        })?;
        let store = Self { root };
        store.seed_bundled_teaching_skills()?;
        Ok(store)
    }

    /// In-memory empty placeholder document used when the user has not created any notebook yet.
    /// Never written to disk so first launch has strictly zero notebooks.
    pub fn empty_placeholder_document() -> CanvasDocument {
        CanvasDocument {
            id: "__empty__".into(),
            title: "新建笔记本".into(),
            paper_theme: PaperTheme::Dark,
            paper_pattern: PaperPattern::Dot,
            revision: 0,
            cards: vec![],
            edges: vec![],
            mindmap: MindmapDoc {
                id: "mm-empty".into(),
                title: "思维导图".into(),
                root: MindmapNode {
                    id: "mm-root".into(),
                    text: "核心主题".into(),
                    note: None,
                    mastery: None,
                    collapsed: false,
                    image_url: None,
                    children: vec![],
                },
            },
            slide_deck: SlideDeck {
                id: "deck-empty".into(),
                title: "演示文稿".into(),
                frames: vec![],
            },
            exam_paper: None,
            flashcard_deck: None,
            steps: vec![],
            branches: vec![],
            pin_tags: vec![],
            ink_strokes: vec![],
            topics: vec![],
            focus_lessons: vec![],
            sources: vec![],
            sessions: vec![],
            concierge_messages: vec![],
            concierge_sessions: vec![],
            active_concierge_session_id: None,
            schedules: vec![],
            active_session_id: None,
        }
    }

    pub fn bundled_skills_dir(&self) -> PathBuf {
        self.root.join("bundled-skills")
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn notebook_workspace_dir(&self, id: &str) -> PathBuf {
        let dir = self.notebook_dir(id);
        let _ = std::fs::create_dir_all(dir.join("sources"));
        dir
    }

    pub fn create_notebook(&self, title: &str) -> Result<CanvasDocument, VaultError> {
        let id = format!("nb-{}", &Uuid::new_v4().to_string()[..8]);
        let doc = CanvasDocument {
            id: id.clone(),
            title: title.trim().to_string(),
            revision: 1,
            paper_theme: PaperTheme::Dark,
            paper_pattern: PaperPattern::Dot,
            cards: vec![CanvasCard {
                id: "card-welcome".into(),
                kind: CardKind::Note,
                title: title.trim().to_string(),
                x: 120.0,
                y: 100.0,
                width: 360.0,
                height: 200.0,
                markdown: format!(
                    "## {}\n\n双击卡片编辑 Markdown / LaTeX 公式，或点击顶部 **开始 Step 讲解** 让小鲸鱼一步步带你推演。",
                    title.trim()
                ),
                digestion: DigestionState::Internalized,
                source_anchor: None,
                step_badge: None,
                revealed: true,
                locked_preview: false,
                ref_doc_id: None,
            }],
            edges: vec![],
            mindmap: MindmapDoc {
                id: format!("mm-{id}"),
                title: title.trim().to_string(),
                root: MindmapNode {
                    id: "mm-root".into(),
                    text: title.trim().to_string(),
                    note: Some("核心主题根节点".into()),
                    mastery: Some(DigestionState::AiDraft),
                    collapsed: false,
                    image_url: None,
                    children: vec![],
                },
            },
            slide_deck: SlideDeck {
                id: format!("sl-{id}"),
                title: format!("{} · 分镜卡", title.trim()),
                frames: vec![SlideFrame {
                    id: "frame-1".into(),
                    title: "主题概览".into(),
                    blocks: vec![SlideBlock {
                        id: "blk-1".into(),
                        x: 96.0,
                        y: 120.0,
                        width: 1728.0,
                        height: 240.0,
                        reveal_order: 0,
                        font_scale: None,
                        content: SlideBlockContent::Text {
                            markdown: format!("# {}\n\n在左侧或画布中向 AI 提问，分步生成本页内容。", title.trim()),
                        },
                    }],
                    notes: None,
                }],
            },
            steps: vec![],
            branches: vec![],
            pin_tags: vec![],
            ink_strokes: vec![],
            exam_paper: None,
            flashcard_deck: None,
            topics: vec![],
            focus_lessons: vec![],
            sources: vec![],
            sessions: vec![],
            concierge_messages: vec![],
            concierge_sessions: vec![],
            active_concierge_session_id: None,
            schedules: vec![],
            active_session_id: None,
        };
        self.save_notebook(&doc)?;
        Ok(doc)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::Utc;

    #[test]
    fn vault_persists_markdown_and_canvas_json_separately() {
        let tmp = std::env::temp_dir().join(format!("jj_vault_test_{}", Uuid::new_v4()));
        let store = VaultStore::new(tmp.clone()).unwrap();
        // First launch must start with zero notebooks
        assert!(store.list_notebooks().unwrap().is_empty());

        let sample = build_sample_transformer_notebook();
        store.save_notebook(&sample).unwrap();
        let list = store.list_notebooks().unwrap();
        assert_eq!(list.len(), 1);

        let loaded = store.load_notebook("nb-ai-transformer").unwrap();
        assert_eq!(loaded.cards.len(), 4);
        assert!(tmp
            .join("notebooks/nb-ai-transformer/cards/card-note-attn.md")
            .exists());
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[test]
    fn sessions_isolate_stage_data_and_card_markdown() {
        let tmp = std::env::temp_dir().join(format!("jj_vault_sess_iso_{}", Uuid::new_v4()));
        let store = VaultStore::new(tmp.clone()).unwrap();
        let mut doc = store.create_notebook("会话隔离测试").unwrap();

        let mk_card = |body: &str| CanvasCard {
            id: "step-1".into(),
            kind: CardKind::Note,
            title: "相同ID卡片".into(),
            x: 100.0,
            y: 100.0,
            width: 380.0,
            height: 200.0,
            markdown: body.into(),
            digestion: DigestionState::AiDraft,
            source_anchor: None,
            step_badge: Some(1),
            revealed: true,
            locked_preview: false,
            ref_doc_id: None,
        };

        let sess_a = StudySession {
            id: "sess-a".into(),
            title: "导数会话".into(),
            teaching_mode: TeachingMode::CanvasStep,
            active_stage: StageKind::Canvas,
            messages: vec![],
            stage_data: Some(SessionStageData {
                cards: vec![mk_card("导数定义公式 $f'(x)$")],
                edges: vec![],
                mindmap: doc.mindmap.clone(),
                slide_deck: doc.slide_deck.clone(),
                exam_paper: None,
                flashcard_deck: None,
                steps: vec![],
                branches: vec![],
                pin_tags: vec![],
                ink_strokes: vec![],
            }),
            view_state: None,
            updated_at: Utc::now(),
        };
        let sess_b = StudySession {
            id: "sess-b".into(),
            title: "矩阵会话".into(),
            teaching_mode: TeachingMode::CanvasStep,
            active_stage: StageKind::Canvas,
            messages: vec![],
            stage_data: Some(SessionStageData {
                cards: vec![mk_card("矩阵 SVD $A = U\\Sigma V^T$")],
                edges: vec![],
                mindmap: doc.mindmap.clone(),
                slide_deck: doc.slide_deck.clone(),
                exam_paper: None,
                flashcard_deck: None,
                steps: vec![],
                branches: vec![],
                pin_tags: vec![],
                ink_strokes: vec![],
            }),
            view_state: None,
            updated_at: Utc::now(),
        };

        doc.sessions = vec![sess_a, sess_b];
        doc.active_session_id = Some("sess-b".into());
        doc.cards = vec![mk_card("矩阵 SVD $A = U\\Sigma V^T$")];
        store.save_notebook(&doc).unwrap();

        let reloaded = store.load_notebook(&doc.id).unwrap();
        let a_stage = reloaded.sessions[0].stage_data.as_ref().unwrap();
        let b_stage = reloaded.sessions[1].stage_data.as_ref().unwrap();
        assert_eq!(a_stage.cards[0].markdown, "导数定义公式 $f'(x)$");
        assert_eq!(b_stage.cards[0].markdown, "矩阵 SVD $A = U\\Sigma V^T$");
        assert_eq!(reloaded.cards[0].markdown, "矩阵 SVD $A = U\\Sigma V^T$");

        let _ = std::fs::remove_dir_all(tmp);
    }

    #[test]
    fn delete_notebook_removes_directory_and_index_entry() {
        let tmp = std::env::temp_dir().join(format!("jj_vault_del_{}", Uuid::new_v4()));
        let store = VaultStore::new(tmp.clone()).unwrap();
        let doc = store.create_notebook("待删除测试本").unwrap();
        assert!(store.list_notebooks().unwrap().iter().any(|m| m.id == doc.id));

        store.delete_notebook(&doc.id).unwrap();
        assert!(!store.list_notebooks().unwrap().iter().any(|m| m.id == doc.id));
        assert!(store.load_notebook(&doc.id).is_err());

        // Path traversal must be rejected
        assert!(store.delete_notebook("../escape").is_err());

        let _ = std::fs::remove_dir_all(tmp);
    }
}
