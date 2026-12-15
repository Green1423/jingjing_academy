use kernel_vault::{MindmapDoc, SlideFrame};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::time::Duration;
use tokio::sync::{oneshot, Mutex};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VisualInspectRequest {
    pub request_id: String,
    /// "slide" | "mindmap" | "pdf-page"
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
/// right after a Slide page or Mindmap update, then return it to the model for self-correction.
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
    }
}
