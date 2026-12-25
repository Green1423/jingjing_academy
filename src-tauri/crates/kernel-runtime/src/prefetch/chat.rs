//! The classroom transcript survives a view change. The speculative stage,
//! tools and model history still require a validated view and explicit Next.
use super::*;
use kernel_vault::StudySession;

pub(super) fn prefix(doc: &CanvasDocument, session: &StudySession) -> Option<String> {
    let stage = session.active_stage.step_history_key()?;
    let (steps, files) = if doc.active_session_id.as_ref() == Some(&session.id) {
        (&doc.steps, &doc.stage_file_active_ids)
    } else {
        let snapshot = session.stage_data.as_ref()?;
        (&snapshot.steps, &snapshot.stage_file_active_ids)
    };
    let last = steps.last().filter(|step| !step.is_final)?;
    let file = files.as_ref().and_then(|map| map.get(stage)).map_or("", String::as_str);
    // Same encoding as prefillPairPrefix's encodeURIComponent, including UTF-8.
    let mut encoded = String::new();
    for byte in file.bytes() {
        if byte.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&byte) {
            encoded.push(byte as char);
        } else {
            use std::fmt::Write;
            let _ = write!(encoded, "%{byte:02X}");
        }
    }
    Some(format!(
        "prefill-{}-{stage}-{encoded}-{}-{}-",
        steps.len() + 1,
        last.canvas_rev,
        last.created_at.timestamp_millis()
    ))
}

fn pair(rows: &[SessionMessage]) -> Option<(&SessionMessage, &SessionMessage)> {
    let [.., user, reply] = rows else { return None };
    let id = user.id.strip_suffix("-user")?;
    (user.role == "user"
        && reply.role == "assistant"
        && id.starts_with("prefill-")
        && reply.id.strip_suffix("-assistant") == Some(id))
    .then_some((user, reply))
}

pub(super) fn history_len(rows: &[SessionMessage], key: &str, prompt: &str) -> usize {
    if pair(rows).is_some_and(|(user, _)| user.id.starts_with(key) && user.text == prompt) {
        rows.len() - 2
    } else {
        rows.len()
    }
}

#[derive(Debug)]
pub(crate) struct ChatTarget {
    prefix: String,
    pub(super) id: String,
    anchor: Option<String>,
    created_at: chrono::DateTime<Utc>,
}

impl ChatTarget {
    pub(super) fn new(doc: &CanvasDocument, prompt: &str, runtime: &str, job: u64) -> Option<Self> {
        let session = doc.sessions.iter().find(|s| Some(&s.id) == doc.active_session_id.as_ref())?;
        let prefix = prefix(doc, session)?;
        let n = history_len(&session.messages, &prefix, prompt);
        Some(Self {
            id: format!("{prefix}{runtime}-{job}"),
            prefix,
            anchor: session.messages[..n].last().map(|m| m.id.clone()),
            created_at: Utc::now(),
        })
    }

    fn message(&self, role: &str, text: String) -> SessionMessage {
        SessionMessage {
            id: format!("{}-{role}", self.id),
            role: role.into(),
            text,
            created_at: self.created_at,
            reasoning: None,
            tool_name: None,
            is_error: None,
            branch_label: None,
            launched_stage: None,
            is_lesson_completed: None,
            next_suggestions: None,
            thinking_duration_sec: None,
            timeline: vec![],
            turn_recovery: None,
            attachments: vec![],
        }
    }

    fn reply(&self, chat: PrefetchChatProjection) -> SessionMessage {
        use MessageTimelineEntry::{Reasoning, Text, Tool};
        let mut row = self.message("assistant", String::new());
        row.is_error = (!chat.ready).then_some(true);
        row.thinking_duration_sec = chat.thinking_duration_sec;
        for mut entry in chat.entries {
            match &mut entry {
                Reasoning { text } => row.reasoning.get_or_insert_with(String::new).push_str(text),
                Text { text } => row.text.push_str(text),
                Tool { tool_call_id, pending, text, is_error, .. } => {
                    if *pending == Some(true) {
                        *pending = Some(false);
                        *is_error = Some(true);
                        *text = "工具调用已中断，未返回结果。".into();
                    }
                    if let Some(previous) = row
                        .timeline
                        .iter_mut()
                        .rev()
                        .find(|e| matches!(e, Tool { tool_call_id: id, .. } if id == tool_call_id))
                    {
                        *previous = entry;
                        continue;
                    }
                }
                _ => continue,
            }
            row.timeline.push(entry);
        }
        row
    }
}

impl PrefetchSource {
    pub(super) fn chat_owner(&self, doc: &CanvasDocument, prompt: &str) -> Option<usize> {
        let target = self.chat.as_ref()?;
        let sid = self.doc.active_session_id.as_deref()?;
        if self.doc.id != doc.id || mainline_has_branches(doc, Some(sid)) {
            return None;
        }
        let index = doc.sessions.iter().position(|s| s.id == sid)?;
        let session = &doc.sessions[index];
        if view_is_followup_branch(session.view_state.as_ref()) || prefix(doc, session)? != target.prefix {
            return None;
        }
        let n = history_len(&session.messages, &target.prefix, prompt);
        (session.messages[..n].last().map(|m| &m.id) == target.anchor.as_ref()).then_some(index)
    }
}

impl PrefetchInflight {
    pub(crate) fn chat_owner(&self, doc: &CanvasDocument) -> Option<usize> {
        self.source.chat_owner(doc, &self.prompt)
    }

    pub(crate) fn progress(&self, cursor: usize) -> Option<PrefetchChatProjection> {
        // An attached foreground sender can be backpressured while holding this
        // mutex. It owns its own recovery row and must never block a save.
        let live = self.live.try_lock().ok()?;
        if live.attached_run_id.is_some() || live.events.len() <= cursor {
            return None;
        }
        let chat = PrefetchChatProjection::from_events(&live.events, 0, false);
        (!chat.entries.is_empty()).then_some(chat)
    }

    pub(crate) fn merge_chat(&self, doc: &mut CanvasDocument, chat: PrefetchChatProjection) -> bool {
        let Some(target) = &self.source.chat else { return false };
        if self.cancel.is_cancelled() || chat.entries.is_empty() {
            return false;
        }
        let Some(index) = self.chat_owner(doc) else { return false };
        let session = &mut doc.sessions[index];
        let rows = &mut session.messages;
        let n = history_len(rows, &target.prefix, &self.prompt);
        let reply = target.reply(chat);
        if let Some(prev) = rows.get(n + 1) {
            if reply.is_error == Some(true)
                && (prev.is_error != Some(true) || (prev.id == reply.id && behind(&reply, prev)))
            {
                return false;
            }
        }
        rows.truncate(n);
        rows.push(target.message("user", self.prompt.clone()));
        rows.push(reply);
        session.updated_at = Utc::now();
        true
    }

    pub(super) async fn save_chat(&self, rt: &AcademyRuntime, chat: PrefetchChatProjection) -> bool {
        if self.source.chat.is_none() || chat.entries.is_empty() || self.cancel.is_cancelled() {
            return true;
        }
        let result =
            rt.persist_origin_update_if_changed(&self.notebook_id, |doc| self.merge_chat(doc, chat)).await;
        if let Err(error) = result {
            eprintln!("[prefetch:{}] 保存对话失败：{error}", self.job_id);
            return false;
        }
        true
    }
}

fn behind(incoming: &SessionMessage, saved: &SessionMessage) -> bool {
    saved.is_error != Some(true)
        || saved.text.len() > incoming.text.len()
        || saved.reasoning.as_deref().unwrap_or_default().len()
            > incoming.reasoning.as_deref().unwrap_or_default().len()
        || saved.timeline.len() > incoming.timeline.len()
}

/// Navigation can serialize the pre-token snapshot or an older prefix of the
/// same reply. Only repair a matching tail. A new question, Next, a reset or
/// deletion must never be replaced by a background save.
pub(crate) fn reconcile_chat(doc: &mut CanvasDocument, live: &CanvasDocument) {
    for index in 0..doc.sessions.len() {
        let session = &doc.sessions[index];
        let Some(old) = live.sessions.iter().find(|s| s.id == session.id) else { continue };
        let Some((user, reply)) = pair(&old.messages) else { continue };
        // In particular a reset may clear the only two messages in a lesson.
        if !prefix(doc, session).is_some_and(|key| user.id.starts_with(&key)) {
            continue;
        }
        let incoming = &mut doc.sessions[index].messages;
        let n = old.messages.len() - 2;
        if incoming.len() == n && incoming.iter().zip(&old.messages).all(|(a, b)| a.id == b.id) {
            incoming.extend_from_slice(&old.messages[n..]);
        } else if let Some(row) = incoming.get_mut(n + 1).filter(|row| row.id == reply.id) {
            if row.is_error == Some(true) && behind(row, reply) {
                *row = reply.clone();
            }
        } else if incoming.len() == old.messages.len()
            && incoming[n].id.starts_with("prefill-")
            && incoming[n].id != user.id
            && incoming[n].created_at < user.created_at
            && incoming[..n].iter().zip(&old.messages).all(|(a, b)| a.id == b.id)
        {
            incoming[n..].clone_from_slice(&old.messages[n..]);
        }
    }
}

pub(crate) fn consume_chat(doc: &mut CanvasDocument, prompt: &str) {
    let Some(index) = doc.sessions.iter().position(|s| Some(&s.id) == doc.active_session_id.as_ref()) else {
        return;
    };
    let Some(key) = prefix(doc, &doc.sessions[index]) else { return };
    let rows = &mut doc.sessions[index].messages;
    // A real Next starts by saving its own user + recovery placeholder.
    // Keep the prefill through that save, then remove only the pair directly
    // preceding this Next in the same atomic commit as the new Step.
    let prior = crate::sessions::prior_turns(rows);
    let end = prior.len();
    if end < rows.len()
        && (rows[end].text != prompt
            || !rows[end + 1].turn_recovery.as_ref().is_some_and(|m| m["isNextStep"] == true))
    {
        return;
    }
    let start = history_len(prior, &key, prompt);
    rows.drain(start..end);
}

impl AcademyRuntime {
    pub async fn flush_prefetch_chat(&self) -> Result<(), String> {
        let active = self.prefetch_inflight.read().await.clone();
        if let Some(job) = active {
            if let Some(chat) = job.progress(0) {
                if !job.save_chat(self, chat).await {
                    return Err("无法保存预填进度".into());
                }
            }
        }
        Ok(())
    }

    // Navigation can invalidate a draft without invalidating its saved text.
    // A reader that was asleep during completion still gets the transcript.
    pub(super) fn finished_chat(
        &self,
        doc: &CanvasDocument,
        job_id: u64,
        sid: &str,
        revision: u64,
        next: u32,
    ) -> Option<PrefetchChatProjection> {
        let latest = self.prefetch_latest.borrow();
        let update = latest.as_ref()?;
        if update.job_id != job_id
            || update.notebook_id != doc.id
            || update.session_id.as_deref() != Some(sid)
            || update.base_canvas_rev != revision
            || update.next_step_number != next
            || update.state != "discarded"
            || update.reason.as_deref() != Some("view-changed")
        {
            return None;
        }
        let session = doc.sessions.iter().find(|s| s.id == sid)?;
        let (_, row) = pair(&session.messages)?;
        let id = format!("{}{}-{job_id}", prefix(doc, session)?, self.session_id);
        if row.id != format!("{id}-assistant") || row.is_error == Some(true) {
            return None;
        }
        Some(PrefetchChatProjection {
            entries: row.timeline.clone(),
            cursor: row.timeline.len(),
            ready: true,
            pair_id: Some(id),
            replace: true,
            save_failed: false,
            thinking_duration_sec: row.thinking_duration_sec,
        })
    }
}
