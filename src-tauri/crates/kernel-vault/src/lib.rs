mod extractors;
mod ids;
mod materials;
pub use materials::study_image_data_url;
pub mod models;
pub mod paths;
pub mod pdf_pages;
mod persistence;
mod transaction;
pub mod samples;
mod skills_seed;

pub use models::*;
pub use pdf_pages::pdf_page_count;
pub use samples::build_sample_transformer_notebook;

use std::path::{Path, PathBuf};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Instant;
use uuid::Uuid;

#[derive(Clone)]
pub struct VaultStore {
    root: PathBuf,
    // Shared by all clones. Readers cannot hydrate a partially committed snapshot.
    notebook_io: Arc<Mutex<()>>,
    /// Fingerprints of card Markdown files already atomically written by this
    /// process. Clones (runtime workers) share the cache so unchanged cards are
    /// not rewritten for every one-character document edit.
    written_markdown: Arc<Mutex<HashMap<PathBuf, (u64, usize)>>>,
    /// Last written notebook-index fingerprint and its write time (10s throttle).
    index_snapshot: Arc<Mutex<Option<(String, Instant)>>>,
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
        let store = Self {
            root,
            notebook_io: Arc::new(Mutex::new(())),
            written_markdown: Arc::new(Mutex::new(HashMap::new())),
            index_snapshot: Arc::new(Mutex::new(None)),
        };
        store.recover_notebook_write()?;
        if let Err(error) = store.clear_committed_backup() {
            eprintln!("[vault] 旧版本暂时无法清理：{error}");
        }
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
                theme: None,
                id: "deck-empty".into(),
                title: "演示文稿".into(),
                frames: vec![],
            },
            exam_paper: None,
            exam_papers: vec![],
            flashcard_deck: None,
            notes: vec![],
            active_note_id: None,
            steps: vec![],
            step_histories: Some(Default::default()),
            stage_files: None,
            stage_file_active_ids: None,
            stage_file_active_names: None,
            branches: vec![],
            pin_tags: vec![],
            ink_strokes: vec![],
            math_board: None,
            topics: vec![],
            teaching_requirements: None,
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
                manual_height: false,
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
                theme: None,
                id: format!("sl-{id}"),
                title: format!("{} · 分镜卡", title.trim()),
                frames: vec![SlideFrame {
                    hidden: false,
                    animations: None,
                    transition: None,
                    id: "frame-1".into(),
                    title: "主题概览".into(),
                    blocks: vec![SlideBlock {
                        hidden: false,
                        locked: false,
                        group_id: None,
                        style: None,
                        id: "blk-1".into(),
                        x: 96.0,
                        y: 120.0,
                        width: 1728.0,
                        height: 240.0,
                        reveal_order: 0,
                        reveal_effect: None,
                        font_scale: None,
                        content: SlideBlockContent::Text {
                            markdown: format!("# {}\n\n在左侧或画布中向 AI 提问，分步生成本页内容。", title.trim()),
                        },
                    }],
                    notes: None,
                }],
            },
            steps: vec![],
            step_histories: Some(Default::default()),
            stage_files: None,
            stage_file_active_ids: None,
            stage_file_active_names: None,
            branches: vec![],
            pin_tags: vec![],
            ink_strokes: vec![],
            math_board: None,
            exam_paper: None,
            exam_papers: vec![],
            flashcard_deck: None,
            notes: vec![],
            active_note_id: None,
            topics: vec![],
            teaching_requirements: None,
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

    fn legacy_exam_paper(id: &str, title: &str) -> ExamPaper {
        ExamPaper {
            id: id.into(),
            title: title.into(),
            subtitle: None,
            duration_minutes: 30,
            questions: vec![ExamQuestion {
                id: "q1".into(),
                kind: "single-choice".into(),
                stem: "1 + 1 = ?".into(),
                options: vec!["A. 2".into(), "B. 3".into()],
                correct_answers: vec!["A".into()],
                points: 5,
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
            max_score: 5,
            overall_feedback: None,
            source_session_id: None,
            created_at: None,
        }
    }

    fn legacy_session(
        doc: &CanvasDocument,
        id: &str,
        paper: Option<ExamPaper>,
        active_stage: StageKind,
    ) -> StudySession {
        StudySession {
            id: id.into(),
            title: format!("会话 {id}"),
            teaching_mode: TeachingMode::ExamMode,
            active_stage,
            messages: vec![],
            stage_data: Some(SessionStageData {
                cards: vec![],
                edges: vec![],
                mindmap: doc.mindmap.clone(),
                slide_deck: doc.slide_deck.clone(),
                exam_paper: paper,
                flashcard_deck: None,
                notes: vec![],
                active_note_id: None,
                steps: vec![],
                step_histories: Some(Default::default()),
                stage_files: None,
                stage_file_active_ids: None,
                stage_file_active_names: None,
                branches: vec![],
                pin_tags: vec![],
                ink_strokes: vec![],
                math_board: None,
            }),
            view_state: None,
            updated_at: Utc::now(),
        }
    }

    #[test]
    fn legacy_exam_papers_migrate_to_collection_without_exam_stage() {
        let tmp = std::env::temp_dir().join(format!("jj_vault_exam_mig_{}", Uuid::new_v4()));
        let store = VaultStore::new(tmp.clone()).unwrap();
        let mut doc = store.create_notebook("试题集迁移").unwrap();
        assert!(doc.exam_papers.is_empty());

        doc.exam_paper = Some(legacy_exam_paper("exam-top", "顶层旧卷"));
        let mut existing_source = legacy_exam_paper("exam-existing", "已有卷");
        existing_source.source_session_id = Some("keep-session".into());
        doc.exam_papers = vec![existing_source, legacy_exam_paper("exam-b", "题库中已存在的 B 卷")];
        let sessions = vec![
            legacy_session(
                &doc,
                "sess-a",
                Some(legacy_exam_paper("exam-top", "顶层旧卷")),
                StageKind::Exam,
            ),
            legacy_session(
                &doc,
                "sess-b",
                Some(legacy_exam_paper("exam-b", "会话 B 的旧卷")),
                StageKind::Exam,
            ),
            legacy_session(&doc, "sess-c", None, StageKind::Canvas),
        ];
        doc.sessions = sessions;
        doc.active_session_id = Some("sess-a".into());

        // Write the legacy-shaped JSON straight to disk, then exercise load_notebook's migration.
        let raw = serde_json::to_string_pretty(&doc).unwrap();
        std::fs::write(tmp.join("notebooks").join(&doc.id).join("canvas.json"), raw).unwrap();

        let loaded = store.load_notebook(&doc.id).unwrap();
        assert!(loaded.exam_paper.is_none());
        assert_eq!(loaded.exam_papers.len(), 3);
        assert!(loaded
            .sessions
            .iter()
            .all(|s| s.stage_data.as_ref().unwrap().exam_paper.is_none()));
        let stage = |sid: &str| {
            loaded
                .sessions
                .iter()
                .find(|s| s.id == sid)
                .unwrap()
                .active_stage
        };
        assert_eq!(stage("sess-a"), StageKind::None);
        assert_eq!(stage("sess-b"), StageKind::None);
        assert_eq!(stage("sess-c"), StageKind::Canvas);
        let paper = |id: &str| loaded.exam_papers.iter().find(|p| p.id == id).unwrap();
        assert_eq!(paper("exam-top").source_session_id.as_deref(), Some("sess-a"));
        assert_eq!(paper("exam-b").source_session_id.as_deref(), Some("sess-b"));
        assert_eq!(
            paper("exam-existing").source_session_id.as_deref(),
            Some("keep-session")
        );
        // Existing bank content is kept when the legacy duplicate is older.
        assert_eq!(paper("exam-b").title, "题库中已存在的 B 卷");

        // Loading again is idempotent.
        let again = store.load_notebook(&doc.id).unwrap();
        assert_eq!(again.exam_papers.len(), 3);

        // save_notebook must never write legacy fields back to disk.
        store.save_notebook(&doc).unwrap();
        let saved: serde_json::Value = serde_json::from_str(
            &std::fs::read_to_string(tmp.join("notebooks").join(&doc.id).join("canvas.json"))
                .unwrap(),
        )
        .unwrap();
        assert!(saved.get("examPaper").map_or(true, |v| v.is_null()));
        assert_eq!(saved["examPapers"].as_array().unwrap().len(), 3);

        // merge_exam_papers: upsert by id, keep collection on empty input, prepend new ids.
        let mut merged = loaded.clone();
        let mut updated = legacy_exam_paper("exam-top", "更新后的卷");
        updated.source_session_id = Some("sess-new".into());
        merged.merge_exam_papers(&[updated]);
        assert_eq!(merged.exam_papers.len(), 3);
        let top = merged
            .exam_papers
            .iter()
            .find(|p| p.id == "exam-top")
            .unwrap();
        assert_eq!(top.title, "更新后的卷");
        assert_eq!(top.source_session_id.as_deref(), Some("sess-new"));
        merged.merge_exam_papers(&[]);
        assert_eq!(merged.exam_papers.len(), 3);
        merged.merge_exam_papers(&[legacy_exam_paper("exam-new", "新卷")]);
        assert_eq!(merged.exam_papers.len(), 4);
        assert_eq!(merged.exam_papers[0].id, "exam-new");

        let _ = std::fs::remove_dir_all(tmp);
    }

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
    fn notebook_save_skips_unchanged_markdown_and_throttles_index() {
        let tmp = std::env::temp_dir().join(format!("jj_vault_dirty_{}", Uuid::new_v4()));
        let store = VaultStore::new(tmp.clone()).unwrap();
        let mut sample = build_sample_transformer_notebook();
        store.save_notebook(&sample).unwrap();
        assert!(store.written_markdown.lock().unwrap().len() >= sample.cards.len());
        let first_path = tmp.join("notebooks").join(&sample.id).join("cards/card-note-attn.md");
        let other_path = tmp.join("notebooks").join(&sample.id).join("cards/card-clip-paper.md");
        let first_mtime = std::fs::metadata(&first_path).unwrap().modified().unwrap();
        let other_mtime = std::fs::metadata(&other_path).unwrap().modified().unwrap();
        let index_path = tmp.join("notebooks.json");
        let first_index = std::fs::read_to_string(&index_path).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(30));

        store.save_notebook(&sample).unwrap();
        assert_eq!(std::fs::metadata(&first_path).unwrap().modified().unwrap(), first_mtime);
        assert_eq!(std::fs::read_to_string(&index_path).unwrap(), first_index);

        sample.title = "改名单卡编辑".into();
        sample.cards[0].markdown.push_str("\\n只改这一张卡");
        store.save_notebook(&sample).unwrap();
        assert!(std::fs::read_to_string(&first_path).unwrap().contains("只改这一张卡"));
        assert_eq!(std::fs::metadata(&other_path).unwrap().modified().unwrap(), other_mtime);
        assert!(std::fs::read_to_string(&index_path).unwrap().contains("改名单卡编辑"));
        let canvas = std::fs::read_to_string(tmp.join("notebooks").join(&sample.id).join("canvas.json")).unwrap();
        assert!(!canvas.contains("\\n  \\\"id\\\""), "canvas must be compact, not pretty-indented");
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[test]
    fn save_reclaims_deleted_card_markdown_and_cache_but_keeps_unrelated_files() {
        let tmp = std::env::temp_dir().join(format!("jj_vault_orphan_{}", Uuid::new_v4()));
        let store = VaultStore::new(tmp.clone()).unwrap();
        let mut sample = build_sample_transformer_notebook();
        store.save_notebook(&sample).unwrap();
        let cards_dir = tmp.join("notebooks").join(&sample.id).join("cards");
        let removed_path = cards_dir.join("card-clip-paper.md");
        let kept_path = cards_dir.join("card-note-attn.md");
        let unrelated = cards_dir.join("README.txt");
        std::fs::write(&unrelated, "not card markdown").unwrap();
        assert!(removed_path.exists());
        let removed_id = sample.cards[1].id.clone();
        sample.cards.retain(|card| card.id != removed_id);
        store.save_notebook(&sample).unwrap();
        assert!(!removed_path.exists(), "deleted card body must be reclaimed");
        assert!(kept_path.exists(), "live card body must remain");
        assert!(unrelated.exists(), "non-card files are never touched");
        assert!(!store
            .written_markdown
            .lock()
            .unwrap()
            .contains_key(&removed_path));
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
            manual_height: false,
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
                notes: vec![],
                active_note_id: None,
                steps: vec![],
                step_histories: Some(Default::default()),
                stage_files: None,
                stage_file_active_ids: None,
                stage_file_active_names: None,
                branches: vec![],
                pin_tags: vec![],
                ink_strokes: vec![],
                math_board: None,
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
                notes: vec![],
                active_note_id: None,
                steps: vec![],
                step_histories: Some(Default::default()),
                stage_files: None,
                stage_file_active_ids: None,
                stage_file_active_names: None,
                branches: vec![],
                pin_tags: vec![],
                ink_strokes: vec![],
                math_board: None,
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
