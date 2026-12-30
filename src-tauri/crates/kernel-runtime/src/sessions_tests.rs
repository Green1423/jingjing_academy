//! Session lifecycle and context isolation tests, split out of sessions.rs.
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

    #[tokio::test]
    async fn delayed_mainline_save_keeps_live_stage_and_discards_launch_marker() {
        use serde_json::json;
        let (rt, tmp) = make_test_runtime();
        let mut base = rt.get_document().await;
        base.active_session_id = Some("main".into());
        base.sessions = serde_json::from_value(json!([
            {"id":"main","title":"主线","activeStage":"none","teachingMode":"general-chat",
             "messages":[],"updatedAt":Utc::now()}
        ])).unwrap();
        let mut live = base.clone();
        live.sessions.push(serde_json::from_value(json!({
            "id":"lesson","title":"支线","viewState":{"branchParentSessionId":"main","branchKind":"teaching-task"},
            "messages":[],"updatedAt":Utc::now()
        })).unwrap());
        live.mindmap.root.text = "保留用户修改".into();
        let messages: Vec<SessionMessage> = serde_json::from_value(json!([
            {"id":"reply","role":"assistant","text":"已登记","launchedStage":"mindmap","createdAt":Utc::now()}
        ])).unwrap();
        AcademyRuntime::turn_doc_update(
            &base, Some(&base), Some("main"), Some(StageKind::Mindmap), Some(TeachingMode::MindmapStep), &messages,
        )(&mut live);
        assert_eq!(live.mindmap.root.text, "保留用户修改");
        assert_eq!(live.sessions[0].active_stage, StageKind::None);
        assert_eq!(live.sessions[0].teaching_mode, TeachingMode::GeneralChat);
        assert_eq!(live.sessions[0].messages[0].text, "已登记");
        assert!(live.sessions[0].messages[0].launched_stage.is_none());
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn material_removal_is_durable_scoped_and_not_repeated_by_a_stale_save() {
        let (rt, tmp) = make_test_runtime();
        let id = rt.get_document().await.id;
        let src = rt.save_uploaded_study_material(&id, "study.txt", None, "YWJj".into()).await.unwrap();
        let before = rt.get_document().await;
        let file = std::path::Path::new(src.file_path.as_ref().unwrap());
        let note = rt.vault.notebook_workspace_dir(&id).join("annotations").join(format!("{}.json", src.id));
        assert!(rt.load_study_material_view("other", &src.id).await.is_err());
        assert!(rt.save_study_material_annotations("other", &src.id, Default::default()).await.is_err());
        assert!(rt.delete_study_material("other", &src.id).await.is_err());
        assert!(rt.delete_study_material(&id, "missing").await.is_err());
        rt.save_study_material_annotations(&id, &src.id, Default::default()).await.unwrap();
        assert!(file.exists() && note.exists());
        assert_eq!(rt.get_document().await.revision, before.revision);
        rt.delete_study_material(&id, &src.id).await.unwrap();
        assert!(!file.exists() && !note.exists());
        let revision = before.revision + 1;
        rt.set_document(before).await.unwrap();
        for doc in [rt.get_document().await, rt.vault.load_notebook(&id).unwrap()] {
            assert!(doc.sources.is_empty());
            assert_eq!(doc.revision, revision);
        }
        assert!(rt.save_study_material_annotations(&id, &src.id, Default::default()).await.is_err());
        assert!(rt.delete_study_material(&id, &src.id).await.is_err());
        assert_eq!(rt.get_document().await.revision, revision);
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn ambiguous_material_id_cannot_remove_either_source() {
        let (rt, tmp) = make_test_runtime();
        let id = rt.get_document().await.id;
        let src = rt.save_uploaded_study_material(&id, "study.txt", None, "YWJj".into()).await.unwrap();
        let mut doc = rt.get_document().await;
        doc.sources.push(src.clone());
        *rt.document.write().await = doc.clone();
        assert!(rt.delete_study_material(&id, &src.id).await.is_err());
        let after = rt.get_document().await;
        assert_eq!(after.revision, doc.revision);
        assert_eq!(after.sources.len(), 2);
        assert_eq!(std::fs::read(src.file_path.unwrap()).unwrap(), b"abc");
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn material_removal_keeps_both_files_on_commit_failure_and_shared_copies_on_success() {
        let (rt, tmp) = make_test_runtime();
        let id = rt.get_document().await.id;
        let src = rt.save_uploaded_study_material(&id, "study.txt", None, "YWJj".into()).await.unwrap();
        let file = std::path::Path::new(src.file_path.as_ref().unwrap());
        let mut before = rt.get_document().await;
        let note = rt.vault.notebook_workspace_dir(&id).join("annotations").join(format!("{}.json", src.id));
        std::fs::create_dir_all(&note).unwrap();
        assert!(rt.delete_study_material(&id, &src.id).await.is_err());
        assert!(file.exists());
        assert_eq!(rt.get_document().await.revision, before.revision);
        assert_eq!(rt.vault.load_notebook(&id).unwrap().sources.len(), 1);
        std::fs::remove_dir(&note).unwrap();
        let mut other = src.clone();
        other.id = "second".into();
        before.sources.push(other);
        rt.set_document(before).await.unwrap();
        rt.delete_study_material(&id, &src.id).await.unwrap();
        assert_eq!(std::fs::read(file).unwrap(), b"abc");
        assert_eq!(rt.load_study_material_view(&id, "second").await.unwrap().source.id, "second");
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn missing_origin_never_falls_back_to_the_visible_notebook_or_stage() {
        let (rt, tmp) = make_test_runtime();
        let visible = rt.get_document().await;
        let rt = Arc::new(rt);
        assert!(rt.snapshot_turn_doc("missing", None).await.is_err());
        let (tx, mut rx) = tokio::sync::mpsc::channel(4);
        rt.run_turn("继续".into(), false, false, None, Some("missing".into()),
            None, None, None, None, tx).await;
        assert!(matches!(rx.recv().await, Some(crate::RuntimeEvent::Error { .. })));
        assert!(matches!(rx.recv().await, Some(crate::RuntimeEvent::TurnFinished {
            step_committed: false, ..
        })));
        assert!(rx.recv().await.is_none());
        assert!(rt.turn_cancels.read().await.is_empty());
        assert!(rt.snapshot_turn_doc(&visible.id, Some("missing")).await.is_err());
        let other = rt.vault.create_notebook("原笔记本").unwrap();
        assert_eq!(rt.snapshot_turn_doc(&other.id, None).await.unwrap().id, other.id);
        assert_eq!(rt.get_document().await.id, visible.id);
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn failed_turn_save_does_not_publish_uncommitted_document() {
        let (rt, tmp) = make_test_runtime();
        let base = rt.get_document().await;
        let mut next = base.clone();
        next.title = "尚未提交".into();
        next.revision += 1;
        let path = rt.vault.root().join("notebooks.json");
        let original = std::fs::read(&path).unwrap();
        std::fs::write(&path, b"{").unwrap();
        let error = rt.persist_turn_doc_update_from_base(
            &next, Some(&base), &base.id, None, None, None, &[],
        ).await.unwrap_err();
        let (tx, mut rx) = tokio::sync::mpsc::channel(4);
        let (run, token) = rt.register_turn_cancel("lesson").await;
        rt.finish_unsaved_turn("lesson", run, &token, &tx, error.clone()).await;
        assert!(matches!(rx.recv().await, Some(crate::RuntimeEvent::Error { message }) if message == error));
        assert!(matches!(rx.recv().await, Some(crate::RuntimeEvent::TurnFinished {
            step_committed: false, handover: false, lesson_completed: false,
        })));
        assert!(rt.turn_cancels.read().await.is_empty());
        assert_eq!(rt.get_document().await.title, base.title);
        let error = rt.persist_concierge_doc_update_from_base(
            &next, Some(&base), &base.id, None, false, &[],
        ).await.unwrap_err();
        let (old, token) = rt.register_turn_cancel("hub").await;
        let (new, _) = rt.register_turn_cancel("hub").await;
        rt.finish_unsaved_turn("hub", old, &token, &tx, error).await;
        assert!(rx.try_recv().is_err());
        assert_eq!(rt.turn_cancels.read().await["hub"].0, new);
        assert_eq!(rt.get_document().await.revision, base.revision);
        assert_eq!(rt.vault.load_notebook(&base.id).unwrap().title, base.title);
        std::fs::write(path, original).unwrap();
        rt.persist_turn_doc_update_from_base(
            &next, Some(&base), &base.id, None, None, None, &[],
        ).await.unwrap();
        assert_eq!(rt.get_document().await.title, next.title);
        assert_eq!(rt.vault.load_notebook(&base.id).unwrap().title, next.title);
        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn background_updates_merge_on_disk_without_reviving_deleted_sessions() {
        let (rt, tmp) = make_test_runtime();
        let mut base = rt.get_document().await;
        let session = |id: &str| StudySession {
            id: id.into(), title: id.into(), teaching_mode: TeachingMode::CanvasStep,
            active_stage: StageKind::Canvas, messages: vec![], stage_data: None,
            view_state: None, updated_at: Utc::now(),
        };
        base.sessions.push(session("removed"));
        let mut first = base.clone();
        first.sessions.push(session("lesson"));
        let mut second = base.clone();
        second.sessions.push(session("concierge"));
        let other = rt.vault.create_notebook("另一本").unwrap();
        rt.switch_notebook(&other.id).await.unwrap();
        tokio::try_join!(
            rt.persist_turn_doc_update_from_base(
                &first, Some(&base), &base.id, Some("removed"), None, None, &[],
            ),
            rt.persist_concierge_doc_update_from_base(
                &second, Some(&base), &base.id, None, false, &[],
            ),
        ).unwrap();
        let saved = rt.vault.load_notebook(&base.id).unwrap();
        let mut ids: Vec<_> = saved.sessions.iter().map(|s| s.id.as_str()).collect();
        ids.sort();
        assert_eq!(ids, ["concierge", "lesson"]);
        assert_eq!(rt.get_document().await.id, other.id);
        let _ = std::fs::remove_dir_all(tmp);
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
        rt.set_document(doc_a.clone()).await.unwrap();

        let mut turn_doc = rt.snapshot_turn_doc(&doc_a.id, Some(sess_id)).await.unwrap();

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
            turn_recovery: None,
            attachments: Vec::new(),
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
        rt.set_document(doc.clone()).await.unwrap();

        let mut turn_doc = rt.snapshot_turn_doc(&doc.id, Some(sess_id)).await.unwrap();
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
        rt.set_document(live).await.unwrap();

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
        rt.set_document(doc.clone()).await.unwrap();

        let mut turn_doc = rt.snapshot_turn_doc(&doc.id, Some(sess_id)).await.unwrap();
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
        rt.set_document(doc.clone()).await.unwrap();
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
            turn_recovery: None,
            attachments: Vec::new(),
            created_at: Utc::now(),
        };
        rt.persist_turn_messages_only(&doc.id, Some(sid), &[record.clone()])
            .await.unwrap();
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
        rt.set_document(doc.clone()).await.unwrap();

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
        let mut turn_doc = rt.snapshot_turn_doc(&doc.id, Some(sess_id)).await.unwrap();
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
            turn_recovery: None,
            attachments: Vec::new(),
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
                msg("prefill-3-x-user", "user", "继续下一步。"),
                msg("prefill-3-x-assistant", "assistant", "这是尚未应用的第三步。"),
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

    #[tokio::test]
    async fn interrupted_turn_survives_disk_without_replaying_or_truncating_the_pair() {
        let (runtime, tmp) = make_test_runtime();
        let mut document = runtime.get_document().await;
        let mut session = StudySession {
            id: "lesson".into(), title: "恢复".into(), teaching_mode: TeachingMode::CanvasStep,
            active_stage: StageKind::Canvas, messages: vec![], stage_data: None, view_state: None,
            updated_at: Utc::now(),
        };
        let row = |id: &str, role: &str, text: &str| -> SessionMessage {
            serde_json::from_value(serde_json::json!({
                "id": id, "role": role, "text": text, "createdAt": Utc::now()
            })).unwrap()
        };
        let mut partial = row("a2", "assistant", "开头");
        partial.turn_recovery = Some(serde_json::json!({"userMessageId":"u2","assistantId":"a2","attemptId":"attempt"}));
        partial.timeline.push(kernel_vault::MessageTimelineEntry::Text { text: "开头".into() });
        session.messages = vec![row("u1","user","继续"), row("a1","assistant","第一条"),
            row("u2","user","继续"), partial];
        let session_id = session.id.clone();
        document.sessions = vec![session];
        let mut newer = document.clone();
        newer.revision += 1;
        newer.sessions[0].messages.truncate(2);
        runtime.set_document(newer.clone()).await.unwrap();
        runtime.set_document(document.clone()).await.unwrap();
        let saved = runtime.load_origin_snapshot(&document.id).await.unwrap();
        assert_eq!(saved.revision, newer.revision);
        assert!(saved.sessions[0].messages[3].turn_recovery.is_some());
        let mut thinking = saved.clone();
        let assistant = &mut thinking.sessions[0].messages[3];
        assistant.reasoning = Some("第一段".into());
        assistant.timeline.push(kernel_vault::MessageTimelineEntry::Reasoning { text: "第一段".into() });
        let mut advanced = assistant.clone();
        advanced.reasoning = Some("第一段补充".into());
        advanced.timeline[1] = kernel_vault::MessageTimelineEntry::Reasoning { text: "第一段补充".into() };
        runtime.save_turn_progress(&document.id, &session_id, false, "attempt", advanced, false).await.unwrap();
        runtime.save_turn_progress(&document.id, &session_id, false, "attempt", assistant.clone(), false).await.unwrap();
        runtime.set_document(thinking).await.unwrap();
        assert_eq!(runtime.get_document().await.sessions[0].messages[3].reasoning.as_deref(), Some("第一段补充"));
        let hydrated = hydrated_conversation_state(&saved, Some(&session_id), TeachingMode::GeneralChat);
        assert_eq!(hydrated.history.len(), 2);
        assert_eq!(hydrated.history[0].plain_text(), "继续");
        let other = runtime.vault.create_notebook("另一笔记本").unwrap();
        runtime.set_document(other.clone()).await.unwrap();
        let mut progress = row("a2", "assistant", "开头结");
        progress.reasoning = Some("第一段补充".into());
        progress.timeline.push(kernel_vault::MessageTimelineEntry::Text { text: "开头".into() });
        progress.timeline.push(kernel_vault::MessageTimelineEntry::Reasoning { text: "第一段补充".into() });
        progress.timeline.push(kernel_vault::MessageTimelineEntry::Text { text: "结".into() });
        runtime.save_turn_progress(&document.id, &session_id, false, "attempt",
            progress, false).await.unwrap();
        runtime.save_turn_progress(&document.id, &session_id, false, "old",
            row("a2","assistant","旧请求"), true).await.unwrap();
        assert_eq!(runtime.get_document().await.id, other.id);
        let checkpoint = runtime.load_origin_snapshot(&document.id).await.unwrap();
        assert_eq!(checkpoint.sessions[0].messages[3].text, "开头结");
        runtime.set_document(checkpoint).await.unwrap();
        runtime.set_document(saved.clone()).await.unwrap();
        assert_eq!(runtime.get_document().await.sessions[0].messages[3].text, "开头结");
        runtime.persist_turn_messages_only(&document.id, Some(&session_id),
            &[row("a2", "assistant", "开头结尾")]).await.unwrap();
        runtime.save_turn_progress(&document.id, &session_id, false, "attempt",
            row("a2","assistant","迟到"), false).await.unwrap();
        runtime.set_document(saved).await.unwrap();
        let final_doc = runtime.load_origin_snapshot(&document.id).await.unwrap();
        let final_row = &final_doc.sessions[0].messages[3];
        assert!(final_row.turn_recovery.is_none());
        assert_eq!(final_row.text, "开头结尾");
        let visible: String = final_row.timeline.iter().filter_map(|entry| match entry {
            kernel_vault::MessageTimelineEntry::Text { text } => Some(text.as_str()),
            _ => None,
        }).collect();
        assert_eq!(visible, "开头结尾");
        let _ = std::fs::remove_dir_all(tmp);
    }

    fn make_step(index: u32, summary: &str) -> StepSnapshot {
        StepSnapshot {
            slide_frame_id: None,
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
    fn pin_commit_checks_session_again_before_any_mutation() {
        let mut doc = doc_with_one_session(StageKind::Canvas);
        let pin = kernel_vault::PinTag {
            id: "pin-check".into(), title: "结果".into(), x: 1., y: 2.,
            question: "Q".into(), answer: "A".into(), ask_mode: "text".into(),
            thumbnail_data_url: None, created_at: Utc::now(),
        };
        let sid = Some("sess-history");
        let count = doc.pin_tags.len();
        crate::pin::apply_pin(&mut doc, sid, &pin).unwrap();
        assert_eq!(doc.pin_tags.len(), count + 1);
        assert_eq!(doc.sessions[0].stage_data.as_ref().unwrap().pin_tags.len(), count + 1);
        let rev = doc.revision;
        let count = doc.pin_tags.len();
        doc.active_session_id = None;
        let pin = kernel_vault::PinTag { id: "pin-background".into(), ..pin };
        crate::pin::apply_pin(&mut doc, sid, &pin).unwrap();
        assert_eq!(doc.revision, rev + 1);
        assert_eq!(doc.pin_tags.len(), count);
        assert_eq!(doc.sessions[0].stage_data.as_ref().unwrap().pin_tags.last().unwrap().id, pin.id);
        doc.sessions[0].stage_data = None;
        assert!(crate::pin::apply_pin(&mut doc, sid, &pin).is_err());
        doc.sessions.clear();
        assert!(crate::pin::apply_pin(&mut doc, sid, &pin).is_err());
        assert_eq!(doc.revision, rev + 1);
        assert_eq!(doc.pin_tags.len(), count);
    }

    #[tokio::test]
    async fn background_pin_uses_the_origin_title_and_never_inherits_visible_session() {
        let (rt, tmp) = make_test_runtime();
        let other = rt.vault.create_notebook("原始标题").unwrap();
        rt.document.write().await.active_session_id = Some("visible-only".into());
        let (_, sid, title) = rt.resolve_pin_origin(Some(other.id.clone()), None).await.unwrap();
        assert_eq!(title, "原始标题");
        assert_ne!(sid.as_deref(), Some("visible-only"));
        let error = rt.ask_region_pin(1., 2., "Q".into(), "text".into(), None, None,
            Some(other.id), Some("deleted".into())).await.err().unwrap();
        assert!(error.contains("PIN_TARGET_MISSING"));
        let _ = std::fs::remove_dir_all(tmp);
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
    fn retry_final_save_preserves_system_boundary_and_only_completes_current_thinking() {
        for checkpoint in ["", "新", "新片段"] {
            let mut row: SessionMessage = serde_json::from_value(serde_json::json!({
                "id": "a", "role": "assistant", "text": "前文", "createdAt": Utc::now(),
                "timeline": [
                    { "kind": "text", "text": "前文" },
                    { "kind": "reasoning", "text": "旧片段" },
                    { "kind": "system", "text": "中断" }
                ]
            })).unwrap();
            if !checkpoint.is_empty() {
                row.timeline.push(kernel_vault::MessageTimelineEntry::Reasoning { text: checkpoint.into() });
            }
            let mut target = vec![row.clone()];
            row.timeline.clear();
            row.reasoning = Some("新片段".into());
            row.text.push_str("续写");
            merge_session_messages(&mut target, &[row]);
            assert_eq!(target[0].reasoning.as_deref(), Some("旧片段\n\n新片段"));
            assert_eq!(serde_json::to_value(&target[0].timeline).unwrap(), serde_json::json!([
                { "kind": "text", "text": "前文" },
                { "kind": "reasoning", "text": "旧片段" },
                { "kind": "system", "text": "中断" },
                { "kind": "reasoning", "text": "新片段" },
                { "kind": "text", "text": "续写" }
            ]));
        }
    }

    #[test]
    fn pending_retry_reminder_is_stripped_without_touching_real_history() {
        let mut history = vec![
            Message::user("请解释极限"),
            Message::user_reminder(super::RETRY_PREFIX_KIND, "从上文继续"),
            Message {
                source_kind: Some("retry-continuation".into()),
                ..Message::system("旧版重试提示")
            },
            Message::user_reminder("other-runtime", "保留其它提醒"),
        ];
        assert_eq!(history.len(), 4);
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

    #[test]
    fn merge_by_id_preserves_live_additions_edits_and_deletions_while_accepting_unconflicted_ai_changes() {
        use kernel_vault::TopicProgress;
        let topic = |id: &str, completed: u32| TopicProgress {
            id: id.into(),
            title: format!("主题{id}"),
            completed,
            total: 10,
            status: "not-started".into(),
            teaching_requirements: None,
        };
        let base = vec![topic("A", 1), topic("B", 2), topic("C", 3), topic("D", 4), topic("E", 5)];
        let live = vec![topic("A", 9), topic("B", 2), topic("D", 4), topic("U", 5), topic("E", 5)];
        let incoming = vec![topic("A", 5), topic("B", 2), topic("C", 6), topic("E", 8), topic("N", 6), topic("U", 7)];
        let merged = merge_by_id(&base, &live, &incoming, |item| item.id.clone());
        let pairs: Vec<(&str, u32)> = merged.iter().map(|item| (item.id.as_str(), item.completed)).collect();
        assert_eq!(pairs, vec![("A", 9), ("B", 2), ("U", 5), ("E", 8), ("N", 6)]);
    }

    #[tokio::test]
    async fn rename_notebook_updates_active_and_inactive_notebooks_atomically() {
        let (rt, tmp) = make_test_runtime();
        let active = rt.get_document().await;
        let inactive = rt.vault.create_notebook("旧副笔记本").unwrap();

        // Rejects empty/whitespace titles.
        assert!(rt.rename_notebook(&active.id, "   ").await.is_err());

        // Renaming the active notebook updates live doc, canvas.json, and notebooks.json.
        let (list_after_active, saved_active) = rt
            .rename_notebook(&active.id, "  GPT 语入门：《现代教程》  ")
            .await
            .unwrap();
        assert_eq!(saved_active.title, "GPT 语入门：《现代教程》");
        assert_eq!(saved_active.revision, active.revision + 1);
        assert_eq!(rt.get_document().await.title, "GPT 语入门：《现代教程》");
        assert_eq!(
            rt.vault.load_notebook(&active.id).unwrap().title,
            "GPT 语入门：《现代教程》"
        );
        assert_eq!(
            list_after_active
                .iter()
                .find(|m| m.id == active.id)
                .unwrap()
                .title,
            "GPT 语入门：《现代教程》"
        );

        // Renaming an inactive notebook updates its canvas.json + notebooks.json without switching active doc.
        let (list_after_inactive, saved_inactive) = rt
            .rename_notebook(&inactive.id, "新副笔记本")
            .await
            .unwrap();
        assert_eq!(saved_inactive.title, "新副笔记本");
        assert_eq!(rt.get_document().await.id, active.id);
        assert_eq!(rt.get_document().await.title, "GPT 语入门：《现代教程》");
        assert_eq!(rt.vault.load_notebook(&inactive.id).unwrap().title, "新副笔记本");
        assert_eq!(
            list_after_inactive
                .iter()
                .find(|m| m.id == inactive.id)
                .unwrap()
                .title,
            "新副笔记本"
        );

        let _ = std::fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn set_document_preserves_newer_background_branch_sessions_and_delegated_branches() {
        use serde_json::json;
        let (rt, tmp) = make_test_runtime();
        let mut doc = rt.get_document().await;
        let older = Utc::now() - chrono::Duration::seconds(30);
        let newer = Utc::now();
        doc.sessions = vec![
            StudySession {
                id: "main".into(),
                title: "主线".into(),
                teaching_mode: TeachingMode::GeneralChat,
                active_stage: StageKind::None,
                messages: vec![],
                stage_data: None,
                view_state: Some(json!({
                    "teachingBranchLinks": {
                        "a-1": [
                            {"sessionId": "br-1", "title": "支线1", "task": "任务1"},
                            {"sessionId": "br-2", "title": "支线2", "task": "任务2"}
                        ]
                    }
                })),
                updated_at: older,
            },
            StudySession {
                id: "br-1".into(),
                title: "支线1".into(),
                teaching_mode: TeachingMode::GeneralChat,
                active_stage: StageKind::None,
                messages: vec![],
                stage_data: Some(extract_stage_data(&doc)),
                view_state: Some(json!({
                    "branchKind": "teaching-task",
                    "branchParentSessionId": "main",
                    "branchProduction": "running"
                })),
                updated_at: older,
            },
            StudySession {
                id: "br-2".into(),
                title: "支线2".into(),
                teaching_mode: TeachingMode::GeneralChat,
                active_stage: StageKind::None,
                messages: vec![],
                stage_data: Some(extract_stage_data(&doc)),
                view_state: Some(json!({
                    "branchKind": "teaching-task",
                    "branchParentSessionId": "main",
                    "branchProduction": "queued"
                })),
                updated_at: older,
            },
        ];
        doc.active_session_id = Some("br-2".into());
        rt.set_document(doc.clone()).await.unwrap();

        // Simulate a stale frontend snapshot taken from `doc` before Rust updated `br-1`
        // and materialized a third branch `br-3` on `main`.
        let mut stale_sibling_save = doc.clone();
        stale_sibling_save.revision += 1;
        stale_sibling_save.sessions[2].title = "支线2（刚启动）".into();
        stale_sibling_save.sessions[2].updated_at = newer;

        // Meanwhile Rust commits `br-1`'s new card + `br-3` + `teachingBranchLinks` at the SAME revision.
        let mut rust_live = rt.get_document().await;
        rust_live.revision += 1;
        rust_live.sessions[1].active_stage = StageKind::Canvas;
        rust_live.sessions[1].updated_at = newer;
        rust_live.sessions[1].stage_data.as_mut().unwrap().cards.push(CanvasCard {
            id: "br1-card".into(),
            kind: CardKind::Note,
            title: "支线1产出的卡".into(),
            x: 0.0,
            y: 0.0,
            width: 300.0,
            height: 160.0,
            markdown: "并发保留".into(),
            digestion: DigestionState::AiDraft,
            source_anchor: None,
            step_badge: Some(1),
            revealed: true,
            manual_height: false,
            locked_preview: false,
            ref_doc_id: None,
        });
        rust_live.sessions[0].view_state = Some(json!({
            "teachingBranchLinks": {
                "a-1": [
                    {"sessionId": "br-1", "title": "支线1", "task": "任务1"},
                    {"sessionId": "br-2", "title": "支线2", "task": "任务2"},
                    {"sessionId": "br-3", "title": "支线3", "task": "任务3"}
                ]
            }
        }));
        rust_live.sessions.push(StudySession {
            id: "br-3".into(),
            title: "支线3".into(),
            teaching_mode: TeachingMode::GeneralChat,
            active_stage: StageKind::None,
            messages: vec![],
            stage_data: None,
            view_state: Some(json!({
                "branchKind": "teaching-task",
                "branchParentSessionId": "main",
                "branchProduction": "queued"
            })),
            updated_at: newer,
        });
        *rt.document.write().await = rust_live;

        // Equal-revision frontend save from `br-2` must NOT clobber `br-1`, `br-3`, or `teachingBranchLinks`.
        rt.set_document(stale_sibling_save).await.unwrap();
        let after = rt.get_document().await;
        assert_eq!(after.sessions.len(), 4);
        assert_eq!(after.sessions[1].active_stage, StageKind::Canvas);
        assert!(after.sessions[1]
            .stage_data
            .as_ref()
            .unwrap()
            .cards
            .iter()
            .any(|c| c.id == "br1-card"));
        assert_eq!(after.sessions[2].title, "支线2（刚启动）");
        assert!(after.sessions.iter().any(|s| s.id == "br-3"));
        let links = after.sessions[0].view_state.as_ref().unwrap()["teachingBranchLinks"]["a-1"]
            .as_array()
            .unwrap();
        assert_eq!(links.len(), 3);

        // Intentionally deleting the parent mainline still deletes it and its branches cleanly.
        let mut deleted_main = after.clone();
        deleted_main.revision += 1;
        deleted_main.active_session_id = None;
        deleted_main.sessions.clear();
        rt.set_document(deleted_main).await.unwrap();
        assert!(rt.get_document().await.sessions.is_empty());

        let _ = std::fs::remove_dir_all(tmp);
    }
