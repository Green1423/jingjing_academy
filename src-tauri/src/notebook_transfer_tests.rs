//! Notebook transfer tests, split out of lib.rs to keep the command shell readable.
    use super::*;

    fn transfer_root(label: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!(
            "jingjing-notebook-{label}-{}-{}",
            std::process::id(),
            chrono::Utc::now().timestamp_nanos_opt().unwrap_or_default()
        ));
        let _ = std::fs::remove_dir_all(&root);
        root
    }

    fn message(id: &str, role: &str, text: &str) -> kernel_vault::SessionMessage {
        serde_json::from_value(serde_json::json!({
            "id": id,
            "role": role,
            "text": text,
            "createdAt": chrono::Utc::now(),
        }))
        .unwrap()
    }

    #[test]
    fn desktop_lab_html_replaces_existing_export_and_cleans_up_failed_publish() {
        let root = transfer_root("lab-html");
        std::fs::create_dir_all(&root).unwrap();
        let path = root.join("单摆.html");
        let html = "<!doctype html><title>单摆</title>";
        std::fs::write(&path, "previous version").unwrap();
        write_export_to_path(path.to_str().unwrap(), html.as_bytes()).unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), html);
        let blocked = root.join("blocked.html");
        std::fs::create_dir(&blocked).unwrap();
        assert!(write_export_to_path(blocked.to_str().unwrap(), html.as_bytes()).is_err());
        assert!(blocked.is_dir());
        assert_eq!(std::fs::read_dir(&root).unwrap().count(), 2);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[tokio::test]
    async fn notebook_bundle_v4_restores_lab_files_as_attachments_without_staging_files() {
        let root = transfer_root("lab");
        let vault = VaultStore::new(root.join("vault")).unwrap();
        let original = vault.create_notebook("实验").unwrap();
        let workspace = vault.notebook_workspace_dir(&original.id);
        let labs = workspace.join("labs");
        let dir = labs.join("demo");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("manifest.json"), r#"{"labId":"demo","title":"摆长","description":"","updatedAt":"2026-12-24"}"#).unwrap();
        std::fs::write(dir.join("script.js"), "function mount(){}").unwrap();
        std::fs::write(dir.join("style.css"), "button{}").unwrap();
        std::fs::write(dir.join("tests.js"), "t.ok(true)").unwrap();
        std::fs::create_dir(labs.join(".old-123")).unwrap();
        std::fs::write(labs.join(".old-123/script.js"), "stale").unwrap();
        let zip = notebook_export_bundle(&original, &vault).unwrap();
        let target = root.join("import");
        std::fs::create_dir_all(&target).unwrap();
        extract_bundle_files(&zip, &target).unwrap();
        assert!(!target.join("labs/.old-123").exists());
        let restored = kernel_tools::lab_read(target,"demo".into()).await.unwrap();
        assert_eq!(restored.manifest.title, "摆长");
        assert_eq!(restored.script, "function mount(){}");
        assert_eq!(restored.style, "button{}");
        assert_eq!(restored.tests, "t.ok(true)");
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn notebook_bundle_v4_roundtrips_domain_structured_notebook() {
        let root = transfer_root("roundtrip");
        let vault = VaultStore::new(root.join("vault")).unwrap();
        let mut original = vault.create_notebook("导出测试笔记本").unwrap();
        let workspace = vault.notebook_workspace_dir(&original.id);
        let source_path = workspace.join("sources").join("roundtrip-attachment.txt");
        std::fs::create_dir_all(source_path.parent().unwrap()).unwrap();
        std::fs::write(&source_path, b"all attachments travel in the zip").unwrap();
        let annotation_path = workspace.join("annotations").join("page-1.json");
        std::fs::create_dir_all(annotation_path.parent().unwrap()).unwrap();
        std::fs::write(&annotation_path, br#"{"marks":[1,2]}"#).unwrap();
        // Leftover staging voice/ dir from a failed prior import must NOT leak into attachments/
        std::fs::create_dir_all(workspace.join("voice")).unwrap();
        std::fs::write(workspace.join("voice").join("stale.tmp"), b"stale cache").unwrap();

        original.sources.push(NotebookSource {
            id: "src-roundtrip".into(),
            title: "附件".into(),
            kind: "doc".into(),
            content: "附件提取正文：向量与矩阵".into(),
            file_path: Some(source_path.to_string_lossy().into_owned()),
            size_bytes: Some(33),
            mime_type: Some("text/plain".into()),
            added_at: chrono::Utc::now(),
        });
        original.exam_papers.push(
            serde_json::from_value(serde_json::json!({
                "id": "exam-ch1",
                "title": "第一章小测",
                "durationMinutes": 20,
                "questions": [],
                "submitted": false,
                "maxScore": 100
            }))
            .unwrap(),
        );
        original.notes.push(kernel_vault::MarkdownNote {
            id: "note-roundtrip".into(),
            file_name: "公式笔记.md".into(),
            markdown: "# 公式\n\n$\\int_0^1 x^2 dx = \\frac13$".into(),
            updated_at: chrono::Utc::now(),
        });
        original.active_note_id = Some("note-roundtrip".into());
        let mut stage = kernel_vault::SessionStageData {
            cards: original.cards.clone(),
            edges: original.edges.clone(),
            mindmap: original.mindmap.clone(),
            slide_deck: original.slide_deck.clone(),
            exam_paper: None,
            flashcard_deck: original.flashcard_deck.clone(),
            notes: original.notes.clone(),
            active_note_id: original.active_note_id.clone(),
            steps: original.steps.clone(),
            step_histories: original.step_histories.clone(),
            stage_files: None,
            stage_file_active_ids: None,
            stage_file_active_names: None,
            branches: original.branches.clone(),
            pin_tags: original.pin_tags.clone(),
            ink_strokes: original.ink_strokes.clone(),
            math_board: original.math_board.clone(),
        };
        let archived_sibling: kernel_vault::StageFileSnapshot =
            serde_json::from_value(serde_json::json!({
                "id": "sf-export-archived-canvas",
                "kind": "canvas",
                "fileName": "归档画布.canvas",
                "updatedAt": "2026-12-17T00:00:00Z",
                "cards": [],
                "edges": [],
                "pinTags": [],
                "inkStrokes": [],
                "steps": []
            }))
            .unwrap();
        stage.stage_files = Some(vec![archived_sibling.clone()]);
        stage.stage_file_active_ids = Some(std::collections::BTreeMap::from([(
            "canvas".to_string(),
            "sf-export-active-canvas".to_string(),
        )]));
        stage.stage_file_active_names = Some(std::collections::BTreeMap::from([(
            "canvas".to_string(),
            "导出画布.canvas".to_string(),
        )]));
        original.stage_files = Some(vec![archived_sibling]);
        original.stage_file_active_ids = Some(std::collections::BTreeMap::from([(
            "canvas".to_string(),
            "sf-export-active-canvas".to_string(),
        )]));
        original.stage_file_active_names = Some(std::collections::BTreeMap::from([(
            "canvas".to_string(),
            "导出画布.canvas".to_string(),
        )]));
        original.sessions.push(kernel_vault::StudySession {
            id: "sess-export".into(),
            title: "导出会话".into(),
            teaching_mode: kernel_vault::TeachingMode::CanvasStep,
            active_stage: kernel_vault::StageKind::Canvas,
            messages: vec![
                message("m-user", "user", "请给我讲这一节"),
                message("m-ai", "assistant", "好的，我们从定义开始。"),
            ],
            stage_data: Some(stage),
            view_state: Some(serde_json::json!({
                "stepMode": true,
                "activeStepIndex": 0,
                "focusBubble": "这段讲稿对应的配音文件应该随笔记本一起导出。",
            })),
            updated_at: chrono::Utc::now(),
        });
        // Active session matches top-level workspace -> workspace.json must be omitted!
        original.active_session_id = Some("sess-export".into());
        original.concierge_sessions.push(kernel_vault::ConciergeSession {
            id: "concierge-academic".into(),
            title: "教务处".into(),
            is_system: false,
            messages: vec![message("c-1", "assistant", "已为你安排本周复习。")],
            updated_at: chrono::Utc::now(),
        });
        vault.save_notebook(&original).unwrap();

        let voice_files = vec![(
            "voice-roundtrip".to_string(),
            "audio/mpeg".to_string(),
            b"fake mp3 voice bytes".to_vec(),
        )];
        let bundle =
            notebook_export_bundle_with_voice(&original, &vault, &voice_files).unwrap();
        assert!(bundle.starts_with(b"PK\x03\x04"));
        let session_dir = "sessions/study/导出会话-s-export";
        {
            let mut archive =
                zip::ZipArchive::new(std::io::Cursor::new(bundle.as_slice())).unwrap();
            let names: Vec<String> = archive.file_names().map(String::from).collect();
            for expected in [
                "manifest.json",
                "README.md",
                "notebook.json",
                "plan/topics.json",
                "plan/focus_lessons.json",
                "plan/schedules.json",
                "sources/index.json",
                "sources/extracted/src-roundtrip.txt",
                "exams/index.json",
                "exams/exam-ch1.json",
                "annotations/index.json",
                "annotations/files/page-1.json",
                "audio/index.json",
                "audio/clips/voice-roundtrip.mp3",
                "sessions/concierge/concierge-academic/session.json",
                "sessions/concierge/concierge-academic/messages.json",
            ] {
                assert!(
                    names.iter().any(|name| name == expected),
                    "missing archive entry {expected}; got {names:?}"
                );
            }
            for expected in [
                "sources/files/roundtrip-attachment.txt".to_string(),
                format!("{session_dir}/session.json"),
                format!("{session_dir}/messages.json"),
                format!("{session_dir}/timeline/active.json"),
                format!("{session_dir}/timeline/branches.json"),
                format!("{session_dir}/stage/canvas/active-导出会话.canvas"),
                format!("{session_dir}/stage/canvas/sf-export-archived-canvas-归档画布.canvas"),
                format!("{session_dir}/stage/mindmap/active-导出会话.mindmap"),
                format!("{session_dir}/stage/slides/active-导出会话.slides"),
                format!("{session_dir}/stage/notes/公式笔记.md"),
            ] {
                assert!(
                    names.iter().any(|name| name == &expected),
                    "missing archive entry {expected}; got {names:?}"
                );
            }
            // Internal Vault caches and redundant v3 entries must NOT be present!
            assert!(!names.iter().any(|name| name == "canvas.json"));
            assert!(!names.iter().any(|name| name == "home.json"));
            assert!(!names.iter().any(|name| name == "working.json"));
            assert!(!names.iter().any(|name| name == "workspace.json"), "workspace.json duplicated active session");
            assert!(!names.iter().any(|name| name.contains("/cards/")), "internal cards cache leaked: {names:?}");
            assert!(!names.iter().any(|name| name.contains("stale.tmp")), "stale voice staging leaked: {names:?}");

            // Already-compressed audio uses Stored while JSON uses Deflated
            assert_eq!(
                archive.by_name("audio/clips/voice-roundtrip.mp3").unwrap().compression(),
                zip::CompressionMethod::Stored
            );
            assert_eq!(
                archive.by_name("manifest.json").unwrap().compression(),
                zip::CompressionMethod::Deflated
            );

            let manifest: serde_json::Value = read_zip_entry_json(&mut archive, "manifest.json").unwrap();
            assert_eq!(manifest["version"], 4);
            assert_eq!(manifest["counts"]["studySessions"], 1);
            assert_eq!(manifest["counts"]["conciergeSessions"], 1);
            assert_eq!(manifest["counts"]["notes"], 1);
            assert_eq!(manifest["counts"]["examPapers"], 1);
            assert_eq!(manifest["counts"]["sources"], 1);
            assert_eq!(manifest["counts"]["sourceFiles"], 1);
            assert_eq!(manifest["counts"]["annotations"], 1);
            assert_eq!(manifest["counts"]["voiceFiles"], 1);

            let mut bundled_voice = Vec::new();
            {
                use std::io::Read;
                archive
                    .by_name("audio/clips/voice-roundtrip.mp3")
                    .unwrap()
                    .read_to_end(&mut bundled_voice)
                    .unwrap();
            }
            assert_eq!(bundled_voice, b"fake mp3 voice bytes");
            let messages: serde_json::Value =
                read_zip_entry_json(&mut archive, &format!("{session_dir}/messages.json")).unwrap();
            assert_eq!(messages.as_array().unwrap().len(), 2);
            let mut bundle_note = String::new();
            {
                use std::io::Read;
                archive
                    .by_name(&format!("{session_dir}/stage/notes/公式笔记.md"))
                    .unwrap()
                    .read_to_string(&mut bundle_note)
                    .unwrap();
            }
            assert!(bundle_note.contains("\\frac13"));
        }

        let parsed = notebook_document_from_zip(&bundle).unwrap();
        assert_eq!(
            parsed.sources[0].file_path.as_deref(),
            Some("sources/roundtrip-attachment.txt")
        );
        assert_eq!(parsed.sources[0].content, "附件提取正文：向量与矩阵");
        assert_eq!(parsed.exam_papers.len(), 1);
        assert_eq!(parsed.exam_papers[0].id, "exam-ch1");
        assert_eq!(parsed.notes[0].file_name, "公式笔记.md");
        assert_eq!(parsed.sessions.len(), 1);
        assert_eq!(parsed.sessions[0].messages.len(), 2);
        assert_eq!(parsed.sessions[0].stage_data.as_ref().unwrap().notes[0].markdown, original.notes[0].markdown);
        let parsed_stage = parsed.sessions[0].stage_data.as_ref().unwrap();
        assert_eq!(
            parsed_stage.stage_files.as_ref().unwrap()[0].file_name,
            "归档画布.canvas"
        );
        assert_eq!(
            parsed_stage.stage_file_active_ids.as_ref().unwrap()["canvas"],
            "sf-export-active-canvas"
        );
        assert_eq!(
            parsed.stage_files.as_ref().unwrap()[0].id,
            "sf-export-archived-canvas"
        );
        assert_eq!(
            parsed.stage_file_active_names.as_ref().unwrap()["canvas"],
            "导出画布.canvas"
        );
        assert_eq!(parsed.concierge_sessions.len(), 1);
        assert_eq!(parsed.concierge_sessions[0].messages.len(), 1);

        let imported = store_imported_notebook(&vault, parsed, Some(&bundle)).unwrap();
        assert_ne!(imported.id, original.id);
        assert_eq!(imported.title, original.title);
        assert!(imported.active_session_id.is_none());
        assert_eq!(imported.notes[0].markdown, original.notes[0].markdown);
        assert_eq!(imported.exam_papers[0].title, "第一章小测");
        assert_eq!(imported.sessions[0].title, "导出会话");
        assert_eq!(imported.sessions[0].messages.len(), 2);
        let imported_stage = imported.sessions[0].stage_data.as_ref().unwrap();
        assert_eq!(
            imported_stage.stage_files.as_ref().unwrap()[0].file_name,
            "归档画布.canvas"
        );
        assert_eq!(
            imported_stage.stage_file_active_ids.as_ref().unwrap()["canvas"],
            "sf-export-active-canvas"
        );
        let imported_source = imported.sources[0].file_path.as_deref().unwrap();
        assert!(imported_source.contains(&imported.id));
        assert_eq!(
            std::fs::read(imported_source).unwrap(),
            b"all attachments travel in the zip"
        );
        let imported_ann = vault.notebook_workspace_dir(&imported.id).join("annotations").join("page-1.json");
        assert_eq!(std::fs::read(imported_ann).unwrap(), br#"{"marks":[1,2]}"#);
        let loaded = vault.load_notebook(&imported.id).unwrap();
        assert_eq!(loaded.id, imported.id);
        assert_eq!(loaded.title, original.title);
        assert_eq!(loaded.sessions[0].messages.len(), 2);
        assert!(vault
            .list_notebooks()
            .unwrap()
            .iter()
            .any(|meta| meta.id == imported.id));
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn standalone_workspace_without_active_session_roundtrips_via_workspace_json() {
        let root = transfer_root("standalone");
        let vault = VaultStore::new(root.join("vault")).unwrap();
        let mut original = vault.create_notebook("无会话笔记本").unwrap();
        original.notes.push(kernel_vault::MarkdownNote {
            id: "note-solo".into(),
            file_name: "草稿.md".into(),
            markdown: "# 独立草稿".into(),
            updated_at: chrono::Utc::now(),
        });
        original.active_session_id = None;
        vault.save_notebook(&original).unwrap();

        let bundle = notebook_export_bundle(&original, &vault).unwrap();
        let parsed = notebook_document_from_zip(&bundle).unwrap();
        assert_eq!(parsed.notes.len(), 1);
        assert_eq!(parsed.notes[0].markdown, "# 独立草稿");
        let mut archive = zip::ZipArchive::new(std::io::Cursor::new(bundle.as_slice())).unwrap();
        assert!(archive.by_name("workspace.json").is_ok());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn notebook_import_rejects_invalid_and_old_bundles() {
        assert!(notebook_document_from_zip(b"{not-json").is_err());
        assert!(notebook_document_from_zip(b"not a zip").is_err());
        let mut writer = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
        let options = zip::write::SimpleFileOptions::default();
        writer.start_file("manifest.json", options).unwrap();
        {
            use std::io::Write;
            writer
                .write_all(br#"{"format":"jingjing-academy-notebook","version":3}"#)
                .unwrap();
        }
        let old = writer.finish().unwrap().into_inner();
        let err = notebook_document_from_zip(&old).unwrap_err();
        assert!(err.contains("不支持的笔记本导出版本"), "unexpected error: {err}");

        let mut writer = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
        let options = zip::write::SimpleFileOptions::default();
        writer.start_file("manifest.json", options).unwrap();
        {
            use std::io::Write;
            writer
                .write_all(br#"{"format":"jingjing-academy-notebook","version":4}"#)
                .unwrap();
        }
        let missing_nb = writer.finish().unwrap().into_inner();
        assert!(notebook_document_from_zip(&missing_nb)
            .unwrap_err()
            .contains("缺少条目"));
    }

    fn source_with_path(id: &str, path: String) -> NotebookSource {
        NotebookSource {
            id: id.into(),
            title: format!("{id}.txt"),
            kind: "note".into(),
            content: format!("embedded content for {id}"),
            file_path: Some(path),
            size_bytes: None,
            mime_type: Some("text/plain".into()),
            added_at: chrono::Utc::now(),
        }
    }

    #[test]
    fn portable_export_and_import_never_keep_host_file_paths() {
        let root = transfer_root("confine");
        let vault = VaultStore::new(root.join("vault")).unwrap();
        let mut original = vault.create_notebook("路径约束导出").unwrap();
        let workspace = vault.notebook_workspace_dir(&original.id);
        std::fs::create_dir_all(workspace.join("sources")).unwrap();
        let inside = workspace.join("sources").join("inside.txt");
        std::fs::write(&inside, b"inside bytes").unwrap();
        let host_secret = root.join("host-secret.txt");
        std::fs::write(&host_secret, b"TOP SECRET HOST FILE").unwrap();
        let sibling_secret = workspace.parent().unwrap().join("sibling-secret.txt");
        std::fs::write(&sibling_secret, b"SIBLING SECRET").unwrap();
        let missing_absolute = root.join("missing-host-file.txt");

        original.sources.push(source_with_path(
            "src-inside",
            inside.to_string_lossy().into_owned(),
        ));
        original.sources.push(source_with_path(
            "src-outside",
            host_secret.to_string_lossy().into_owned(),
        ));
        original.sources.push(source_with_path(
            "src-traversal",
            "../sibling-secret.txt".into(),
        ));
        original.sources.push(source_with_path(
            "src-missing",
            missing_absolute.to_string_lossy().into_owned(),
        ));
        vault.save_notebook(&original).unwrap();

        let bundle = notebook_export_bundle(&original, &vault).unwrap();
        let exported = notebook_document_from_zip(&bundle).unwrap();
        assert_eq!(
            exported.sources[0].file_path.as_deref(),
            Some("sources/inside.txt")
        );
        for source in &exported.sources[1..] {
            assert!(
                source.file_path.is_none(),
                "host/traversal/missing path leaked into export: {:?}",
                source.file_path
            );
        }
        let serialized = serde_json::to_string(&exported).unwrap();
        assert!(!serialized.contains("secret"));
        assert!(!serialized.contains(&root.to_string_lossy().to_string()));
        {
            let mut archive =
                zip::ZipArchive::new(std::io::Cursor::new(bundle.as_slice())).unwrap();
            let names: Vec<String> = archive.file_names().map(String::from).collect();
            assert!(names.iter().any(|name| name == "sources/files/inside.txt"));
            assert!(
                !names.iter().any(|name| name.contains("external") || name.contains("secret")),
                "unexpected archive entries: {names:?}"
            );
            let mut bundled = Vec::new();
            use std::io::Read;
            archive
                .by_name("sources/files/inside.txt")
                .unwrap()
                .read_to_end(&mut bundled)
                .unwrap();
            assert_eq!(bundled, b"inside bytes");
        }

        let imported = store_imported_notebook(&vault, exported, Some(&bundle)).unwrap();
        assert_ne!(imported.id, original.id);
        assert!(imported.sources[0].file_path.is_some());
        assert!(imported.sources[1..].iter().all(|source| source.file_path.is_none()));
        let imported_source = imported.sources[0].file_path.as_deref().unwrap();
        assert_eq!(std::fs::read(imported_source).unwrap(), b"inside bytes");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn failed_import_rolls_back_the_created_notebook() {
        let root = transfer_root("rollback");
        let vault = VaultStore::new(root.join("vault")).unwrap();
        let original = vault.create_notebook("原有笔记本").unwrap();
        let before = vault.list_notebooks().unwrap().len();

        let mut invalid = original.clone();
        invalid.id = "ignored".into();
        invalid.sessions.clear();
        invalid.sessions.push(kernel_vault::StudySession {
            id: "bad/session".into(),
            ..invalid_session_placeholder(&invalid)
        });
        assert!(store_imported_notebook(&vault, invalid, None).is_err());
        assert_eq!(vault.list_notebooks().unwrap().len(), before);

        // A malicious attachment path fails AFTER create_notebook and must roll back.
        let mut writer = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
        let options = zip::write::SimpleFileOptions::default();
        writer.start_file("attachments/files/../../escape.txt", options).unwrap();
        {
            use std::io::Write;
            writer.write_all(b"must not be written").unwrap();
        }
        let bad_zip = writer.finish().unwrap().into_inner();
        let err = store_imported_notebook(&vault, original.clone(), Some(&bad_zip)).unwrap_err();
        assert!(err.contains("不安全的文件路径"), "unexpected error: {err}");
        assert_eq!(
            vault.list_notebooks().unwrap().len(),
            before,
            "failed import left an orphan index entry"
        );
        let notebooks_dir = root.join("vault").join("notebooks");
        let dirs: Vec<_> = std::fs::read_dir(&notebooks_dir)
            .unwrap()
            .filter_map(Result::ok)
            .collect();
        assert_eq!(dirs.len(), 1, "failed import left an orphan workspace directory");
        assert!(dirs[0].file_name().to_string_lossy().contains(original.id.as_str()));
        assert!(!root.join("escape.txt").exists());
        assert!(!root.join("vault").join("escape.txt").exists());
        let _ = std::fs::remove_dir_all(&root);
    }

    fn invalid_session_placeholder(doc: &CanvasDocument) -> kernel_vault::StudySession {
        let _ = doc;
        kernel_vault::StudySession {
            id: "placeholder".into(),
            title: "占位".into(),
            teaching_mode: kernel_vault::TeachingMode::GeneralChat,
            active_stage: kernel_vault::StageKind::Canvas,
            messages: vec![],
            stage_data: None,
            view_state: None,
            updated_at: chrono::Utc::now(),
        }
    }

    #[test]
    fn zip_entry_count_has_no_import_cap() {
        let mut writer = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
        let options = zip::write::SimpleFileOptions::default();
        for index in 0..4097 {
            writer.start_file(format!("f{index}.txt"), options).unwrap();
        }
        let many = writer.finish().unwrap().into_inner();
        let err = notebook_document_from_zip(&many).unwrap_err();
        assert!(!err.contains("条目过多") && err.contains("缺少条目：manifest.json"), "unexpected error: {err}");
    }

    #[tokio::test]
    async fn disk_streamed_export_restores_true_mime_from_index_sidecar_and_keeps_owner() {
        let root = transfer_root("stream-mime");
        let vault = VaultStore::new(root.join("vault")).unwrap();
        let original = vault.create_notebook("流式音频").unwrap();
        let clip_source = root.join("clip-source.bin");
        let clip_bytes: Vec<u8> = (0..131_072).map(|i| (i % 251) as u8).collect();
        std::fs::write(&clip_source, &clip_bytes).unwrap();
        let clip = kernel_speech::CachedTtsFile {
            key: "streamed-key".into(),
            mime_type: "audio/x-custom-test".into(),
            path: clip_source,
            size_bytes: clip_bytes.len() as u64,
        };
        let zip_path = root.join("streamed.zip");
        let output = std::fs::File::create(&zip_path).unwrap();
        let output = write_notebook_export_zip(output, &original, &vault, &[clip]).unwrap();
        drop(output);
        // The archive is parsed and extracted from independent seekable File
        // handles; no helper in this path asks for whole-bundle bytes.
        let parsed = notebook_document_from_reader(std::fs::File::open(&zip_path).unwrap()).unwrap();
        let imported = store_imported_notebook_with(&vault, parsed, |workspace| {
            let mut archive = zip::ZipArchive::new(std::fs::File::open(&zip_path).unwrap()).unwrap();
            extract_bundle_files_from(&mut archive, workspace)
        }).unwrap();
        let voice_dir = vault.notebook_workspace_dir(&imported.id).join("voice");
        assert_eq!(std::fs::read(voice_dir.join("streamed-key.bin")).unwrap(), clip_bytes);
        assert_eq!(std::fs::read_to_string(voice_dir.join("streamed-key.mime")).unwrap(), "audio/x-custom-test");
        let speech = SpeechService::new(Arc::new(CredentialManager::new(root.join("auth"))), root.join("appdata"));
        assert_eq!(speech.restore_bundled_tts_cache(&voice_dir, &imported.id).unwrap(), 1);
        assert_eq!(std::fs::read_to_string(root.join("appdata/cache/speech/tts/streamed-key.mime")).unwrap(), "audio/x-custom-test");
        let restored = speech.cached_tts_files_for_notebook(&imported.id).await;
        assert_eq!(restored.len(), 1);
        assert_eq!(restored[0].mime_type, "audio/x-custom-test");
        assert_eq!(restored[0].size_bytes, clip_bytes.len() as u64);
        let reloaded = SpeechService::new(Arc::new(CredentialManager::new(root.join("auth"))), root.join("appdata"));
        assert_eq!(reloaded.cached_tts_files_for_notebook(&imported.id).await.len(), 1);
        std::fs::remove_dir_all(&voice_dir).unwrap();
        assert!(!voice_dir.exists());
        let _ = std::fs::remove_dir_all(&root);
    }

    fn collision_zip(entries: &[(&str, &[u8])]) -> Vec<u8> {
        use std::io::Write as _;
        let mut writer = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
        let options = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Stored);
        for (name, bytes) in entries {
            writer.start_file(*name, options).unwrap();
            writer.write_all(bytes).unwrap();
        }
        writer.finish().unwrap().into_inner()
    }

    #[test]
    fn duplicate_attachment_targets_fail_closed_without_overwriting_the_first_entry() {
        let root = transfer_root("duplicate-attachment");
        let workspace = root.join("workspace");
        let bytes = collision_zip(&[
            ("attachments/files/docs/note.txt", b"first attachment"),
            // A distinct raw ZIP name whose internal `.` component normalizes
            // to the same output path as the first attachment.
            ("attachments/files/docs/./note.txt", b"attacker replacement"),
        ]);
        let error = extract_bundle_files(&bytes, &workspace).unwrap_err();
        assert!(error.contains("重复或冲突的文件目标"), "{error}");
        assert_eq!(std::fs::read(workspace.join("docs/note.txt")).unwrap(), b"first attachment");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn flattened_voice_names_and_cross_kind_targets_cannot_silently_collide() {
        let root = transfer_root("duplicate-voice");
        let workspace = root.join("workspace");
        let nested_voice = collision_zip(&[
            ("audio/clips/shard-a/voice.wav", b"first clip"),
            ("audio/clips/shard-b/voice.wav", b"second clip"),
        ]);
        let error = extract_bundle_files(&nested_voice, &workspace).unwrap_err();
        assert!(error.contains("重复或冲突的文件目标"), "{error}");
        assert_eq!(std::fs::read(workspace.join("voice/voice.wav")).unwrap(), b"first clip");

        let other = root.join("cross-workspace");
        let cross_kind = collision_zip(&[
            ("attachments/files/voice/shared.wav", b"attachment bytes"),
            ("audio/clips/shared.wav", b"voice bytes"),
        ]);
        let error = extract_bundle_files(&cross_kind, &other).unwrap_err();
        assert!(error.contains("重复或冲突的文件目标"), "{error}");
        assert_eq!(std::fs::read(other.join("voice/shared.wav")).unwrap(), b"attachment bytes");

        let sources_cross = root.join("cross-sources");
        let cross_sources = collision_zip(&[
            ("sources/files/dup.txt", b"from sources"),
            ("attachments/files/sources/dup.txt", b"from attachments"),
        ]);
        let error = extract_bundle_files(&cross_sources, &sources_cross).unwrap_err();
        assert!(error.contains("重复或冲突的文件目标"), "{error}");
        assert_eq!(std::fs::read(sources_cross.join("sources/dup.txt")).unwrap(), b"from sources");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn audio_index_is_checked_and_uses_portable_names() {
        let root = transfer_root("audio-index");
        let index = br#"{"entries":[{"file":"audio/clips/K.flac","mimeType":"audio/flac"}]}"#;
        let zip = collision_zip(&[
            ("audio/index.json", index),
            (r"audio\clips\k.flac", b"clip"),
        ]);
        extract_bundle_files(&zip, &root).unwrap();
        assert_eq!(std::fs::read_to_string(root.join("voice/k.mime")).unwrap(), "audio/flac");
        assert_eq!(audio_extension("audio/opus"), "opus");
        assert!(should_store_uncompressed("clip.flac"));
        assert!(!should_store_uncompressed("workspace.json"));
        let duplicate = br#"{"entries":[{"file":"a.mp3","mimeType":"audio/mpeg"},{"file":"A.mp3","mimeType":"audio/ogg"}]}"#;
        for invalid in [duplicate.as_slice(), b"{".as_slice()] {
            let zip = collision_zip(&[("audio/index.json", invalid)]);
            assert!(extract_bundle_files(&zip, &root).is_err());
        }
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn case_only_and_voice_sidecar_collisions_are_rejected_before_overwrite() {
        let root = transfer_root("case-sidecar");
        let workspace = root.join("workspace");
        let case_only = collision_zip(&[
            ("attachments/files/Guide/Picture.txt", b"upper"),
            ("attachments/files/guide/picture.txt", b"lower"),
        ]);
        let error = extract_bundle_files(&case_only, &workspace).unwrap_err();
        assert!(error.contains("重复或冲突的文件目标"), "{error}");
        assert_eq!(std::fs::read(workspace.join("Guide/Picture.txt")).unwrap(), b"upper");

        let sidecar_workspace = root.join("sidecar-workspace");
        let index = br#"{"entries":[{"file":"audio/clips/same-key.wav","mimeType":"audio/wav"},{"file":"audio/clips/same-key.mp3","mimeType":"audio/mpeg"}]}"#;
        let sidecar_collision = collision_zip(&[
            ("audio/index.json", index),
            ("audio/clips/same-key.wav", b"wav bytes"),
            ("audio/clips/same-key.mp3", b"mp3 bytes"),
        ]);
        let error = extract_bundle_files(&sidecar_collision, &sidecar_workspace).unwrap_err();
        assert!(error.contains("冲突的配音 MIME 元数据目标"), "{error}");
        assert_eq!(std::fs::read(sidecar_workspace.join("voice/same-key.wav")).unwrap(), b"wav bytes");
        assert_eq!(
            std::fs::read_to_string(sidecar_workspace.join("voice/same-key.mime")).unwrap(),
            "audio/wav",
            "the colliding second entry must not overwrite the first clip's MIME sidecar"
        );
        let _ = std::fs::remove_dir_all(&root);
    }
