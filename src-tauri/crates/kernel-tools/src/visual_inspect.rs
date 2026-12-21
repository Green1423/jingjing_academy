use kernel_vault::{MindmapDoc, SlideFrame};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::time::Duration;
use tokio::sync::{oneshot, Mutex};
use tokio_util::sync::CancellationToken;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VisualInspectRequest {
    pub request_id: String,
    /// "slide" | "mindmap" | "pdf-page" | "mathboard"
    pub stage: String,
    #[serde(default)]
    pub frame_index: Option<usize>,
    #[serde(default)]
    pub frame_id: Option<String>,
    #[serde(default)]
    pub frame_title: Option<String>,
    #[serde(default)]
    pub slide_frame: Option<SlideFrame>,
    #[serde(default)]
    pub mindmap: Option<MindmapDoc>,
    #[serde(default)]
    pub notebook_id: Option<String>,
    #[serde(default)]
    pub pdf_base64: Option<String>,
    #[serde(default)]
    pub page_number: Option<usize>,
    #[serde(default)]
    pub source_title: Option<String>,
    /// Current MathBoardSpec JSON rendered by the frontend when `stage == "mathboard"`.
    /// Kept untyped (like the document field) so unknown/3D scene fields round-trip as-is.
    #[serde(default)]
    pub math_board: Option<serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VisualInspectResult {
    pub media_type: String,
    pub image_base64: String,
    pub diagnostics: String,
}

/// Async request/response gate allowing the Rust AgentLoop to request a live rendered
/// visual snapshot (PNG + exact layout overflow diagnostics) from the WebView renderer
/// right after a Slide page, Mindmap or MathBoard edit, then return it to the model for
/// self-correction.
pub struct VisualInspectGate {
    pending: Mutex<HashMap<String, oneshot::Sender<VisualInspectResult>>>,
}

impl Default for VisualInspectGate {
    fn default() -> Self {
        Self::new()
    }
}

impl VisualInspectGate {
    pub fn new() -> Self {
        Self {
            pending: Mutex::new(HashMap::new()),
        }
    }

    pub async fn register(&self, request_id: &str) -> oneshot::Receiver<VisualInspectResult> {
        let (tx, rx) = oneshot::channel();
        self.pending
            .lock()
            .await
            .insert(request_id.to_string(), tx);
        rx
    }

    pub async fn await_result(
        &self,
        request_id: &str,
        rx: oneshot::Receiver<VisualInspectResult>,
        timeout: Duration,
    ) -> Option<VisualInspectResult> {
        match tokio::time::timeout(timeout, rx).await {
            Ok(Ok(res)) => Some(res),
            _ => {
                self.pending.lock().await.remove(request_id);
                None
            }
        }
    }

    /// Wait for a rendered visual result, but leave the wait on turn cancel and
    /// unregister the pending request so a late frontend reply cannot wake a
    /// stopped turn.
    pub async fn await_result_until(
        &self,
        request_id: &str,
        rx: oneshot::Receiver<VisualInspectResult>,
        timeout: Duration,
        cancel: &CancellationToken,
    ) -> Option<VisualInspectResult> {
        let result = tokio::select! {
            _ = cancel.cancelled() => None,
            resolved = tokio::time::timeout(timeout, rx) => match resolved {
                Ok(Ok(result)) => return Some(result),
                _ => None,
            },
        };
        self.pending.lock().await.remove(request_id);
        result
    }

    pub async fn resolve(
        &self,
        request_id: &str,
        result: VisualInspectResult,
    ) -> Result<(), String> {
        let tx = self.pending.lock().await.remove(request_id);
        match tx {
            Some(sender) => sender
                .send(result)
                .map_err(|_| "Visual inspect waiter already closed".to_string()),
            None => Err(format!("No pending visual inspect request `{request_id}`")),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn visual_inspect_gate_roundtrip_and_timeout() {
        let gate = VisualInspectGate::new();
        let rx = gate.register("vis-1").await;
        gate.resolve(
            "vis-1",
            VisualInspectResult {
                media_type: "image/png".into(),
                image_base64: "iVBORw0KGgo=".into(),
                diagnostics: "OK".into(),
            },
        )
        .await
        .unwrap();
        let res = gate
            .await_result("vis-1", rx, Duration::from_secs(1))
            .await
            .unwrap();
        assert_eq!(res.media_type, "image/png");
        assert_eq!(res.diagnostics, "OK");

        // Unanswered request gracefully times out without blocking
        let rx2 = gate.register("vis-timeout").await;
        let none = gate
            .await_result("vis-timeout", rx2, Duration::from_millis(30))
            .await;
        assert!(none.is_none());

        let token = CancellationToken::new();
        let rx3 = gate.register("vis-cancel").await;
        let gate = &gate;
        let canceller = token.clone();
        let cancel_task = async {
            tokio::time::sleep(Duration::from_millis(15)).await;
            canceller.cancel();
        };
        let (res, ()) = tokio::join!(
            gate.await_result_until("vis-cancel", rx3, Duration::from_secs(5), &token),
            cancel_task
        );
        assert!(res.is_none());
        assert!(!gate.pending.lock().await.contains_key("vis-cancel"));
    }

    #[test]
    fn visual_inspect_request_math_board_roundtrips_as_camel_case() {
        let req = VisualInspectRequest {
            request_id: "vis-math-1".into(),
            stage: "mathboard".into(),
            frame_index: None,
            frame_id: None,
            frame_title: Some("抛物线探究".into()),
            slide_frame: None,
            mindmap: None,
            notebook_id: Some("nb-1".into()),
            pdf_base64: None,
            page_number: None,
            source_title: None,
            math_board: Some(serde_json::json!({
                "version": 1,
                "title": "抛物线探究",
                "mode": "3d",
                "objects": [],
                "scene3d": { "points": [{ "id": "a", "x": 1, "y": 2, "z": 3 }] },
                "unknownField": { "keep": true }
            })),
        };
        let value = serde_json::to_value(&req).unwrap();
        assert_eq!(value["stage"], "mathboard");
        assert_eq!(value["frameTitle"], "抛物线探究");
        assert_eq!(value["mathBoard"]["mode"], "3d");
        assert_eq!(value["mathBoard"]["scene3d"]["points"][0]["id"], "a");
        assert_eq!(value["mathBoard"]["unknownField"]["keep"], true);
        assert!(value.get("math_board").is_none());

        let parsed: VisualInspectRequest = serde_json::from_value(value).unwrap();
        assert_eq!(parsed.math_board, req.math_board);
        assert_eq!(parsed.stage, "mathboard");

        // Old visual-inspect payloads without `mathBoard` still deserialize (serde default).
        let mut legacy = serde_json::to_value(&req).unwrap();
        legacy.as_object_mut().unwrap().remove("mathBoard");
        let legacy_parsed: VisualInspectRequest = serde_json::from_value(legacy).unwrap();
        assert!(legacy_parsed.math_board.is_none());
        assert_eq!(legacy_parsed.frame_title.as_deref(), Some("抛物线探究"));
    }
}
