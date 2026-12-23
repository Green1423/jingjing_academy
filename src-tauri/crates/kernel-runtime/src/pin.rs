//! Region-pin "ask" flow (`ask_region_pin`).

use super::*;
use crate::sessions::session_turn_key;
use chrono::Utc;
use futures_util::StreamExt;
use kernel_llm::types::*;
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

const PIN_ASK_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(60);

/// Keep the image's declared raster MIME when stripping a base64 data URL.
/// Plain base64 stays on the historical PNG default used by canvas captures.
pub(crate) fn split_image_data_url(raw: &str) -> (String, String) {
    if let Some((meta, payload)) = raw.strip_prefix("data:").and_then(|rest| rest.split_once(',')) {
        if let Some(media_type) = meta.strip_suffix(";base64") {
            let normalized = match media_type.trim().to_ascii_lowercase().as_str() {
                "image/png" => Some("image/png"),
                "image/jpeg" | "image/jpg" => Some("image/jpeg"),
                "image/webp" => Some("image/webp"),
                "image/gif" => Some("image/gif"),
                _ => None,
            };
            if let Some(media_type) = normalized {
                return (media_type.to_string(), payload.to_string());
            }
        }
    }
    ("image/png".to_string(), raw.to_string())
}

fn validate_pin_target(doc: &CanvasDocument, sid: Option<&str>) -> Result<(), String> {
    let available = match sid {
        Some(id) => doc.sessions.iter().any(|s| s.id == id &&
            (s.stage_data.is_some() || doc.active_session_id.as_deref() == sid)),
        None => doc.active_session_id.is_none(),
    };
    if available { Ok(()) } else {
        Err("PIN_TARGET_MISSING: 原会话或舞台已不可用，未写入批注。".into())
    }
}

// Recheck under save_gate after the model stream. A missing target must never
// become a successful revision-only save, including on a background notebook.
pub(crate) fn apply_pin(
    doc: &mut CanvasDocument, sid: Option<&str>, pin: &PinTag,
) -> Result<(), String> {
    validate_pin_target(doc, sid)?;
    let revision = doc.revision.checked_add(1).ok_or("笔记本版本号已达上限")?;
    if doc.active_session_id.as_deref() == sid {
        doc.pin_tags.push(pin.clone());
        if let Some(id) = sid {
            if let Some(stage) = doc.sessions.iter_mut()
                .find(|s| s.id == id).and_then(|s| s.stage_data.as_mut()) {
                stage.pin_tags.push(pin.clone());
            } else {
                doc.sync_active_session_stage();
            }
        }
    } else {
        let stage = doc.sessions.iter_mut()
            .find(|s| Some(s.id.as_str()) == sid)
            .and_then(|s| s.stage_data.as_mut())
            .ok_or("PIN_TARGET_MISSING: 原会话已不可用")?;
        stage.pin_tags.push(pin.clone());
    }
    doc.revision = revision;
    Ok(())
}

impl AcademyRuntime {
    pub(crate) async fn resolve_pin_origin(
        &self, notebook_id: Option<String>, session_id: Option<String>,
    ) -> Result<(String, Option<String>, String), String> {
        let live = self.document.read().await;
        let id = notebook_id.unwrap_or_else(|| live.id.clone());
        let (sid, title, locked) = if id == live.id {
            let sid = session_id.or_else(|| live.active_session_id.clone());
            validate_pin_target(&live, sid.as_deref())?;
            let locked = kernel_tools::mainline_three_tier_file_lock(&live, sid.as_deref());
            (sid, live.title.clone(), locked)
        } else {
            drop(live);
            let disk = self.load_origin_snapshot(&id).await?;
            let sid = session_id.or_else(|| disk.active_session_id.clone());
            validate_pin_target(&disk, sid.as_deref())?;
            let locked = kernel_tools::mainline_three_tier_file_lock(&disk, sid.as_deref());
            (sid, disk.title, locked)
        };
        if locked {
            return Err("MAINLINE_THREE_TIER_READ_ONLY: 主线现为只读协调层，不能写入 Pin 快答；请进入对应教学支线或 Step 追问分支。".into());
        }
        Ok((id, sid, title))
    }

    /// Marquee / Region Ask: takes selected canvas text OR captured region PNG screenshot,
    /// queries the active model, and pins a compact `PinTag` strictly into the originating session!
    pub async fn ask_region_pin(
        &self,
        x: f64,
        y: f64,
        question: String,
        ask_mode: String,
        selected_text: Option<String>,
        image_base64: Option<String>,
        notebook_id: Option<String>,
        session_id: Option<String>,
    ) -> Result<PinAskResult, String> {
        let cfg = self.config.read().await.clone();
        let (origin_nb_id, origin_sid, doc_title) =
            self.resolve_pin_origin(notebook_id, session_id).await?;
        let pin_turn_key = session_turn_key(&origin_nb_id, origin_sid.as_deref());

        let sys = Message::system(
            "你是「鲸鲸大学堂」的画布框选快答助手。用户刚刚在学习画布上框选了一块区域向你提问。请直接给出精准、简明、带 LaTeX 公式的中文解答（150字以内，适合折叠在画布小标签里阅读）。第一行请用 `# 短标题`（不超过14字）概括回答主题，空一行后写正文。",
        );

        let user_msg = if ask_mode == "image" {
            if let Some(b64) = image_base64.as_ref().filter(|s| !s.trim().is_empty()) {
                let (media_type, cleaned) = split_image_data_url(b64);
                Message::user_with_image(
                    format!("笔记本：《{doc_title}》\n这是我框选的画布截图区域。\n问题：{question}"),
                    media_type,
                    cleaned,
                )
            } else {
                Message::user(format!("笔记本：《{doc_title}》\n问题：{question}"))
            }
        } else {
            let excerpt = selected_text.unwrap_or_default();
            Message::user(format!(
                "笔记本：《{doc_title}》\n框选区域文本内容：\n---\n{excerpt}\n---\n我的问题：{question}"
            ))
        };

        let req = GenerateRequest {
            provider: cfg.provider.clone(),
            model: cfg.model.clone(),
            messages: vec![sys, user_msg],
            tools: vec![],
            max_tokens: 1024,
            reasoning_effort: cfg.reasoning_effort,
            session_id: Some(pin_turn_key),
        };

        let collect = async {
            let mut stream = self
                .llm
                .stream(req, CancellationToken::new())
                .await
                .map_err(|e| e.to_string())?;

            let mut text = String::new();
            while let Some(item) = stream.next().await {
                match item {
                    Ok(StreamChunk::TextDelta { delta, .. }) => text.push_str(&delta),
                    Err(e) => return Err(e.to_string()),
                    _ => {}
                }
            }
            Ok::<String, String>(text)
        };
        let full_text = match tokio::time::timeout(PIN_ASK_TIMEOUT, collect).await {
            Ok(result) => result?,
            Err(_) => return Err("PIN_ASK_TIMEOUT: 框选快答等待模型超时（60秒），未写入 Pin。".into()),
        };

        let trimmed = full_text.trim();
        let (title, answer) = if let Some(first_line) = trimmed.lines().next() {
            if let Some(rest) = first_line.strip_prefix("# ") {
                let body = trimmed[first_line.len()..].trim().to_string();
                (rest.trim().to_string(), body)
            } else {
                (question.chars().take(14).collect(), trimmed.to_string())
            }
        } else {
            (question.chars().take(14).collect(), "（无回复）".into())
        };

        let pin = PinTag {
            id: format!("pin-{}", &Uuid::new_v4().to_string()[..8]),
            x,
            y,
            title,
            question,
            answer,
            ask_mode,
            thumbnail_data_url: image_base64,
            created_at: Utc::now(),
        };

        let _serial = self.save_gate.lock().await;
        let live = self.document.read().await;
        let updated_doc = if live.id == origin_nb_id {
            if kernel_tools::mainline_three_tier_file_lock(&live, origin_sid.as_deref()) {
                return Err("MAINLINE_THREE_TIER_READ_ONLY: 主线在回答期间变为三层只读协调层，本次 Pin 未写入。".into());
            }
            let mut next = live.clone();
            drop(live);
            apply_pin(&mut next, origin_sid.as_deref(), &pin)?;
            let next = self.persist_vault_snapshot(next).await?;
            *self.document.write().await = next.clone();
            self.invalidate_prefetch().await;
            next
        } else {
            drop(live);
            let mut disk = self.load_origin_snapshot(&origin_nb_id).await?;
            if kernel_tools::mainline_three_tier_file_lock(&disk, origin_sid.as_deref()) {
                return Err("MAINLINE_THREE_TIER_READ_ONLY: 主线为只读协调层，本次 Pin 未写入。".into());
            }
            apply_pin(&mut disk, origin_sid.as_deref(), &pin)?;
            self.persist_vault_snapshot(disk).await?
        };

        Ok(PinAskResult {
            pin,
            document: updated_doc,
        })
    }
}

#[cfg(test)]
mod pin_mime_tests {
    use super::split_image_data_url;

    #[test]
    fn split_image_data_url_preserves_supported_mime_and_strips_only_the_data_header() {
        assert_eq!(
            split_image_data_url("data:image/jpeg;base64,YWJj"),
            ("image/jpeg".into(), "YWJj".into())
        );
        assert_eq!(
            split_image_data_url("data:image/png;base64,QUJD"),
            ("image/png".into(), "QUJD".into())
        );
        assert_eq!(
            split_image_data_url("data:IMAGE/JPG;base64,QUJD"),
            ("image/jpeg".into(), "QUJD".into())
        );
        assert_eq!(
            split_image_data_url("data:image/webp;base64,UklGRg=="),
            ("image/webp".into(), "UklGRg==".into())
        );
        assert_eq!(
            split_image_data_url("data:image/gif;base64,R0lGODlh"),
            ("image/gif".into(), "R0lGODlh".into())
        );
    }

    #[test]
    fn split_image_data_url_keeps_bare_payload_default_and_rejects_unknown_or_non_base64_headers() {
        assert_eq!(
            split_image_data_url("YWJj"),
            ("image/png".into(), "YWJj".into())
        );
        assert_eq!(
            split_image_data_url("data:image/svg+xml;base64,PHN2Zz4="),
            ("image/png".into(), "data:image/svg+xml;base64,PHN2Zz4=".into())
        );
        assert_eq!(
            split_image_data_url("data:text/html;base64,PHNjcmlwdD4="),
            ("image/png".into(), "data:text/html;base64,PHNjcmlwdD4=".into())
        );
        assert_eq!(
            split_image_data_url("data:image/png,raw-not-base64"),
            ("image/png".into(), "data:image/png,raw-not-base64".into())
        );
    }
}
