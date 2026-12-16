//! Read-only study-material and stage inspection tools.

use super::{DispatchOutput, StudyToolContext, ToolError};
use crate::args::req_str;
use crate::read_tools;
use kernel_skills::SkillRegistry;
use serde_json::Value;
use std::path::{Path, PathBuf};

/// Imported notebook sources carry untrusted `file_path` values. Only open a
/// path that canonicalizes to an existing regular file inside the active
/// notebook workspace (`ctx.workspace_root`); otherwise callers fall back to the
/// embedded text content / report that the file is unavailable.
pub(super) fn confined_study_path(workspace_root: &Path, raw_path: &str) -> Option<PathBuf> {
    if raw_path.trim().is_empty() {
        return None;
    }
    let root = workspace_root.canonicalize().ok()?;
    let raw = Path::new(raw_path);
    let candidate = if raw.is_absolute() {
        raw.to_path_buf()
    } else {
        root.join(raw)
    };
    let resolved = candidate.canonicalize().ok()?;
    if resolved.starts_with(&root) && resolved.is_file() {
        Some(resolved)
    } else {
        None
    }
}

pub(super) async fn skill(
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    let skill_name = req_str(args, "name")?;
    let reg = ctx.skills.read().await;
    let loaded = reg
        .load(&skill_name, true)
        .map_err(|e| ToolError::ExecutionFailed(e.to_string()))?;
    Ok(DispatchOutput::step(
        SkillRegistry::render_skill_content(&loaded),
        None,
    ))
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
            "未找到匹配的学习资料 `{query}`"
        )));
    };

    let safe_path = src
        .file_path
        .as_deref()
        .and_then(|fp| confined_study_path(&ctx.workspace_root, fp));
    let full_text = match safe_path.as_deref() {
        Some(path) if src.kind == "note" || src.kind == "code" => {
            std::fs::read_to_string(path).unwrap_or_else(|_| src.content.clone())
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
    let ann_path = ctx
        .workspace_root
        .join("annotations")
        .join(format!("{}.json", src.id));
    if let Ok(raw) = std::fs::read_to_string(&ann_path) {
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

    let pdf_hint = if src.kind == "pdf" {
        "\n\n【PDF 视觉阅读提示】此资料为 PDF，纯文本可能丢失公式、图表或扫描页内容；请立即调用 `read_pdf_pages(sourceId, pages=[1, 2])` 获取高清页面截图直接识图精读！"
    } else {
        ""
    };

    Ok(DispatchOutput::step(
        format!(
            "文件：《{}》 (id={}, 类型={}, 总行数={}, 显示第 {}~{} 行){}\n\n{}{}{}",
            src.title,
            src.id,
            src.kind,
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
    if confined_study_path(&ctx.workspace_root, fp).is_none() {
        return Err(ToolError::ExecutionFailed(format!(
            "PDF 文件不存在于本地 Vault：`{fp}`"
        )));
    }
    let page_list = pages
        .iter()
        .map(|p| format!("P{p}"))
        .collect::<Vec<_>>()
        .join(", ");
    Ok(DispatchOutput::step(
        format!(
            "已请求渲染 PDF「{}」(`{}`) 的 {} 高清页面截图，系统将紧接着以视觉图片消息注入供你直接识图精读。",
            src.title, src.id, page_list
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
}
