//! Final companion speech-bubble synchronization before `TurnFinished`.

use super::*;
use kernel_tools::StudyUiEffect;
use kernel_vault::{CanvasDocument, CompanionPose, FocusState};
use std::sync::Arc;
use tokio::sync::{mpsc, RwLock};

/// Guarantee the companion speech bubble is ALWAYS synced before `TurnFinished` —
/// especially on the final step when the model streams its closing explanation as
/// assistant text (either alongside `commit_step(isFinal: true)` or after tools finish).
pub(crate) async fn sync_final_narration(
    accumulated_text: &str,
    lesson_completed: bool,
    step_committed: bool,
    final_tdoc: &mut CanvasDocument,
    turn_doc: &Arc<RwLock<CanvasDocument>>,
    turn_focus: &Arc<RwLock<FocusState>>,
    tx: &mpsc::Sender<RuntimeEvent>,
) {
    let streamed_clean = accumulated_text.trim();
    if !streamed_clean.is_empty() {
        let mut focus_w = turn_focus.write().await;
        let current_bubble_len = focus_w
            .bubble
            .as_deref()
            .map(|b| b.trim().chars().count())
            .unwrap_or(0);
        let streamed_len = streamed_clean.chars().count();
        if current_bubble_len == 0 || streamed_len > current_bubble_len + 16 {
            let synced_bubble = streamed_clean.to_string();
            focus_w.bubble = Some(synced_bubble.clone());
            if lesson_completed {
                focus_w.pose = CompanionPose::Celebrating;
            }
            if step_committed {
                if let Some(last_snap) = final_tdoc.steps.last_mut() {
                    last_snap.focus.bubble = Some(synced_bubble.clone());
                    if lesson_completed {
                        last_snap.focus.pose = CompanionPose::Celebrating;
                    }
                }
                if let Some(last_snap) = turn_doc.write().await.steps.last_mut() {
                    last_snap.focus.bubble = Some(synced_bubble.clone());
                    if lesson_completed {
                        last_snap.focus.pose = CompanionPose::Celebrating;
                    }
                }
            }
            let sync_effect = StudyUiEffect::PointAndSay {
                target_card_id: focus_w.target_card_id.clone(),
                pose: focus_w.pose,
                bubble: synced_bubble,
            };
            drop(focus_w);
            let _ = tx
                .send(RuntimeEvent::UiEffect {
                    effect: sync_effect,
                })
                .await;
        }
    }
}
