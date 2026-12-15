//! Prompt-side canvas context assembly and user-message construction for a turn.

use super::*;
use kernel_llm::types::Message;
use kernel_prompt::{PromptAssembler, RuntimeContextSection};
use kernel_vault::{CanvasDocument, TeachingMode};
use std::path::PathBuf;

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
        assembler.set_context(RuntimeContextSection {
            name: "canvas:state".into(),
            order: 100,
            text: format!(
                "当前笔记本：《{}》 (rev={}) | 当前舞台模式：{:?}\n{}\n首页进度模块数：{} | 重点课程数：{} | 画布卡片数：{} | 已提交 Step 数：{} | 框选标签数：{}\n卡片目录：{}{}{}{}",
                doc_snapshot.title,
                doc_snapshot.revision,
                active_teaching_mode,
                policy_ctx,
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
