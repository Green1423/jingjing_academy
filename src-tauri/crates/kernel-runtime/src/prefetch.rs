use crate::{max_tokens_for_effort, AcademyRuntime, RuntimeEvent, TelemetryStats};
use futures_util::StreamExt;
use kernel_llm::types::*;
use kernel_tools::StudyToolContext;
use kernel_vault::{CanvasDocument, FocusState};
use std::sync::atomic::AtomicUsize;
use std::sync::Arc;
use tokio::sync::{mpsc, RwLock};
use tokio_util::sync::CancellationToken;

#[derive(Debug, Clone)]
pub(crate) struct PrefetchBuffer {
    pub(crate) base_canvas_rev: u64,
    pub(crate) resulting_document: CanvasDocument,
    pub(crate) resulting_focus: FocusState,
    pub(crate) appended_messages: Vec<Message>,
    pub(crate) recorded_events: Vec<RuntimeEvent>,
    pub(crate) resulting_telemetry: TelemetryStats,
}

impl AcademyRuntime {
    pub(crate) async fn maybe_spawn_prefetch(self: &Arc<Self>, notify_tx: mpsc::Sender<RuntimeEvent>) {
        self.invalidate_prefetch().await;
        let cfg = self.config.read().await.clone();
        if !cfg.prefetch_next_step {
            return;
        }
        let cancel = CancellationToken::new();
        *self.prefetch_cancel.write().await = Some(cancel.clone());

        let base_doc = self.document.read().await.clone();
        let base_rev = base_doc.revision;
        let base_focus = self.focus.read().await.clone();
        let base_history = self.history.read().await.clone();
        let base_tel = self.telemetry.read().await.clone();

        let runtime = Arc::clone(self);
        tokio::spawn(async move {
            let shadow_ws = runtime.vault.notebook_workspace_dir(&base_doc.id);
            let shadow_doc = Arc::new(RwLock::new(base_doc));
            let shadow_focus = Arc::new(RwLock::new(base_focus));
            let shadow_ctx = StudyToolContext {
                document: Arc::clone(&shadow_doc),
                skills: Arc::clone(&runtime.skills),
                current_focus: Arc::clone(&shadow_focus),
                auth: Arc::clone(&runtime.auth),
                http: runtime.http.clone(),
                workspace_root: shadow_ws,
                approval_gate: Arc::clone(&runtime.approval_gate),
                approval_tx: None, // Prefetch always runs fail-closed without prompting!
                ask_user_gate: Arc::clone(&runtime.ask_user_gate),
                ask_user_tx: None,
                llm: None,
                active_provider: cfg.provider.clone(),
                active_model: cfg.model.clone(),
                web_search_provider: cfg.web_search_provider.clone(),
                swarm_tx: None,
                cards_inserted_this_step: Arc::new(AtomicUsize::new(0)),
                nodes_inserted_this_step: Arc::new(AtomicUsize::new(0)),
            };

            let mut shadow_history = base_history;
            let next_prompt = Message::user("继续下一步（Step 推演），请只推进一个最小认知增量后调用 commit_step。");
            let mut appended = vec![next_prompt.clone()];
            shadow_history.push(next_prompt);

            let req = GenerateRequest {
                provider: cfg.provider.clone(),
                model: cfg.model.clone(),
                messages: shadow_history.clone(),
                tools: runtime.tools.schemas_for_mode(cfg.teaching_mode),
                max_tokens: max_tokens_for_effort(cfg.reasoning_effort),
                reasoning_effort: cfg.reasoning_effort,
                session_id: Some(runtime.session_id.clone()),
            };

            let Ok(mut stream) = runtime.llm.stream(req, cancel.clone()).await else {
                return;
            };

            let mut recorded_events = Vec::new();
            let mut blk = BlockAssembler::default();
            while let Some(item) = stream.next().await {
                if cancel.is_cancelled() {
                    return;
                }
                if let Ok(chunk) = item {
                    blk.push(&chunk);
                    match &chunk {
                        StreamChunk::TextDelta { delta, .. } => {
                            recorded_events.push(RuntimeEvent::TextDelta {
                                delta: delta.clone(),
                            });
                        }
                        StreamChunk::ReasoningDelta { delta, .. } => {
                            recorded_events.push(RuntimeEvent::ReasoningDelta {
                                delta: delta.clone(),
                            });
                        }
                        _ => {}
                    }
                }
            }
            if cancel.is_cancelled() {
                return;
            }

            let assistant_msg = blk.into_message();
            let tool_calls: Vec<(String, String, String)> = assistant_msg
                .content
                .iter()
                .filter_map(|b| match b {
                    ContentBlock::ToolCall {
                        id,
                        name,
                        arguments,
                    } => Some((id.clone(), name.clone(), arguments.clone())),
                    _ => None,
                })
                .collect();
            appended.push(assistant_msg);

            let mut committed = false;
            let mut handover = false;
            let mut lesson_completed = false;
            for (tc_id, tc_name, tc_args) in tool_calls {
                let outcome = runtime
                    .tools
                    .execute_one(&tc_id, &tc_name, &tc_args, &shadow_ctx)
                    .await;
                if outcome.concludes_turn {
                    committed = true;
                }
                if outcome.suppress_prefetch && !outcome.lesson_completed {
                    handover = true;
                }
                if outcome.lesson_completed {
                    lesson_completed = true;
                }
                if let Some(effect) = &outcome.ui_effect {
                    recorded_events.push(RuntimeEvent::UiEffect {
                        effect: effect.clone(),
                    });
                }
                appended.push(Message::tool_result(
                    &outcome.tool_call_id,
                    &outcome.content,
                    outcome.is_error,
                ));
                recorded_events.push(RuntimeEvent::ToolFinished { outcome });
            }

            let mut tel = base_tel;
            tel.turn_count += 1;
            tel.step_count += 1;
            recorded_events.push(RuntimeEvent::Telemetry { stats: tel.clone() });
            recorded_events.push(RuntimeEvent::TurnFinished {
                step_committed: committed,
                handover,
                lesson_completed,
            });

            if !cancel.is_cancelled() && runtime.document.read().await.revision == base_rev {
                *runtime.prefetch_slot.write().await = Some(PrefetchBuffer {
                    base_canvas_rev: base_rev,
                    resulting_document: shadow_doc.read().await.clone(),
                    resulting_focus: shadow_focus.read().await.clone(),
                    appended_messages: appended,
                    recorded_events,
                    resulting_telemetry: tel,
                });
                let _ = notify_tx.send(RuntimeEvent::PrefetchStatus { ready: true }).await;
            }
        });
    }

}
