//! Prompt-side canvas context assembly and user-message construction for a turn.

use super::*;
use kernel_llm::types::Message;
use kernel_prompt::{PromptAssembler, RuntimeContextSection};
use kernel_vault::{CanvasDocument, TeachingMode};
use std::path::PathBuf;

fn uncovered_mindmap_leaves(doc: &CanvasDocument) -> Vec<String> {
    if doc.steps.is_empty() {
        return Vec::new();
    }
    let targets: std::collections::HashSet<&str> = doc
        .steps
        .iter()
        .filter_map(|step| step.focus.target_card_id.as_deref())
        .collect();
    fn walk(
        node: &kernel_vault::MindmapNode,
        is_root: bool,
        targets: &std::collections::HashSet<&str>,
        out: &mut Vec<String>,
    ) {
        let is_overview_hint = node.text.contains("导读");
        if !is_root
            && !is_overview_hint
            && node.children.is_empty()
            && !targets.contains(node.id.as_str())
        {
            out.push(format!("`{}`（{}）", node.id, node.text));
        }
        for child in &node.children {
            walk(child, false, targets, out);
        }
    }
    let mut out = Vec::new();
    walk(&doc.mindmap.root, true, &targets, &mut out);
    out
}

impl AcademyRuntime {
    /// Builds the `canvas:state` runtime context prompt for a turn and returns the
    /// notebook workspace root used by the tool context.
    pub(crate) async fn apply_canvas_context(
        &self,
        assembler: &mut PromptAssembler,
        doc_snapshot: &CanvasDocument,
        active_teaching_mode: TeachingMode,
    ) -> PathBuf {
        let workspace_root = self.vault.notebook_workspace_dir(&doc_snapshot.id);
        let active_preset = self.approval_gate.preset().await;
        let policy_ctx = active_preset.render_policy_context(&workspace_root);
        if !policy_ctx.trim().is_empty() {
            assembler.set_context(RuntimeContextSection {
                name: "workspace:policy".into(), order: 90, text: policy_ctx,
            });
        }
        // Keep only stable routing identifiers here. Object contents, counts and
        // step totals are already in the conversation/tool results (or fetched
        // on demand); repeating them after every Step defeats KV cache reuse.
        let mut state = format!("当前笔记本：《{}》 | 模式 {:?}。", doc_snapshot.title, active_teaching_mode);
        let mainline = kernel_tools::mainline_has_branches(doc_snapshot, doc_snapshot.active_session_id.as_deref());
        if let Some(active_session) = doc_snapshot.sessions.iter().find(|s| {
            Some(s.id.as_str()) == doc_snapshot.active_session_id.as_deref()
        }) {
            let active_key = active_session.active_stage.step_history_key().unwrap_or("none");
            let mut files = Vec::new();
            for kind in [
                kernel_vault::StageKind::Canvas, kernel_vault::StageKind::Mindmap,
                kernel_vault::StageKind::Math, kernel_vault::StageKind::Slide,
                kernel_vault::StageKind::Flashcard,
            ] {
                let key = kind.step_history_key().unwrap_or("none");
                let Some(id) = doc_snapshot.stage_file_active_ids.as_ref().and_then(|ids| ids.get(key)) else { continue };
                let name = doc_snapshot.stage_file_active_names.as_ref()
                    .and_then(|names| names.get(key)).cloned().unwrap_or_else(|| format!("{key} 文件"));
                files.push(format!("`{id}` {key}《{name}》{}", if key == active_key { "活动" } else { "未激活" }));
            }
            for file in doc_snapshot.stage_files.iter().flatten() {
                let key = file.kind.step_history_key().unwrap_or("none");
                if key == "none" || key == "exam" || key == "note" { continue; }
                files.push(format!("`{}` {key}《{}》归档", file.id, file.file_name));
            }
            if !files.is_empty() {
                state.push_str("
会话文件："); state.push_str(&files.join("；")); state.push('.');
            }
            if mainline {
                state.push_str("\n当前主线已有支线。禁止调用 skill、open_teaching_stage 或制作教学舞台内容。引导用户进入对应支线。新增教学任务即使只有一项也用 delegate_teaching_task 委派。");
                if kernel_tools::mainline_three_tier_file_lock(doc_snapshot, Some(&active_session.id)) {
                    state.push_str("当前为三层结构，主线文件只读。");
                }
            } else if !files.is_empty() {
                state.push_str("
教学文件：首份空白文件直接使用，同一主题续写原文件。同类型切换用 study_file_select(fileId=...)，跨类型先 open_teaching_stage。已有内容且主题不同，必须用 study_file_create(title=\"新主题\") 创建独立文件。当前内容用对应 stage_read_* 读取。交互实验室无需教学文件，新建用 lab_upsert，修改先 lab_read 再 lab_patch。");
            }
            if !doc_snapshot.notes.is_empty() {
                let notes = doc_snapshot.notes.iter().map(|n| format!("`{}`→{}", n.id, n.file_name)).collect::<Vec<_>>().join("；");
                state.push_str("
笔记（noteId）："); state.push_str(&notes); state.push('.');
            }
        }
        assembler.set_context(RuntimeContextSection { name: "session:files".into(), order: 100, text: state });
        if !mainline && active_teaching_mode == TeachingMode::MindmapStep {
            let missing = uncovered_mindmap_leaves(doc_snapshot);
            if !missing.is_empty() {
                assembler.set_context(RuntimeContextSection {
                    name: "mindmap:coverage".into(), order: 110,
                    text: format!("尚未被任何 Step 选为焦点的叶节点（可能漏讲，勿重复新增，可 stage_point_and_say 指向它后提交）：{}。", missing.join("、")),
                });
            }
        }
        workspace_root
    }
}

/// Normalizes optional image attachments (stripping any `data:` prefix and defaulting
/// blank media types to JPEG) and builds the user message for a teaching turn.
pub(crate) fn build_user_turn_message(
    user_prompt: &str,
    images: Option<Vec<TurnImageInput>>,
) -> Message {
    let attached_imgs: Vec<(String, String)> = images
        .unwrap_or_default()
        .into_iter()
        .filter_map(|img| {
            let raw = img.base64_data.trim();
            if raw.is_empty() {
                return None;
            }
            let cleaned = if let Some((_, b64)) = raw.split_once(";base64,") {
                b64.to_string()
            } else {
                raw.to_string()
            };
            let mime = if img.media_type.trim().is_empty() {
                "image/jpeg".to_string()
            } else {
                img.media_type
            };
            Some((mime, cleaned))
        })
        .collect();
    if attached_imgs.is_empty() {
        Message::user(user_prompt)
    } else {
        Message::user_with_images(user_prompt, attached_imgs)
    }
}
