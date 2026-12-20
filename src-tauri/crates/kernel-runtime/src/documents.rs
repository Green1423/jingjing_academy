//! Document and notebook view lifecycle (`set_document`, switching, deletion, cancellation).

use super::*;
use crate::sessions::{migrate_legacy_step_histories, repair_duplicate_mindmap_ids};
use kernel_prompt::CommittedSectionsState;
use kernel_vault::{CanvasDocument, NotebookMeta, VaultError};
use std::sync::atomic::Ordering;

impl AcademyRuntime {
    /// Whole-notebook write on Tokio's blocking filesystem pool. Callers that
    /// do not already own `save_gate` use `persist_vault_background` so their
    /// snapshots serialize with `set_document` instead of racing its disk write.
    pub(crate) async fn persist_vault_snapshot(
        &self,
        snapshot: CanvasDocument,
    ) -> Result<(), String> {
        let vault = self.vault.clone();
        tokio::task::spawn_blocking(move || vault.save_notebook(&snapshot))
            .await
            .map_err(|error| format!("保存任务异常：{error}"))?
            .map_err(|error| format!("保存失败：{error}"))
    }

    pub(crate) async fn persist_vault_background(&self, snapshot: CanvasDocument, label: &str) {
        let _serial = self.save_gate.lock().await;
        if let Err(error) = self.persist_vault_snapshot(snapshot).await {
            eprintln!("[persist:{label}] {error}");
        }
    }

    pub async fn get_document(&self) -> CanvasDocument {
        self.document.read().await.clone()
    }

    pub async fn set_document(&self, mut doc: CanvasDocument) -> Result<(), String> {
        // Hold ownership of the live document from the revision check through
        // disk completion. Previously another turn/view could update memory
        // while spawn_blocking was writing, after which this save replaced it
        // with its stale snapshot (TOCTOU lost update).
        let _save_serial = self.save_gate.lock().await;
        let mut live = self.document.write().await;
        // Switching the visible notebook/session (or saving one from another view) must
        // retire the global prompt/history state just like switch_notebook does, so an
        // in-flight background turn from the previous view can never write its history
        // or focus into the newly-opened session's global runtime state.
        let (view_changed, revision_changed, live_rev) = {
            (
                live.id != doc.id || live.active_session_id != doc.active_session_id,
                live.revision != doc.revision,
                live.revision,
            )
        };
        // A speculative prefetch can be consumed before the frontend's optimistic
        // "user message" save of the pre-turn document reaches the backend. Such a
        // late save carries an older revision; applying it would roll the live
        // document (and committed Step) backward. Monotonic saves per view prevent
        // stale whole-document writes from clobbering newer turn/prefetch state.
        if !view_changed && doc.revision < live_rev {
            return Ok(());
        }
        if view_changed {
            self.history_epoch.fetch_add(1, Ordering::SeqCst);
            self.history.write().await.clear();
            *self.committed_prompt.write().await = CommittedSectionsState::default();
            *self.last_runtime_ctx.write().await = None;
            *self.last_skill_hash.write().await = None;
            *self.last_injected_mode_skill.write().await = None;
        }
        // The post-turn save from the frontend often carries the exact document
        // revision already persisted by the turn (or the shadow prefetch base).
        // Invalidating on every no-op save cancelled each newly-started prefetch
        // immediately. Only a real view change or document revision change should
        // kill speculation; the prefetch consumer still re-checks base revision.
        if view_changed || revision_changed {
            self.invalidate_prefetch().await;
        }
        // Frontend saves may still carry legacy examPaper fields from older builds;
        // normalize them into the notebook-wide exam collection on every save.
        doc.migrate_legacy_exam_papers();
        migrate_legacy_step_histories(&mut doc);
        repair_duplicate_mindmap_ids(&mut doc);
        doc.sync_active_session_stage();
        // File IO can take hundreds of milliseconds on Android flash. Run the
        // atomic vault write off the async runtime, and propagate failures to
        // the invoking command instead of silently pretending the save worked.
        let snapshot = doc.clone();
        self.persist_vault_snapshot(snapshot)
            .await
            .map_err(|error| format!("保存文档失败：{error}"))?;
        *live = doc;
        Ok(())
    }

    pub async fn reset_conversation(&self) {
        // Switching pages/sessions must NOT abort an in-flight LLM turn;
        // bump history_epoch so any background turn finishes cleanly with its local history.
        self.history_epoch.fetch_add(1, Ordering::SeqCst);
        self.invalidate_prefetch().await;
        self.history.write().await.clear();
        *self.committed_prompt.write().await = CommittedSectionsState::default();
        *self.last_runtime_ctx.write().await = None;
        *self.last_skill_hash.write().await = None;
        *self.last_injected_mode_skill.write().await = None;
        // A full conversation reset also drops the per-session model histories and
        // their durable state files, otherwise a cold restart (or the next turn)
        // would silently resume the conversation that was just reset.
        self.session_states.write().await.clear();
        self.remove_all_stored_session_states();
    }

    pub async fn switch_notebook(&self, id: &str) -> Result<CanvasDocument, VaultError> {
        // Switching notebooks must NOT abort an in-flight LLM turn either.
        self.history_epoch.fetch_add(1, Ordering::SeqCst);
        self.invalidate_prefetch().await;
        let mut doc = self.vault.load_notebook(id)?;
        let migrated = migrate_legacy_step_histories(&mut doc);
        let repaired = repair_duplicate_mindmap_ids(&mut doc);
        if migrated || repaired {
            self.persist_vault_background(doc.clone(), "notebook-migration").await;
        }
        *self.document.write().await = doc.clone();
        self.history.write().await.clear();
        *self.committed_prompt.write().await = CommittedSectionsState::default();
        *self.last_runtime_ctx.write().await = None;
        *self.last_skill_hash.write().await = None;
        *self.last_injected_mode_skill.write().await = None;
        Ok(doc)
    }

    pub async fn delete_notebook(
        &self,
        id: &str,
    ) -> Result<(Vec<NotebookMeta>, Option<CanvasDocument>), VaultError> {
        // Drop cached per-session model history/cancellations belonging to this notebook.
        let session_prefix = format!("session:{id}:");
        let concierge_prefix = format!("concierge:{id}:");
        let belongs = |key: &str| key.starts_with(&session_prefix) || key.starts_with(&concierge_prefix);
        {
            let mut cancels = self.turn_cancels.write().await;
            let stale: Vec<String> = cancels.keys().filter(|k| belongs(k)).cloned().collect();
            for key in stale {
                if let Some((_, token)) = cancels.remove(&key) {
                    token.cancel();
                }
            }
        }
        {
            self.session_states
                .write()
                .await
                .retain(|key, _| !belongs(key));
        }
        self.remove_stored_session_states_where(|key| belongs(key));
        self.vault.delete_notebook(id)?;
        let remaining = self.vault.list_notebooks()?;
        let is_current = self.document.read().await.id == id;
        if is_current {
            self.history_epoch.fetch_add(1, Ordering::SeqCst);
            self.invalidate_prefetch().await;
            self.history.write().await.clear();
            *self.committed_prompt.write().await = CommittedSectionsState::default();
            *self.last_runtime_ctx.write().await = None;
            *self.last_skill_hash.write().await = None;
            *self.last_injected_mode_skill.write().await = None;
            if let Some(first) = remaining.first() {
                if let Ok(next_doc) = self.vault.load_notebook(&first.id) {
                    *self.document.write().await = next_doc.clone();
                    return Ok((remaining, Some(next_doc)));
                }
            }
        }
        Ok((remaining, None))
    }

    pub async fn invalidate_prefetch(&self) {
        if let Some(c) = self.prefetch_cancel.write().await.take() {
            c.cancel();
        }
        let cleared_slot = self.prefetch_slot.write().await.take();
        let cleared_inflight = self.prefetch_inflight.write().await.take();
        if let Some(buf) = cleared_slot {
            self.emit_prefetch_update(buf.record_update("discarded")).await;
        }
        if let Some(active) = cleared_inflight {
            self.emit_prefetch_update(active.record_update("discarded")).await;
        }
    }
}
