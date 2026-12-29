//! Read-only study-material and stage inspection tools.

use super::{DispatchOutput, StudyToolContext, ToolError};
use crate::args::req_str;
use crate::read_tools;
use kernel_skills::SkillRegistry;
use kernel_vault::paths::confine_existing_file;
use serde_json::Value;
use std::path::{Path, PathBuf};

/// Read a regular UTF-8 file only when it fits within the tool's byte budget.
/// Metadata is checked before allocation so oversized imported logs cannot
/// exhaust the app process just by being opened.
fn read_bounded_utf8(path: &Path, max_bytes: u64) -> Option<String> {
    let meta = std::fs::metadata(path).ok()?;
    if !meta.is_file() || meta.len() > max_bytes {
        return None;
    }
    std::fs::read_to_string(path).ok()
}

/// Imported notebook sources carry untrusted `file_path` values. Only open a
/// path that canonicalizes to an existing regular file inside the active
/// notebook workspace (`ctx.workspace_root`); otherwise callers fall back to the
/// embedded text content / report that the file is unavailable.
pub(super) fn confined_study_path(workspace_root: &Path, raw_path: &str) -> Option<PathBuf> {
    let root = workspace_root.canonicalize().ok()?;
    confine_existing_file(&root, raw_path)
}

fn required_stage_for_skill(skill_name: &str) -> Option<(kernel_vault::StageKind, &'static str)> {
    use kernel_vault::StageKind;
    match skill_name {
        "teach-canvas-step" | "teach-socratic-drill" | "teach-paper-reading" => {
            Some((StageKind::Canvas, "canvas"))
        }
        "teach-mindmap-step" => Some((StageKind::Mindmap, "mindmap")),
        "teach-slide-step" => Some((StageKind::Slide, "slide")),
        "teach-math-step" => Some((StageKind::Math, "math")),
        "teach-flashcard-mode" => Some((StageKind::Flashcard, "flashcard")),
        _ => None,
    }
}

pub(super) async fn skill(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let skill_name = req_str(args, "name")?;
    let mut rendered = {
        let reg = ctx.skills.read().await;
        let loaded = reg
            .load(&skill_name, true)
            .map_err(|e| ToolError::ExecutionFailed(e.to_string()))?;
        SkillRegistry::render_skill_content(&loaded)
    };
    if let Some((required_stage, stage_str)) = required_stage_for_skill(&skill_name) {
        let active_stage = {
            let doc = ctx.document.read().await;
            doc.active_session_id
                .as_deref()
                .and_then(|sid| doc.sessions.iter().find(|s| s.id == sid))
                .map(|s| s.active_stage)
                .unwrap_or(kernel_vault::StageKind::None)
        };
        if active_stage != required_stage {
            rendered.push_str(&format!(
                "\n\n【舞台工具按需解锁】当前会话尚未进入 `{stage_str}` 舞台，因此上述舞台写入/Step 工具暂未出现在当前工具列表中；请直接调用 `open_teaching_stage(stage=\"{stage_str}\", ...)`，调用后系统会在本回合下一步自动解锁该舞台的全部写入工具并继续执行。"
            ));
        }
    }
    Ok(DispatchOutput::step(rendered, None))
}

pub(super) async fn read_study_file(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let query = req_str(args, "sourceId")?;
    let offset_line = args
        .get("offsetLine")
        .and_then(|v| v.as_u64())
        .unwrap_or(1)
        .max(1) as usize;
    let limit_lines = args
        .get("limitLines")
        .and_then(|v| v.as_u64())
        .unwrap_or(200)
        .clamp(10, 600) as usize;

    let doc = ctx.document.read().await;
    let q_lower = query.to_ascii_lowercase();
    let exact = doc.sources.iter().find(|s| s.id == query).cloned();
    let partial: Vec<_> = doc
        .sources
        .iter()
        .filter(|s| {
            s.title.to_ascii_lowercase().contains(&q_lower)
                || s.file_path
                    .as_deref()
                    .map(|p| p.to_ascii_lowercase().contains(&q_lower))
                    .unwrap_or(false)
        })
        .cloned()
        .collect();
    drop(doc);
    let found = if let Some(exact) = exact {
        Some(exact)
    } else if partial.len() > 1 {
        let names = partial
            .iter()
            .take(5)
            .map(|s| format!("{}（{}）", s.title, s.id))
            .collect::<Vec<_>>()
            .join("、");
        return Err(ToolError::ExecutionFailed(format!(
            "资料名称匹配到 {} 份：{names}。请用更完整的名称或直接传 sourceId。",
            partial.len()
        )));
    } else {
        partial.into_iter().next()
    };

    let Some(src) = found else {
        return Err(ToolError::ExecutionFailed(format!(
            "未找到匹配的学习资料 `{query}`"
        )));
    };

    let safe_path = src
        .file_path
        .as_deref()
        .and_then(|fp| confined_study_path(&ctx.workspace_root, fp));
    let full_text = match safe_path.as_deref() {
        Some(path) if src.kind == "note" || src.kind == "code" => {
            read_bounded_utf8(path, 8 * 1024 * 1024).unwrap_or_else(|| src.content.clone())
        }
        _ => src.content.clone(),
    };

    let lines: Vec<&str> = full_text.lines().collect();
    let total = lines.len();
    let start = (offset_line - 1).min(total);
    let end = (start + limit_lines).min(total);
    let slice = lines[start..end]
        .iter()
        .enumerate()
        .map(|(i, l)| format!("{:>4} | {}", start + i + 1, l))
        .collect::<Vec<_>>()
        .join("\n");

    let mut ann_section = String::new();
    // Source IDs come from imported documents and are untrusted. Only use a
    // single ordinary filename component for the annotation lookup.
    if let Some(raw) = read_tools::read_safe_annotation_source(&ctx.workspace_root, &src.id) {
        if let Ok(v) = serde_json::from_str::<Value>(&raw) {
            let mut lines_ann = Vec::new();
            if let Some(hls) = v.get("highlights").and_then(|a| a.as_array()) {
                for h in hls {
                    if let Some(q) = h.get("quote").and_then(|x| x.as_str()) {
                        let note = h.get("note").and_then(|x| x.as_str()).unwrap_or("");
                        lines_ann.push(format!("- [高亮] {q}{}", if note.is_empty() { String::new() } else { format!("（批注：{note}）") }));
                    }
                }
            }
            if let Some(notes) = v.get("notes").and_then(|a| a.as_array()) {
                for n in notes {
                    if let Some(txt) = n.get("content").and_then(|x| x.as_str()) {
                        lines_ann.push(format!("- [批注] {txt}"));
                    }
                }
            }
            if !lines_ann.is_empty() {
                ann_section = format!("\n\n--- 用户在这份资料上的高亮与批注 ---\n{}", lines_ann.join("\n"));
            }
        }
    }

    let is_pdf = src.kind == "pdf"
        || src
            .mime_type
            .as_deref()
            .is_some_and(|m| m.eq_ignore_ascii_case("application/pdf"))
        || safe_path
            .as_deref()
            .and_then(|p| p.extension())
            .and_then(|e| e.to_str())
            .is_some_and(|e| e.eq_ignore_ascii_case("pdf"));
    let pdf_total_pages = if is_pdf {
        match safe_path.clone() {
            Some(path) => tokio::task::spawn_blocking(move || kernel_vault::pdf_page_count(&path))
                .await
                .ok()
                .flatten(),
            None => None,
        }
    } else {
        None
    };

    let pdf_pages_meta = pdf_total_pages
        .map(|pages| format!(", 总页数={pages}"))
        .unwrap_or_default();

    let pdf_hint = if is_pdf {
        match pdf_total_pages {
            Some(pages) => format!(
                "\n\n【PDF 视觉阅读提示】此资料为 PDF（共 {pages} 页，有效页码 1~{pages}），纯文本可能丢失公式、图表或扫描页内容；请立即调用 `read_pdf_pages(sourceId, pages=[1, 2])` 获取高清页面截图直接识图精读！"
            ),
            None => "\n\n【PDF 视觉阅读提示】此资料为 PDF，纯文本可能丢失公式、图表或扫描页内容；请立即调用 `read_pdf_pages(sourceId, pages=[1, 2])` 获取高清页面截图直接识图精读！".to_string(),
        }
    } else {
        String::new()
    };

    Ok(DispatchOutput::step(
        format!(
            "文件：《{}》 (id={}, 类型={}{}, 总行数={}, 显示第 {}~{} 行){}\n\n{}{}{}",
            src.title,
            src.id,
            src.kind,
            pdf_pages_meta,
            total,
            start + 1,
            end,
            safe_path
                .as_deref()
                .map(|p| format!("\n本地路径：{}", p.display()))
                .unwrap_or_default(),
            slice,
            ann_section,
            pdf_hint
        ),
        None,
    ))
}

pub(super) async fn read_pdf_pages(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let query = req_str(args, "sourceId")?;
    let mut pages: Vec<usize> = args
        .get("pages")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|x| x.as_u64().map(|n| n.max(1) as usize))
                .take(4)
                .collect()
        })
        .unwrap_or_default();
    if pages.is_empty() {
        pages.push(1);
    }

    let doc = ctx.document.read().await;
    let q_lower = query.to_ascii_lowercase();
    let found = doc
        .sources
        .iter()
        .find(|s| {
            s.id == query
                || s.title.to_ascii_lowercase().contains(&q_lower)
                || s.file_path
                    .as_deref()
                    .map(|p| p.to_ascii_lowercase().contains(&q_lower))
                    .unwrap_or(false)
        })
        .cloned();
    drop(doc);

    let Some(src) = found else {
        return Err(ToolError::ExecutionFailed(format!(
            "未找到匹配的 PDF 学习资料 `{query}`"
        )));
    };
    let Some(ref fp) = src.file_path else {
        return Err(ToolError::ExecutionFailed(format!(
            "学习资料「{}」没有本地 PDF 文件路径，无法截图读取。",
            src.title
        )));
    };
    let Some(safe_pdf_path) = confined_study_path(&ctx.workspace_root, fp) else {
        return Err(ToolError::ExecutionFailed(format!(
            "PDF 文件不存在于本地 Vault：`{fp}`"
        )));
    };
    let total_pages = tokio::task::spawn_blocking(move || kernel_vault::pdf_page_count(&safe_pdf_path))
        .await
        .ok()
        .flatten();
    let page_list = pages
        .iter()
        .map(|p| format!("P{p}"))
        .collect::<Vec<_>>()
        .join(", ");
    let total_note = total_pages
        .map(|n| format!("（共 {n} 页）"))
        .unwrap_or_default();
    Ok(DispatchOutput::step(
        format!(
            "已请求渲染 PDF「{}」(`{}`){} 的 {} 高清页面截图，系统将紧接着以视觉图片消息注入供你直接识图精读。",
            src.title, src.id, total_note, page_list
        ),
        None,
    ))
}

pub(super) async fn stage_read_canvas(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let doc = ctx.document.read().await;
    Ok(DispatchOutput::step(
        read_tools::execute_stage_read_canvas(&doc, args),
        None,
    ))
}

pub(super) async fn stage_read_mindmap(
    _args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let doc = ctx.document.read().await;
    Ok(DispatchOutput::step(
        read_tools::execute_stage_read_mindmap(&doc),
        None,
    ))
}

pub(super) async fn stage_read_slides(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let doc = ctx.document.read().await;
    Ok(DispatchOutput::step(
        read_tools::execute_stage_read_slides(&doc, args),
        None,
    ))
}

pub(super) async fn stage_read_exam(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let doc = ctx.document.read().await;
    Ok(DispatchOutput::step(
        read_tools::execute_stage_read_exam(&doc, args),
        None,
    ))
}

pub(super) async fn stage_read_flashcards(
    _args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let doc = ctx.document.read().await;
    Ok(DispatchOutput::step(
        read_tools::execute_stage_read_flashcards(&doc),
        None,
    ))
}

pub(super) async fn notebook_read_state(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let doc = ctx.document.read().await;
    Ok(DispatchOutput::step(
        read_tools::execute_notebook_read_state(&doc, &ctx.workspace_root, args),
        None,
    ))
}

#[cfg(test)]
mod tests {
    use super::confined_study_path;

    #[test]
    fn confined_study_path_rejects_host_files_and_traversal() {
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!(
            "jj-tools-confine-{}-{stamp}",
            std::process::id()
        ));
        let workspace = root.join("notebooks").join("nb-test");
        std::fs::create_dir_all(workspace.join("sources")).unwrap();
        let inside = workspace.join("sources").join("note.txt");
        std::fs::write(&inside, "inside").unwrap();
        let outside = root.join("secret.txt");
        std::fs::write(&outside, "secret").unwrap();

        assert!(confined_study_path(&workspace, inside.to_string_lossy().as_ref()).is_some());
        assert!(confined_study_path(&workspace, "sources/note.txt").is_some());
        assert!(confined_study_path(&workspace, outside.to_string_lossy().as_ref()).is_none());
        assert!(confined_study_path(&workspace, "../../secret.txt").is_none());
        assert!(confined_study_path(&workspace, "sources/../../../secret.txt").is_none());
        assert!(confined_study_path(&workspace, "").is_none());
        assert!(confined_study_path(&workspace, "sources/missing.txt").is_none());

        let _ = std::fs::remove_dir_all(&root);
    }

    #[tokio::test]
    async fn read_study_file_includes_total_pages_for_pdf_and_omits_for_text() {
        use chrono::Utc;
        use kernel_vault::NotebookSource;
        use serde_json::json;
        use std::io::Write;

        let tmp = std::env::temp_dir().join(format!(
            "jj-read-study-pdf-{}",
            uuid::Uuid::new_v4().simple()
        ));
        let ctx = crate::test_ctx(&tmp, false);
        let sources_dir = ctx.workspace_root.join("sources");
        std::fs::create_dir_all(&sources_dir).unwrap();

        // Build a valid 23-page PDF in the confined workspace.
        let mut pdf = Vec::new();
        pdf.extend_from_slice(b"%PDF-1.4\n");
        let o1 = pdf.len();
        pdf.extend_from_slice(b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
        let o2 = pdf.len();
        pdf.extend_from_slice(b"2 0 obj\n<< /Type /Pages /Count 23 >>\nendobj\n");
        let xref = pdf.len();
        writeln!(
            &mut pdf,
            "xref\n0 3\n0000000000 65535 f \n{o1:010} 00000 n \n{o2:010} 00000 n \ntrailer\n<< /Size 3 /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF"
        )
        .unwrap();
        let pdf_path = sources_dir.join("textbook.pdf");
        std::fs::write(&pdf_path, &pdf).unwrap();

        let txt_path = sources_dir.join("notes.txt");
        std::fs::write(&txt_path, "line 1\nline 2\n").unwrap();

        {
            let mut doc = ctx.document.write().await;
            doc.sources.push(NotebookSource {
                id: "src-pdf".into(),
                title: "工科数学分析基础 上册.pdf".into(),
                kind: "pdf".into(),
                content: "[PDF 资料]".into(),
                file_path: Some(pdf_path.to_string_lossy().into_owned()),
                size_bytes: Some(pdf.len() as u64),
                mime_type: Some("application/pdf".into()),
                added_at: Utc::now(),
            });
            doc.sources.push(NotebookSource {
                id: "src-txt".into(),
                title: "notes.txt".into(),
                kind: "note".into(),
                content: "line 1\nline 2".into(),
                file_path: Some(txt_path.to_string_lossy().into_owned()),
                size_bytes: Some(14),
                mime_type: Some("text/plain".into()),
                added_at: Utc::now(),
            });
        }

        let pdf_out = super::read_study_file(&json!({ "sourceId": "src-pdf" }), &ctx)
            .await
            .unwrap();
        assert!(pdf_out.content.contains("总页数=23"), "got: {}", pdf_out.content);
        assert!(pdf_out.content.contains("共 23 页"), "got: {}", pdf_out.content);
        assert!(pdf_out.content.contains("有效页码 1~23"), "got: {}", pdf_out.content);

        let pages_out = super::read_pdf_pages(&json!({ "sourceId": "src-pdf", "pages": [1, 2] }), &ctx)
            .await
            .unwrap();
        assert!(pages_out.content.contains("共 23 页"), "got: {}", pages_out.content);

        let txt_out = super::read_study_file(&json!({ "sourceId": "src-txt" }), &ctx)
            .await
            .unwrap();
        assert!(!txt_out.content.contains("总页数="), "got: {}", txt_out.content);

        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[tokio::test]
    async fn loading_stage_skill_before_opening_stage_appends_unlock_hint() {
        use chrono::Utc;
        use kernel_vault::{StageKind, StudySession, TeachingMode, VaultStore};
        use serde_json::json;

        let tmp = std::env::temp_dir().join(format!(
            "jj-skill-unlock-hint-{}",
            uuid::Uuid::new_v4().simple()
        ));
        let vault = VaultStore::new(tmp.clone()).unwrap();
        let mut doc = vault.create_notebook("幻灯片解锁提示").unwrap();
        doc.sessions.push(StudySession {
            id: "sess-1".into(),
            title: "新课堂".into(),
            teaching_mode: TeachingMode::GeneralChat,
            active_stage: StageKind::None,
            messages: vec![],
            stage_data: None,
            view_state: None,
            updated_at: Utc::now(),
        });
        doc.active_session_id = Some("sess-1".into());
        let ctx = crate::test_ctx(&tmp, false);
        *ctx.document.write().await = doc;
        *ctx.skills.write().await = kernel_skills::SkillRegistry::new(
            None,
            vec![],
            Some(vault.bundled_skills_dir()),
        );

        // Before opening slide stage: appends explicit unlock hint.
        let before = super::skill(&json!({ "name": "teach-slide-step" }), &ctx)
            .await
            .unwrap();
        assert!(before.content.contains("【舞台工具按需解锁】"), "got: {}", before.content);
        assert!(before.content.contains(r#"open_teaching_stage(stage="slide""#), "got: {}", before.content);

        // After entering slide stage: no redundant hint.
        ctx.document.write().await.sessions[0].active_stage = StageKind::Slide;
        let after = super::skill(&json!({ "name": "teach-slide-step" }), &ctx)
            .await
            .unwrap();
        assert!(!after.content.contains("【舞台工具按需解锁】"), "got: {}", after.content);

        let _ = std::fs::remove_dir_all(&tmp);
    }
}
