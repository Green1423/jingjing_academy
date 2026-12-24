use crate::{AcademyRuntime, RuntimeEvent};
use kernel_llm::types::{ContentBlock, Message, MessageRole};
use kernel_tools::VisualInspectRequest;
use kernel_vault::CanvasDocument;
use std::collections::{HashMap, HashSet};
use std::time::Duration;
use tokio::sync::mpsc;
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

impl AcademyRuntime {
    /// After Slide, Mindmap or MathBoard tool calls complete in a sub-step, requests a
    /// rendered PNG + exact layout diagnostics from the frontend and constructs multimodal
    /// user messages so the model can visually inspect its own output and immediately
    /// self-correct clipping/overlaps or geometry mistakes.
    pub(crate) async fn collect_visual_feedback_messages(
        &self,
        executed_calls: &[(String, String)],
        turn_doc: &CanvasDocument,
        inspect_counts: &mut HashMap<String, u8>,
        tx: &mpsc::Sender<RuntimeEvent>,
        cancel: &CancellationToken,
    ) -> Vec<Message> {
        let mut target_frame_indices: Vec<usize> = Vec::new();
        let mut seen_frames: HashSet<usize> = HashSet::new();
        let mut inspect_mindmap = false;
        let inspect_mathboard = mathboard_edited(executed_calls);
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
                "slide_upsert_block" | "slide_update_frame" | "slide_remove_block" => {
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
                    if let Some(id) = v.get("swapWithFrameId").and_then(|id| id.as_str()) {
                        if let Some(other) = turn_doc.slide_deck.frames.iter().position(|f| f.id == id) {
                            if seen_frames.insert(other) {
                                target_frame_indices.push(other);
                            }
                        }
                    }
                }
                "mindmap_upsert_node" => {
                    inspect_mindmap = true;
                }
                _ => {}
            }
        }

        let mut feedback_msgs: Vec<Message> = Vec::new();
        if cancel.is_cancelled() {
            return feedback_msgs;
        }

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
                math_board: None,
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
                .await_result_until(&req_id, rx, Duration::from_secs(6), cancel)
                .await
            {
                let prompt = format!(
                    "【系统视觉自检 · Slide P{}「{}」(`{}`)】\n{}\n\n请仔细查看附带的实际渲染图：\n\
                     1. 检查是否存在标题/正文/表格文字被裁切、字折叠看不全、滚动条截断、元素重叠或超出边界；\n\
                     2. 若发现任何问题（尤其是带红色溢出框/琥珀色重叠框的元素），请立即调用 `slide_upsert_block` 调大该块 `height`/`width`、下调 `fontScale`、调整 `y` 坐标或精简文案进行修正；\n\
                     3. 若渲染图清晰完整无裁切，无需重复修改，检查讲稿和 Step 已按页备齐后结束回合。新课件已同步建立全部 Step，勿逐页重复提交。",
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
                    math_board: None,
                };
                if tx
                    .send(RuntimeEvent::VisualInspectRequired { request: req })
                    .await
                    .is_ok()
                {
                    if let Some(res) = self
                        .visual_inspect_gate
                        .await_result_until(&req_id, rx, Duration::from_secs(6), cancel)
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

        // MathBoard AI rendering self-check: after a geometry/function edit, ask the
        // frontend to rasterize the current board (2D JSXGraph or 3D SVG scene) and return
        // the actual image plus diagnostics so the model can spot wrong positions, missing
        // objects, unreadable labels or out-of-view ranges and self-correct. Max 2 per turn
        // (shared per-turn counter map) to prevent endless inspect/edit loops.
        if inspect_mathboard && turn_doc.math_board.is_some() {
            let count = inspect_counts.entry("mathboard".into()).or_insert(0);
            if *count < 2 {
                *count += 1;
                let req_id = format!("vis-{}", &Uuid::new_v4().to_string()[..8]);
                let rx = self.visual_inspect_gate.register(&req_id).await;
                let board_title = mathboard_title(turn_doc.math_board.as_ref());
                let req = VisualInspectRequest {
                    request_id: req_id.clone(),
                    stage: "mathboard".into(),
                    frame_index: None,
                    frame_id: None,
                    frame_title: Some(board_title.clone()),
                    slide_frame: None,
                    mindmap: None,
                    notebook_id: Some(turn_doc.id.clone()),
                    pdf_base64: None,
                    page_number: None,
                    source_title: None,
                    math_board: turn_doc.math_board.clone(),
                };
                if tx
                    .send(RuntimeEvent::VisualInspectRequired { request: req })
                    .await
                    .is_ok()
                {
                    if let Some(res) = self
                        .visual_inspect_gate
                        .await_result_until(&req_id, rx, Duration::from_secs(8), cancel)
                        .await
                    {
                        let has_image = !res.image_base64.is_empty();
                        let prompt =
                            mathboard_feedback_prompt(&board_title, &res.diagnostics, has_image);
                        let mut msg = if has_image {
                            Message::user_with_image(prompt, res.media_type, res.image_base64)
                        } else {
                            Message::user_reminder("visual-inspect", prompt)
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
                    math_board: None,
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
                    .await_result_until(&req_id, rx, Duration::from_secs(30), cancel)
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

/// True when a successful tool call in this sub-step mutated the math board. Read-only
/// tools (`mathboard_read`) and other stages never trigger a MathBoard render.
fn mathboard_edited(executed_calls: &[(String, String)]) -> bool {
    executed_calls.iter().any(|(name, args)| {
        if !matches!(
            name.as_str(),
            "mathboard_upsert"
                | "mathboard_remove"
                | "mathboard3d_upsert"
                | "mathboard3d_remove"
                | "mathboard_complex_upsert"
                | "mathboard_complex_remove"
        ) {
            return false;
        }
        // Canvas background files are never the active board returned by the
        // frontend MathBoard visual-inspect route. Do not ask it to render the
        // current Canvas working copy under the background file's title.
        let background = serde_json::from_str::<serde_json::Value>(args)
            .ok()
            .and_then(|value| value.get("fileId").and_then(|id| id.as_str()).map(str::to_string))
            .is_some_and(|id| !id.trim().is_empty());
        !background
    })
}

/// Title used in the visual-inspect frame label / prompt; falls back to “数学画板”.
fn mathboard_title(board: Option<&serde_json::Value>) -> String {
    board
        .and_then(|board| board.get("title"))
        .and_then(|title| title.as_str())
        .map(str::trim)
        .filter(|title| !title.is_empty())
        .unwrap_or("数学画板")
        .to_string()
}

/// Builds the Chinese self-correction prompt sent back to the model after a MathBoard edit.
fn mathboard_feedback_prompt(title: &str, diagnostics: &str, has_image: bool) -> String {
    let image_note = if has_image {
        "这是你刚刚编辑数学画板后，由前端实际渲染并导出的画板图像（不是凭文字推断的想象图）。请对照这张实际渲染图与上方诊断，逐项检查："
    } else {
        "本次前端未能导出渲染图，仅返回了布局诊断文字（未附带图像，请不要臆造自己看到了图片）。请依据上方诊断检查，必要时先调用 `mathboard_read` 核对画板数据："
    };
    format!(
        "【系统视觉自检 · 数学画板「{title}」】\n{diagnostics}\n\n{image_note}\n\
         1. 点、线（线段/直线/射线/向量）、圆、多边形、函数、滑动条、构造对象与度量是否正确、齐全，没有漏画、错画或多画；\n\
         2. 形状、位置、交点、平行、垂直等几何关系是否符合数学关系，坐标、函数表达式与对象自身范围是否把对象画在当前视野正确区域；若被裁切，2D 的 viewport/xMin/xMax 与 3D 的 view/camera 都由前端和用户只读控制，不要修改；请调整对象自己的定义域、表达式或几何位置，确需缩放时提示用户操作缩放。\n\
         3. 标签是否可读、不重叠、不被裁切，对象颜色/虚实是否可区分，缩放与视野是否合适；\n\
         4. 若画板包含 3D 场景，还要检查坐标轴、标签、可见对象与遮挡关系是否正确；\n\
         5. 一旦发现任何偏差，2D 请立即调用 `mathboard_read` / `mathboard_upsert` / `mathboard_remove`，复平面请用 mathboard_complex_read / mathboard_complex_upsert / mathboard_complex_remove，3D 请用 `mathboard3d_read` / `mathboard3d_upsert` / `mathboard3d_remove`；先查看当前对象与 id，再修正并继续原定教学流程。如果图像与目标一致，不要重复乱改，也不要为了返图而重画。\n\
         注意：`stage_point_and_say` 的 `bubble` 要像老师在讲解数学关系与直觉，不要描述工具调用或返图流程（如“我已调用工具/已生成/请看渲染图”）。"
    )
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mathboard_visual_inspect_triggers_only_for_edit_tools() {
        let calls = |name: &str| vec![(name.to_string(), "{}".to_string())];
        assert!(mathboard_edited(&calls("mathboard_upsert")));
        assert!(mathboard_edited(&calls("mathboard_remove")));
        assert!(mathboard_edited(&calls("mathboard3d_upsert")));
        assert!(mathboard_edited(&calls("mathboard3d_remove")));
        assert!(mathboard_edited(&calls("mathboard_complex_upsert")));
        assert!(mathboard_edited(&calls("mathboard_complex_remove")));
        assert!(!mathboard_edited(&[(
            "mathboard3d_upsert".into(),
            r#"{"fileId":"sf-mathbg-1","objects":[]}"#.into(),
        )]));
        assert!(!mathboard_edited(&[(
            "mathboard_upsert".into(),
            r#"{"fileId":"sf-mathbg-2","objects":[]}"#.into(),
        )]));
        // Mixed batches still trigger once; read-only and non-math tools never do.
        assert!(mathboard_edited(&[
            ("canvas_upsert_card".to_string(), "{}".to_string()),
            ("mathboard_upsert".to_string(), "{}".to_string()),
        ]));
        for name in [
            "mathboard_read",
            "slide_upsert_block",
            "mindmap_upsert_node",
            "commit_step",
            "stage_point_and_say",
            "canvas_upsert_card",
        ] {
            assert!(
                !mathboard_edited(&calls(name)),
                "{name} must not trigger a MathBoard visual inspect"
            );
        }
        assert!(!mathboard_edited(&[]));
    }

    #[test]
    fn mathboard_title_and_feedback_prompt_cover_required_checks() {
        let titled = serde_json::json!({"version": 1, "title": "  抛物线探究  ", "objects": []});
        assert_eq!(mathboard_title(Some(&titled)), "抛物线探究");
        assert_eq!(
            mathboard_title(Some(&serde_json::json!({"version": 1, "title": "   "}))),
            "数学画板"
        );
        assert_eq!(
            mathboard_title(Some(&serde_json::json!({"version": 1}))),
            "数学画板"
        );
        assert_eq!(mathboard_title(Some(&serde_json::json!(null))), "数学画板");
        assert_eq!(mathboard_title(None), "数学画板");

        let prompt = mathboard_feedback_prompt("抛物线探究", "布局诊断：无重叠", true);
        for needle in [
            "抛物线探究",
            "布局诊断：无重叠",
            "点",
            "圆",
            "多边形",
            "函数",
            "滑动条",
            "构造",
            "度量",
            "标签",
            "xMin/xMax",
            "3D",
            "mathboard_read",
            "mathboard_upsert",
            "mathboard_remove",
            "不要重复乱改",
            "bubble",
            "老师",
        ] {
            assert!(prompt.contains(needle), "prompt missing `{needle}`");
        }
        assert!(prompt.contains("实际渲染"));

        let text_only = mathboard_feedback_prompt("空白画板", "渲染失败：无 WebGL", false);
        assert!(text_only.contains("未附带图像"));
        assert!(text_only.contains("渲染失败：无 WebGL"));
        assert!(text_only.contains("mathboard_read"));

        // Image messages still get the standard visual-inspect cleanup (no stray image
        // retention and no generic "unsupported image" fallback text for inspect messages).
        let mut msg = Message::user_with_image(
            "数学画板自检".to_string(),
            "image/png".to_string(),
            "iVBORw0KGgo=".to_string(),
        );
        msg.source_kind = Some("visual-inspect".into());
        assert!(strip_visual_inspect_images(std::slice::from_mut(&mut msg)));
        assert!(msg
            .content
            .iter()
            .all(|block| !matches!(block, ContentBlock::Image { .. })));
        assert!(msg
            .content
            .iter()
            .any(|block| matches!(block, ContentBlock::Text { .. })));
    }
}
