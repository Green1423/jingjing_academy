use crate::{AcademyRuntime, RuntimeEvent};
use kernel_llm::types::{ContentBlock, Message, MessageRole};
use kernel_tools::VisualInspectRequest;
use kernel_vault::CanvasDocument;
use std::collections::{HashMap, HashSet};
use std::time::Duration;
use tokio::sync::mpsc;
use uuid::Uuid;

impl AcademyRuntime {
    /// After Slide or Mindmap tool calls complete in a sub-step, requests a rendered PNG
    /// + exact layout diagnostics from the frontend and constructs multimodal user messages
    /// so the model can visually inspect its own output and immediately self-correct clipping/overlaps.
    pub(crate) async fn collect_visual_feedback_messages(
        &self,
        executed_calls: &[(String, String)],
        turn_doc: &CanvasDocument,
        inspect_counts: &mut HashMap<String, u8>,
        tx: &mpsc::Sender<RuntimeEvent>,
    ) -> Vec<Message> {
        let mut target_frame_indices: Vec<usize> = Vec::new();
        let mut seen_frames: HashSet<usize> = HashSet::new();
        let mut inspect_mindmap = false;
        let mut pdf_requests: Vec<(String, Vec<usize>)> = Vec::new();

        for (tc_name, tc_args) in executed_calls {
            match tc_name.as_str() {
                "read_pdf_pages" => {
                    let v: serde_json::Value =
                        serde_json::from_str(tc_args).unwrap_or(serde_json::Value::Null);
                    if let Some(q) = v.get("sourceId").and_then(|x| x.as_str()) {
                        let mut pages: Vec<usize> = v
                            .get("pages")
                            .and_then(|x| x.as_array())
                            .map(|arr| {
                                arr.iter()
                                    .filter_map(|n| n.as_u64().map(|p| p.max(1) as usize))
                                    .take(4)
                                    .collect()
                            })
                            .unwrap_or_default();
                        if pages.is_empty() {
                            pages.push(1);
                        }
                        pdf_requests.push((q.to_string(), pages));
                    }
                }
                "slide_create_deck" => {
                    // Inspect up to 4 newly built slides per deck creation call
                    let limit = turn_doc.slide_deck.frames.len().min(4);
                    for idx in 0..limit {
                        if seen_frames.insert(idx) {
                            target_frame_indices.push(idx);
                        }
                    }
                }
                "slide_upsert_block" => {
                    let v: serde_json::Value =
                        serde_json::from_str(tc_args).unwrap_or(serde_json::Value::Null);
                    let idx = v
                        .get("frameId")
                        .and_then(|x| x.as_str())
                        .and_then(|fid| {
                            turn_doc
                                .slide_deck
                                .frames
                                .iter()
                                .position(|f| f.id == fid)
                        })
                        .or_else(|| {
                            v.get("frameIndex")
                                .and_then(|x| x.as_u64())
                                .map(|i| i as usize)
                        })
                        .unwrap_or_else(|| turn_doc.slide_deck.frames.len().saturating_sub(1));
                    if idx < turn_doc.slide_deck.frames.len() && seen_frames.insert(idx) {
                        target_frame_indices.push(idx);
                    }
                }
                "mindmap_upsert_node" => {
                    inspect_mindmap = true;
                }
                _ => {}
            }
        }

        let mut feedback_msgs: Vec<Message> = Vec::new();

        for idx in target_frame_indices {
            let Some(frame) = turn_doc.slide_deck.frames.get(idx) else {
                continue;
            };
            let key = format!("slide:{}", frame.id);
            let count = inspect_counts.entry(key).or_insert(0);
            // Allow up to 2 visual inspection passes per page per turn (prevents infinite loops)
            if *count >= 2 {
                continue;
            }
            *count += 1;

            let req_id = format!("vis-{}", &Uuid::new_v4().to_string()[..8]);
            let rx = self.visual_inspect_gate.register(&req_id).await;
            let req = VisualInspectRequest {
                request_id: req_id.clone(),
                stage: "slide".into(),
                frame_index: Some(idx),
                frame_id: Some(frame.id.clone()),
                frame_title: Some(frame.title.clone()),
                slide_frame: Some(frame.clone()),
                mindmap: None,
                notebook_id: Some(turn_doc.id.clone()),
                pdf_base64: None,
                page_number: None,
                source_title: None,
            };
            if tx
                .send(RuntimeEvent::VisualInspectRequired { request: req })
                .await
                .is_err()
            {
                break;
            }
            if let Some(res) = self
                .visual_inspect_gate
                .await_result(&req_id, rx, Duration::from_secs(6))
                .await
            {
                let prompt = format!(
                    "【系统视觉自检 · Slide P{}「{}」(`{}`)】\n{}\n\n请仔细查看附带的实际渲染图：\n\
                     1. 检查是否存在标题/正文/表格文字被裁切、字折叠看不全、滚动条截断、元素重叠或超出边界；\n\
                     2. 若发现任何问题（尤其是带红色溢出框/琥珀色重叠框的元素），请立即调用 `slide_upsert_block` 调大该块 `height`/`width`、下调 `fontScale`、调整 `y` 坐标或精简文案进行修正；\n\
                     3. 若渲染图清晰完整无裁切，无需重复修改，继续完成整套 Slide 的备课与每页讲稿（notes）；等用户明确点击「开始讲解」后再逐页讲解。",
                    idx + 1,
                    frame.title,
                    frame.id,
                    res.diagnostics
                );
                let mut msg = if res.image_base64.is_empty() {
                    Message::user_reminder("visual-inspect", prompt)
                } else {
                    Message::user_with_image(prompt, res.media_type, res.image_base64)
                };
                msg.source_kind = Some("visual-inspect".into());
                feedback_msgs.push(msg);
            }
        }

        if inspect_mindmap {
            let count = inspect_counts.entry("mindmap".into()).or_insert(0);
            if *count < 2 {
                *count += 1;
                let req_id = format!("vis-{}", &Uuid::new_v4().to_string()[..8]);
                let rx = self.visual_inspect_gate.register(&req_id).await;
                let req = VisualInspectRequest {
                    request_id: req_id.clone(),
                    stage: "mindmap".into(),
                    frame_index: None,
                    frame_id: None,
                    frame_title: Some(turn_doc.mindmap.title.clone()),
                    slide_frame: None,
                    mindmap: Some(turn_doc.mindmap.clone()),
                    notebook_id: Some(turn_doc.id.clone()),
                    pdf_base64: None,
                    page_number: None,
                    source_title: None,
                };
                if tx
                    .send(RuntimeEvent::VisualInspectRequired { request: req })
                    .await
                    .is_ok()
                {
                    if let Some(res) = self
                        .visual_inspect_gate
                        .await_result(&req_id, rx, Duration::from_secs(6))
                        .await
                    {
                        let prompt = format!(
                            "【系统视觉自检 · 思维导图「{}」】\n{}\n\n请查看附带的思维导图渲染图：检查是否存在节点文字过长导致排版失衡、节点重叠或层次不清晰；如有问题请调用 `mindmap_upsert_node` 精简文案或拆分子节点，确认无误后再继续讲解。",
                            turn_doc.mindmap.title, res.diagnostics
                        );
                        let mut msg = if res.image_base64.is_empty() {
                            Message::user_reminder("visual-inspect", prompt)
                        } else {
                            Message::user_with_image(prompt, res.media_type, res.image_base64)
                        };
                        msg.source_kind = Some("visual-inspect".into());
                        feedback_msgs.push(msg);
                    }
                }
            }
        }

        // PDF Page Screenshot Reading: render requested PDF pages via WebView pdfjs-dist and inject as images!
        for (query, pages) in pdf_requests {
            let q_lower = query.to_ascii_lowercase();
            let Some(src) = turn_doc.sources.iter().find(|s| {
                s.id == query
                    || s.title.to_ascii_lowercase().contains(&q_lower)
                    || s.file_path
                        .as_deref()
                        .map(|p| p.to_ascii_lowercase().contains(&q_lower))
                        .unwrap_or(false)
            }) else {
                continue;
            };
            let Some(ref fp) = src.file_path else {
                continue;
            };
            if !std::path::Path::new(fp).exists() {
                continue;
            }
            // Send lightweight (notebook_id, frame_id=source_id, page_number) instead of pushing
            // multi-megabyte PDF base64 repeatedly over the Tauri Channel IPC; the frontend loads
            // the PDF once via `load_study_material_view` and caches the parsed PDFDocumentProxy!
            for page_num in pages {
                let req_id = format!("pdfvis-{}", &Uuid::new_v4().to_string()[..8]);
                let rx = self.visual_inspect_gate.register(&req_id).await;
                let req = VisualInspectRequest {
                    request_id: req_id.clone(),
                    stage: "pdf-page".into(),
                    frame_index: None,
                    frame_id: Some(src.id.clone()),
                    frame_title: Some(format!("{} · 第 {} 页", src.title, page_num)),
                    slide_frame: None,
                    mindmap: None,
                    notebook_id: Some(turn_doc.id.clone()),
                    pdf_base64: None,
                    page_number: Some(page_num),
                    source_title: Some(src.title.clone()),
                };
                if tx
                    .send(RuntimeEvent::VisualInspectRequired { request: req })
                    .await
                    .is_err()
                {
                    break;
                }
                if let Some(res) = self
                    .visual_inspect_gate
                    .await_result(&req_id, rx, Duration::from_secs(30))
                    .await
                {
                    let prompt = format!(
                        "【PDF 高清页面截图 · 《{}》第 {} 页】\n{}\n\n请直接识图读取本页中的正文、数学公式、表格与图示。",
                        src.title, page_num, res.diagnostics
                    );
                    let mut msg = if res.image_base64.is_empty() {
                        Message::user_reminder("pdf-visual-read", prompt)
                    } else {
                        Message::user_with_image(prompt, res.media_type, res.image_base64)
                    };
                    msg.source_kind = Some("visual-inspect".into());
                    feedback_msgs.push(msg);
                }
            }
        }

        feedback_msgs
    }
}

/// Fallback sanitizer for text-only models that reject image content blocks:
/// strips `ContentBlock::Image` from user messages while keeping diagnostics/text intact.
pub(crate) fn strip_visual_inspect_images(messages: &mut [Message]) -> bool {
    let mut stripped = false;
    for msg in messages.iter_mut() {
        if msg.role == MessageRole::User {
            let is_visual_inspect = msg.source_kind.as_deref() == Some("visual-inspect");
            let before = msg.content.len();
            msg.content
                .retain(|b| !matches!(b, ContentBlock::Image { .. }));
            if msg.content.len() < before {
                stripped = true;
                if !is_visual_inspect {
                    msg.content.push(ContentBlock::Text {
                        text: "\n[系统提示：当前所选模型暂不支持直接识别图片输入。请向用户温和说明，建议在顶栏切换支持多模态视觉的模型后重试拍照转笔记，或先根据用户文字补充内容整理笔记。]".into(),
                    });
                }
            }
        }
    }
    stripped
}
