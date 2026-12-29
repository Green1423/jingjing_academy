//! Keep a single speculative Step across navigation. A parked buffer has the
//! previous history epoch and cannot be consumed. Only returning to the same
//! unedited classroom can bind it to the current epoch and revision.
use super::*;
use crate::{AcademyRuntime, RuntimeConfig, StudyUiEffect};
use kernel_vault::{StepSnapshot, StudySession};

#[derive(Debug)]
pub(crate) struct PrefetchSource {
    pub(crate) doc: CanvasDocument,
    pub(crate) config: RuntimeConfig,
    pub(super) chat: Option<chat::ChatTarget>,
}

fn lesson<'a>(doc: &'a CanvasDocument, id: &str) -> Option<&'a StudySession> {
    doc.sessions.iter().find(|s| s.id == id)
}

impl PrefetchSource {
    // This only runs on a return, never for token or camera updates. Compare
    // actual values, not just file names, Step counts or the last message ID.
    fn can_resume(&self, doc: &CanvasDocument, config: &RuntimeConfig, prompt: &str) -> bool {
        let Some(id) = self.doc.active_session_id.as_deref() else { return false };
        if doc.active_session_id != self.doc.active_session_id
            || doc.revision < self.doc.revision
            || crate::config::runtime_affects_prefetch(&self.config, config)
            || self.chat_owner(doc, prompt).is_none()
        {
            return false;
        }
        let inputs = |d: &CanvasDocument| {
            let s = lesson(d, id)?;
            let prefix = chat::prefix(d, s)?;
            let n = chat::history_len(&s.messages, &prefix, prompt);
            let branch: Vec<_> = s
                .view_state
                .iter()
                .filter_map(|v| v.as_object())
                .flat_map(|v| v.iter())
                .filter(|(k, v)| k.starts_with("branch") && *k != "branchProduction" && !v.is_null())
                .collect();
            let active_file = s
                .active_stage
                .step_history_key()
                .and_then(|stage| d.stage_file_active_ids.as_ref()?.get(stage));
            let archived: Vec<_> =
                d.step_histories.iter().flatten().filter(|(key, _)| Some(*key) != active_file).collect();
            serde_json::to_vec(&(
                (&s.title, s.teaching_mode, s.active_stage, branch, &s.messages[..n]),
                (&d.title, &d.teaching_requirements, &d.sources, &d.topics, &d.schedules, &d.focus_lessons, &d.exam_papers),
                (
                    &d.cards,
                    &d.edges,
                    &d.mindmap,
                    &d.math_board,
                    &d.slide_deck,
                    &d.flashcard_deck,
                    &d.notes,
                    &d.active_note_id,
                    &d.branches,
                    &d.pin_tags,
                    &d.ink_strokes,
                ),
                (archived, &d.stage_files, &d.stage_file_active_ids, &d.stage_file_active_names),
            ))
            .ok()
        };
        // Compare one Step at a time. A lecture may contain many full graph
        // snapshots. Read-script caches are preserved by refresh_step_prefix.
        let step_input = |step: &StepSnapshot| {
            let mut step = step.clone();
            step.focus.tts_bubble = None;
            step.focus.tts_bubble_signature = None;
            for beat in &mut step.focus.narration_beats {
                beat.tts_script = None;
                beat.tts_script_signature = None;
            }
            serde_json::to_vec(&step).ok()
        };
        self.doc.steps.len() == doc.steps.len()
            && inputs(&self.doc).is_some_and(|base| inputs(doc).as_ref() == Some(&base))
            && self
                .doc
                .steps
                .iter()
                .zip(&doc.steps)
                .all(|(a, b)| step_input(a).is_some_and(|base| step_input(b).as_ref() == Some(&base)))
    }
}

impl AcademyRuntime {
    pub(crate) async fn has_detached_prefetch(&self, except: Option<&str>) -> bool {
        let epoch = self.history_epoch.load(Ordering::SeqCst);
        self.prefetch_inflight
            .read()
            .await
            .as_ref()
            .is_some_and(|job| job.base_epoch != epoch && Some(job.turn_key.as_str()) != except)
            || self
                .prefetch_slot
                .read()
                .await
                .as_ref()
                .is_some_and(|buf| buf.base_epoch != epoch && Some(buf.turn_key.as_str()) != except)
    }

    // Caller holds save_gate and the document write lock. A concurrent Next
    // or configuration change must never see a partially rebound job.
    pub(crate) async fn preserve_prefetch_on_navigation(&self, doc: &CanvasDocument, changed: bool) -> bool {
        let epoch = self.history_epoch.load(Ordering::SeqCst);
        let _owner = self.prefetch_cancel.write().await;
        let mut active = self.prefetch_inflight.write().await;
        let mut ready = self.prefetch_slot.write().await;
        let (source, prompt, key, bound_epoch) = if let Some(job) = active.as_ref() {
            (&job.source, &job.prompt, &job.turn_key, job.base_epoch)
        } else if let Some(buf) = ready.as_ref() {
            if buf.attached_run_id.is_some() {
                return false;
            }
            (&buf.source, &buf.prompt, &buf.turn_key, buf.base_epoch)
        } else {
            return false;
        };
        if bound_epoch == epoch
            || self.turn_cancels.read().await.contains_key(key)
            || source.chat_owner(doc, prompt).is_none()
        {
            return false;
        }
        if doc.active_session_id != source.doc.active_session_id {
            return true;
        }
        if !changed || !source.can_resume(doc, &*self.config.read().await, prompt) {
            // A changed graph can still finish its transcript. Its old epoch
            // will prevent publishing the draft as a candidate.
            return active.is_some();
        }
        if let Some(job) = active.as_mut() {
            let job = Arc::make_mut(job);
            job.base_epoch = epoch;
            job.base_canvas_rev = doc.revision;
        } else if let Some(buf) = ready.as_mut() {
            buf.base_epoch = epoch;
            buf.base_canvas_rev = doc.revision;
        }
        true
    }
}

impl PrefetchBuffer {
    // Only the newly generated suffix moves forward. Snapshots that were
    // already committed keep their original revision and file identity.
    pub(crate) fn refresh_revisions(&mut self) {
        let offset = self.base_canvas_rev.saturating_sub(self.source.doc.revision);
        if offset == 0 {
            return;
        }
        let next = self.next_step_number;
        let advance = |doc: &mut CanvasDocument| {
            doc.revision = doc.revision.saturating_add(offset);
            for step in doc.steps.iter_mut().filter(|s| s.step_index == next) {
                step.canvas_rev = step.canvas_rev.saturating_add(offset);
            }
        };
        advance(&mut self.resulting_document);
        for event in &mut self.recorded_events {
            let effect = match &mut event.event {
                RuntimeEvent::UiEffect { effect } => effect,
                RuntimeEvent::ToolFinished { outcome } => {
                    let Some(effect) = &mut outcome.ui_effect else { continue };
                    effect
                }
                _ => continue,
            };
            match effect {
                StudyUiEffect::CanvasMutated { document, .. } => advance(document),
                StudyUiEffect::StepCommitted { snapshot } if snapshot.step_index == next => {
                    snapshot.canvas_rev = snapshot.canvas_rev.saturating_add(offset);
                }
                _ => {}
            }
        }
    }
}
