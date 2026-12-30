//! Document and notebook view lifecycle (`set_document`, switching, deletion, cancellation).

use super::*;
use crate::sessions::{
    apply_stage_data, merge_teaching_branch_links, migrate_legacy_step_histories,
    repair_duplicate_mindmap_ids,
};
use kernel_prompt::CommittedSectionsState;
use kernel_vault::{CanvasDocument, NotebookMeta, SessionMessage, VaultError};
use std::collections::HashSet;
use std::sync::atomic::Ordering;

fn reconcile_reply(
    latest: &mut Vec<SessionMessage>,
    incoming: &[SessionMessage],
) -> Result<bool, String> {
    let Some(index) = incoming.iter().rposition(|row| row.role != "tool") else { return Ok(false) };
    let row = &incoming[index];
    let Some(marker) = &row.turn_recovery else { return Ok(false) };
    if row.role != "assistant" || index == 0 || marker["assistantId"] != row.id
        || incoming[index - 1].role != "user" || marker["userMessageId"] != incoming[index - 1].id
    {
        return Ok(false);
    }
    if let Some(existing) = latest.iter_mut().rev().find(|item| item.id == row.id) {
        if existing.turn_recovery.is_some() && (row.is_error == Some(true) || existing.is_error == Some(true)) {
            *existing = row.clone();
            return Ok(true);
        }
        return Ok(false);
    }
    if latest.len() != index - 1 || !latest.iter().zip(incoming).all(|(prev, next)| prev.id == next.id) {
        return Err("会话已变更，请重新打开后重试".into());
    }
    latest.extend_from_slice(&incoming[index - 1..]);
    Ok(true)
}

fn reconcile_turns(incoming: &mut CanvasDocument, live: &CanvasDocument, stale: bool)
    -> Result<Option<CanvasDocument>, String>
{
    let mut latest = None;
    let mut changed = false;
    let sessions = incoming.sessions.iter_mut().map(|item| (false, &item.id, &mut item.messages))
        .chain(incoming.concierge_sessions.iter_mut().map(|item| (true, &item.id, &mut item.messages)));
    for (concierge, id, messages) in sessions {
        let Some(row) = messages.iter_mut().rev().find(|row| row.role != "tool") else { continue };
        if row.turn_recovery.is_none() { continue; }
        if stale {
            let doc = latest.get_or_insert_with(|| live.clone());
            let current = if concierge {
                doc.concierge_sessions.iter_mut().find(|item| item.id == *id).map(|item| &mut item.messages)
            } else {
                doc.sessions.iter_mut().find(|item| item.id == *id).map(|item| &mut item.messages)
            };
            changed |= reconcile_reply(current.ok_or("原会话不存在，未保存消息")?, messages)?;
        } else if row.is_error != Some(true) {
            let previous = if concierge {
                live.concierge_sessions.iter().find(|item| item.id == *id).map(|item| &item.messages)
            } else {
                live.sessions.iter().find(|item| item.id == *id).map(|item| &item.messages)
            };
            if let Some(saved) = previous.and_then(|rows| rows.iter().rev().find(|item|
                item.id == row.id && item.role == "assistant" && item.is_error != Some(true)))
            {
                let behind = saved.turn_recovery.as_ref().zip(row.turn_recovery.as_ref())
                    .is_some_and(|(old, new)| old["attemptId"] == new["attemptId"]
                        && (saved.text.len() > row.text.len()
                            || saved.timeline.len() > row.timeline.len()
                            || saved.reasoning.as_deref().unwrap_or_default().len()
                                > row.reasoning.as_deref().unwrap_or_default().len()));
                if saved.turn_recovery.is_none() || behind {
                    *row = saved.clone();
                }
            }
        }
    }
    Ok(latest.filter(|_| changed))
}

fn has_new_turn_recovery_pair(incoming: &[SessionMessage], live: &[SessionMessage]) -> bool {
    let Some(last) = incoming.iter().rev().find(|row| row.role != "tool") else {
        return false;
    };
    last.role == "assistant"
        && last.turn_recovery.is_some()
        && !live.iter().any(|row| row.id == last.id)
}

/// Protect concurrent background turns (e.g. parallel teaching branches or a
/// background mainline delegating branches) from being clobbered when a sibling
/// frontend save arrives with an equal revision and an older session snapshot.
fn preserve_newer_background_sessions(
    incoming: &mut CanvasDocument,
    live: &CanvasDocument,
    running_session_ids: &HashSet<String>,
) {
    let incoming_ids: HashSet<String> = incoming.sessions.iter().map(|s| s.id.clone()).collect();
    // Preserve newly delegated teaching-task branches materialized by Rust while
    // their parent mainline session still exists in the incoming document.
    for live_sess in &live.sessions {
        if incoming_ids.contains(&live_sess.id) {
            continue;
        }
        let is_teaching_branch = live_sess
            .view_state
            .as_ref()
            .and_then(|v| v.get("branchKind"))
            .and_then(serde_json::Value::as_str)
            == Some("teaching-task");
        let parent_still_exists = live_sess
            .view_state
            .as_ref()
            .and_then(|v| v.get("branchParentSessionId"))
            .and_then(serde_json::Value::as_str)
            .is_some_and(|parent_id| incoming_ids.contains(parent_id));
        if is_teaching_branch && parent_still_exists {
            incoming.sessions.push(live_sess.clone());
        }
    }

    let mut active_stage_to_restore = None;
    for inc_sess in &mut incoming.sessions {
        let Some(live_sess) = live.sessions.iter().find(|s| s.id == inc_sess.id) else {
            continue;
        };
        // Never lose delegated `teachingBranchLinks` already persisted by Rust.
        merge_teaching_branch_links(inc_sess, live_sess);

        let is_incoming_active =
            incoming.active_session_id.as_deref() == Some(inc_sess.id.as_str());
        let was_live_active = live.active_session_id.as_deref() == Some(inc_sess.id.as_str());
        let is_running = running_session_ids.contains(&inc_sess.id);
        let live_is_newer = live_sess.updated_at > inc_sess.updated_at;
        // Only protect genuine background sessions (already inactive on both sides)
        // or sessions actively running a real turn in Rust; leaving an idle active
        // session (e.g. session -> Hub during speculative prefetch) must keep its
        // freshly flushed `stage_data` for `reconcile_chat` and prefetch resume.
        let protect_session = is_running || (!is_incoming_active && !was_live_active);
        if live_is_newer
            && protect_session
            && !has_new_turn_recovery_pair(&inc_sess.messages, &live_sess.messages)
        {
            let mut preserved = live_sess.clone();
            if preserved.stage_data.is_none() && inc_sess.stage_data.is_some() {
                preserved.stage_data = inc_sess.stage_data.clone();
            }
            merge_teaching_branch_links(&mut preserved, inc_sess);
            if is_incoming_active {
                if let Some(stage) = preserved.stage_data.clone() {
                    active_stage_to_restore = Some(stage);
                }
            }
            *inc_sess = preserved;
        }
    }
    if let Some(stage) = active_stage_to_restore {
        apply_stage_data(incoming, &stage);
    }
}

impl AcademyRuntime {
    /// Callers hold save_gate from snapshot selection through disk completion.
    pub(crate) async fn persist_vault_snapshot(
        &self,
        snapshot: CanvasDocument,
    ) -> Result<CanvasDocument, String> {
        let vault = self.vault.clone();
        tokio::task::spawn_blocking(move || vault.save_notebook(&snapshot).map(|_| snapshot))
            .await
            .map_err(|error| format!("保存任务异常：{error}"))?
            .map_err(|error| format!("保存失败：{error}"))
    }

    pub(crate) async fn load_origin_snapshot(&self, id: &str) -> Result<CanvasDocument, String> {
        let vault = self.vault.clone();
        let id = id.to_owned();
        tokio::task::spawn_blocking(move || vault.load_notebook(&id))
            .await
            .map_err(|error| format!("加载任务异常：{error}"))?
            .map_err(|error| format!("加载失败：{error}"))
    }

    pub async fn get_document(&self) -> CanvasDocument {
        self.document.read().await.clone()
    }

    pub async fn set_document(&self, mut doc: CanvasDocument) -> Result<(), String> {
        if self.document.read().await.id != doc.id {
            self.flush_prefetch_chat().await?;
        }
        // All document writers take save_gate. Readers can keep using the
        // previous committed view while the blocking worker writes the next.
        let _save_serial = self.save_gate.lock().await;
        let live = self.document.read().await;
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
        // document (and committed Step) backward. Monotonic saves per notebook prevent
        // stale whole-document writes from clobbering newer turn/prefetch state.
        let stale = live.id == doc.id && doc.revision < live_rev;
        let latest = if doc.id == live.id { reconcile_turns(&mut doc, &live, stale)? } else { None };
        if !stale && live.id == doc.id {
            let prefix = format!("session:{}:", doc.id);
            let running_session_ids: HashSet<String> = self
                .turn_cancels
                .read()
                .await
                .keys()
                .filter_map(|key| key.strip_prefix(&prefix).map(String::from))
                .collect();
            preserve_newer_background_sessions(&mut doc, &live, &running_session_ids);
            crate::prefetch::chat::reconcile_chat(&mut doc, &live);
            if let Some(job) = self.prefetch_inflight.read().await.as_ref() {
                if let Some(chat) = job.progress(0) {
                    job.merge_chat(&mut doc, chat);
                }
            }
        }
        drop(live);
        if stale {
            if let Some(latest) = latest {
                let saved = self.persist_vault_snapshot(latest).await?;
                *self.document.write().await = saved;
            }
            return Ok(());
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
        let doc = self.persist_vault_snapshot(doc)
            .await
            .map_err(|error| format!("保存文档失败：{error}"))?;
        let mut live = self.document.write().await;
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
            let reason = if view_changed {
                "view-changed"
            } else {
                "revision-changed"
            };
            // A navigation may park one job. Only a verified round trip can
            // bind it to a new view. A real edit in the active lesson retires it.
            let keep_chat = self.preserve_prefetch_on_navigation(&doc, view_changed).await;
            if !keep_chat {
                self.invalidate_prefetch_with_reason(reason).await;
            }
        }
        *live = doc;
        Ok(())
    }

    pub async fn reset_conversation(&self) {
        let _serial = self.save_gate.lock().await;
        // Switching pages/sessions must NOT abort an in-flight LLM turn;
        // bump history_epoch so any background turn finishes cleanly with its local history.
        self.history_epoch.fetch_add(1, Ordering::SeqCst);
        self.invalidate_prefetch_with_reason("reset").await;
        self.history.write().await.clear();
        *self.committed_prompt.write().await = CommittedSectionsState::default();
        *self.last_runtime_ctx.write().await = None;
        *self.last_skill_hash.write().await = None;
        *self.last_injected_mode_skill.write().await = None;
        // A full conversation reset also drops the per-session model histories and
        // their durable state files, otherwise a cold restart (or the next turn)
        // would silently resume the conversation that was just reset.
        self.remove_all_stored_session_states().await;
    }

    pub async fn switch_notebook(&self, id: &str) -> Result<CanvasDocument, VaultError> {
        self.flush_prefetch_chat().await.map_err(std::io::Error::other)?;
        // Serialize loading with pending saves. A failed load leaves the current
        // session, its history and its prefetch untouched.
        let _serial = self.save_gate.lock().await;
        let vault = self.vault.clone();
        let id = id.to_owned();
        let mut doc = tokio::task::spawn_blocking(move || vault.load_notebook(&id))
            .await
            .map_err(std::io::Error::other)??;
        let migrated = migrate_legacy_step_histories(&mut doc);
        let repaired = repair_duplicate_mindmap_ids(&mut doc);
        if migrated || repaired {
            doc = self.persist_vault_snapshot(doc).await.map_err(std::io::Error::other)?;
        }
        let mut live = self.document.write().await;
        self.history_epoch.fetch_add(1, Ordering::SeqCst);
        self.invalidate_prefetch_with_reason("switch-notebook").await;
        *live = doc.clone();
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
        // Validate the next view before deleting the current one. Failed reads
        // or deletions must leave turn ownership and conversation files intact.
        let _serial = self.save_gate.lock().await;
        let is_current = self.document.read().await.id == id;
        let vault = self.vault.clone();
        let target = id.to_owned();
        let (remaining, next) = tokio::task::spawn_blocking(move || {
            let mut remaining = vault.list_notebooks()?;
            remaining.retain(|meta| meta.id != target);
            let next = if is_current {
                remaining.first().map(|meta| vault.load_notebook(&meta.id)).transpose()?
            } else {
                None
            };
            vault.delete_notebook(&target)?;
            Ok::<_, VaultError>((remaining, next))
        })
        .await
        .map_err(std::io::Error::other)??;

        // Drop cached per-session model history/cancellations belonging to this notebook.
        let session_prefix = format!("session:{id}:");
        let concierge_prefix = format!("concierge:{id}:");
        let belongs = move |key: &str| {
            key.starts_with(&session_prefix) || key.starts_with(&concierge_prefix)
        };
        self.turn_cancels.write().await.retain(|key, (_, token)| {
            if belongs(key) {
                token.cancel();
                return false;
            }
            true
        });
        self.remove_stored_session_states_where(belongs).await;
        if is_current {
            self.history_epoch.fetch_add(1, Ordering::SeqCst);
            self.invalidate_prefetch_with_reason("delete-notebook").await;
            self.history.write().await.clear();
            *self.committed_prompt.write().await = CommittedSectionsState::default();
            *self.last_runtime_ctx.write().await = None;
            *self.last_skill_hash.write().await = None;
            *self.last_injected_mode_skill.write().await = None;
            *self.document.write().await = next.clone()
                .unwrap_or_else(VaultStore::empty_placeholder_document);
        }
        Ok((remaining, next))
    }

    /// Atomically renames either the active notebook or an inactive notebook on disk,
    /// keeping `canvas.json` and `notebooks.json` in sync under `save_gate`.
    pub async fn rename_notebook(
        &self,
        id: &str,
        title: &str,
    ) -> Result<(Vec<NotebookMeta>, CanvasDocument), String> {
        let clean = title.trim();
        if clean.is_empty() {
            return Err("笔记本名称不能为空".into());
        }
        let _serial = self.save_gate.lock().await;
        let current = {
            let live = self.document.read().await;
            (live.id == id).then(|| live.clone())
        };
        let is_active = current.is_some();
        let mut next = match current {
            Some(doc) => doc,
            None => self.load_origin_snapshot(id).await?,
        };
        if next.title != clean {
            next.title = clean.to_string();
            next.revision += 1;
        }
        let saved = self.persist_vault_snapshot(next).await?;
        if is_active {
            let mut live = self.document.write().await;
            if live.revision != saved.revision {
                self.invalidate_prefetch_with_reason("revision-changed").await;
            }
            *live = saved.clone();
        }
        let vault = self.vault.clone();
        let notebooks = tokio::task::spawn_blocking(move || vault.list_notebooks())
            .await
            .map_err(|e| format!("读取笔记本列表失败：{e}"))?
            .map_err(|e| format!("读取笔记本列表失败：{e}"))?;
        Ok((notebooks, saved))
    }

    pub async fn invalidate_prefetch(&self) {
        self.invalidate_prefetch_with_reason("invalidated").await;
    }

    pub(crate) async fn invalidate_prefetch_with_reason(&self, reason: &str) {
        let mut owner = self.prefetch_cancel.write().await;
        self.retire_prefetch_locked(&mut owner, reason).await;
    }

    // Registration, invalidation and publication share this lock. Never take
    // the document lock inside it (set_document holds the document first).
    pub(crate) async fn retire_prefetch_locked(
        &self,
        owner: &mut Option<tokio_util::sync::CancellationToken>,
        reason: &str,
    ) {
        if let Some(c) = owner.take() {
            c.cancel();
        }
        let cleared_slot = self.prefetch_slot.write().await.take();
        let cleared_inflight = self.prefetch_inflight.write().await.take();
        if let Some(buf) = cleared_slot {
            self.emit_prefetch_update(buf.record_update_with_reason("discarded", Some(reason)))
                .await;
        }
        if let Some(active) = cleared_inflight {
            if !active
                .terminal_emitted
                .swap(true, std::sync::atomic::Ordering::SeqCst)
            {
                self.emit_prefetch_update(
                    active.record_update_with_reason("discarded", Some(reason)),
                )
                .await;
            }
        }
    }
}
