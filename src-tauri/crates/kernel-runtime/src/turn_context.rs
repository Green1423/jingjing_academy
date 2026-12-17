//! Prompt-side canvas context assembly and user-message construction for a turn.

use super::*;
use kernel_llm::types::Message;
use kernel_prompt::{PromptAssembler, RuntimeContextSection};
use kernel_vault::{CanvasDocument, TeachingMode};
use std::path::PathBuf;

fn count_mindmap_nodes(node: &kernel_vault::MindmapNode) -> usize {
    1 + node.children.iter().map(count_mindmap_nodes).sum::<usize>()
}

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
        let overview_hint = if doc_snapshot.topics.is_empty() || doc_snapshot.focus_lessons.is_empty() {
            "\n注意：当前笔记本首页进度模块或重点课程尚未编写，请在当前初始会话中主动调用 `notebook_update_overview` 规划并写入首页进度与重点课程。"
        } else {
            ""
        };
        let slide_summary = if active_teaching_mode == TeachingMode::SlideStep
            || doc_snapshot.slide_deck.frames.len() > 1
        {
            let pages = doc_snapshot
                .slide_deck
                .frames
                .iter()
                .enumerate()
                .map(|(i, f)| {
                    let bids = f
                        .blocks
                        .iter()
                        .map(|b| b.id.as_str())
                        .collect::<Vec<_>>()
                        .join(",");
                    format!("P{}:`{}`({})[{}]", i + 1, f.id, f.title, bids)
                })
                .collect::<Vec<_>>()
                .join(" | ");
            format!("\nPPT 目录（{}，共 {} 页）：{}", doc_snapshot.slide_deck.title, doc_snapshot.slide_deck.frames.len(), pages)
        } else {
            String::new()
        };
        let workspace_root = self.vault.notebook_workspace_dir(&doc_snapshot.id);
        let active_preset = self.approval_gate.preset().await;
        let policy_ctx = active_preset.render_policy_context(&workspace_root);
        let sources_summary = if doc_snapshot.sources.is_empty() {
            String::new()
        } else {
            let list = doc_snapshot
                .sources
                .iter()
                .map(|s| {
                    let sz = s
                        .size_bytes
                        .map(|b| format!(", {}B", b))
                        .unwrap_or_default();
                    format!("`{}`({}, {}{})", s.id, s.title, s.kind, sz)
                })
                .collect::<Vec<_>>()
                .join(", ");
            format!("\n已附加学习资料（可用 read_study_file 读取全文）：{list}")
        };
        let mindmap_nodes = count_mindmap_nodes(&doc_snapshot.mindmap.root);
        let math_objects = doc_snapshot
            .math_board
            .as_ref()
            .and_then(|board| board.get("objects"))
            .and_then(|objects| objects.as_array())
            .map(|objects| objects.len())
            .unwrap_or(0);
        let flashcards = doc_snapshot
            .flashcard_deck
            .as_ref()
            .map(|deck| deck.cards.len())
            .unwrap_or(0);
        let mut session_files = format!(
            "当前会话文件：画布（{} 张卡片）、思维导图（{} 个节点）、数学画板（{} 个对象）、Slide（{} 页）、知识小卡（{} 张）、Markdown 笔记（{} 个）。这些文件共享本会话对话，且同类型可有多份文件；具体文件 id 见下方目录，切换后只用新文件的读写工具，不要混用旧文件的 Step/卡片状态。",
            doc_snapshot.cards.len(),
            mindmap_nodes,
            math_objects,
            doc_snapshot.slide_deck.frames.len(),
            flashcards,
            doc_snapshot.notes.len(),
        );
        if let Some(active_session) = doc_snapshot
            .sessions
            .iter()
            .find(|s| Some(s.id.as_str()) == doc_snapshot.active_session_id.as_deref())
        {
            let active_key = active_session.active_stage.step_history_key().unwrap_or("none");
            let mut file_lines: Vec<String> = Vec::new();
            for kind in [
                kernel_vault::StageKind::Canvas,
                kernel_vault::StageKind::Mindmap,
                kernel_vault::StageKind::Math,
                kernel_vault::StageKind::Slide,
                kernel_vault::StageKind::Flashcard,
            ] {
                let key = kind.step_history_key().unwrap_or("none");
                if let Some(id) = doc_snapshot
                    .stage_file_active_ids
                    .as_ref()
                    .and_then(|ids| ids.get(key))
                {
                    let name = doc_snapshot
                        .stage_file_active_names
                        .as_ref()
                        .and_then(|names| names.get(key))
                        .cloned()
                        .unwrap_or_else(|| format!("{key} 文件"));
                    file_lines.push(format!(
                        "- fileId=`{id}` | {key} | {name} | {}",
                        if key == active_key { "当前活动文件" } else { "未打开的同类当前文件" }
                    ));
                }
            }
            for file in doc_snapshot.stage_files.iter().flatten() {
                let key = file.kind.step_history_key().unwrap_or("none");
                if key == "none" || key == "exam" || key == "note" {
                    continue;
                }
                file_lines.push(format!(
                    "- fileId=`{}` | {key} | {} | 同会话归档文件（可切换编辑，内容与 Step 独立保存）",
                    file.id, file.file_name
                ));
            }
            if !file_lines.is_empty() {
                session_files.push_str(
                    "\n当前会话文件目录（同类型可有多份文件；下列 id 是选择文件的唯一依据）：\n",
                );
                session_files.push_str(&file_lines.join("\n"));
                session_files.push_str(&format!(
                    "\n当前活动舞台是 `{active_key}`。若用户要求编辑同类型的另一份文件：先调用 study_file_select(fileId=\"目录里的 id\")，成功后后续该类读写工具自动作用于新文件，不要混用旧文件的卡片/节点/对象 id。若要编辑其他类型文件：先 open_teaching_stage(stage=\"canvas|mindmap|math|slide|flashcard\") 进入该舞台的当前文件，再用 study_file_select 选目录中的具体 id。Markdown 笔记已有多个文件时，在 markdown_note_upsert 里用 noteId 指定。切换只归档当前文件，不会删除或合并任何文件。"
                ));
            }
            if !doc_snapshot.notes.is_empty() {
                let notes = doc_snapshot
                    .notes
                    .iter()
                    .map(|note| format!("`{}` → {}", note.id, note.file_name))
                    .collect::<Vec<_>>()
                    .join("；");
                session_files.push_str(&format!("\nMarkdown 笔记文件（编辑用 noteId）：{notes}"));
            }
        }
        if active_teaching_mode == TeachingMode::MindmapStep {
            let missing = uncovered_mindmap_leaves(doc_snapshot);
            if !missing.is_empty() {
                session_files.push_str(&format!(
                    "\n思维导图 Step 覆盖率提醒：以下叶节点（{} 个）尚未被任何已提交 Step 选为焦点，可能漏讲：{}。若要补讲，选其中一个调用 stage_point_and_say(targetCardId=\"该节点 id\", bubble=...) 再 commit_step；不要为补讲重复新增节点，也不要把它们当成已经正式讲过。新节点每个 Step 只能新增并讲 1 个。",
                    missing.len(),
                    missing.join("、"),
                ));
            }
        }
        assembler.set_context(RuntimeContextSection {
            name: "canvas:state".into(),
            order: 100,
            text: format!(
                "当前笔记本：《{}》 (rev={}) | 当前舞台模式：{:?}\n{}\n{}\n首页进度模块数：{} | 重点课程数：{} | 画布卡片数：{} | 已提交 Step 数：{} | 框选标签数：{}\n卡片目录：{}{}{}{}",
                doc_snapshot.title,
                doc_snapshot.revision,
                active_teaching_mode,
                policy_ctx,
                session_files,
                doc_snapshot.topics.len(),
                doc_snapshot.focus_lessons.len(),
                doc_snapshot.cards.len(),
                doc_snapshot.steps.len(),
                doc_snapshot.pin_tags.len(),
                doc_snapshot
                    .cards
                    .iter()
                    .map(|c| format!("`{}`({})", c.id, c.title))
                    .collect::<Vec<_>>()
                    .join(", "),
                slide_summary,
                sources_summary,
                overview_hint
            ),
        });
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
