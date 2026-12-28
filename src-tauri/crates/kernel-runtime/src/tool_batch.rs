//! Run adjacent independent reads together. Writes, approvals, skill changes,
//! and unknown tools stay in the owning turn loop and separate read groups.
use crate::{prefetch::PrefetchLiveState, RuntimeEvent};
use kernel_tools::{StudyToolContext, ToolEngine, ToolOutcome, ToolRole};
use kernel_vault::TeachingMode;
use std::{future::Future, sync::Arc};
use tokio::{
    sync::{mpsc, Mutex},
    task::JoinSet,
};
use tokio_util::sync::CancellationToken;

type Call = (String, String, String);
const READ_LIMIT: usize = 4;

fn read_count(calls: &[Call]) -> usize {
    calls
        .iter()
        .take(READ_LIMIT)
        .take_while(|(_, name, _)| {
            matches!(
                name.as_str(),
                "read_study_file"
                    | "read_pdf_pages"
                    | "notebook_read_state"
                    | "list_study_schedules"
                    | "stage_read_canvas"
                    | "stage_read_mindmap"
                    | "stage_read_slides"
                    | "stage_read_exam"
                    | "stage_read_flashcards"
                    | "stage_read_steps"
                    | "mathboard_read"
                    | "mathboard3d_read"
                    | "mathboard_complex_read"
                    | "lab_read"
            )
        })
        .count()
}

pub(crate) enum Events<'a> {
    Turn(&'a mpsc::Sender<RuntimeEvent>),
    Prefetch(&'a Mutex<PrefetchLiveState>),
}

impl Events<'_> {
    async fn send(&self, event: RuntimeEvent) {
        match self {
            Self::Turn(tx) => {
                let _ = tx.send(event).await;
            }
            Self::Prefetch(live) => live.lock().await.push_event(event).await,
        }
    }
}

pub(crate) struct ToolBatch<'a> {
    calls: std::vec::IntoIter<Call>,
    results: std::vec::IntoIter<ToolOutcome>,
    engine: &'a Arc<ToolEngine>,
    ctx: &'a Arc<StudyToolContext>,
    role: ToolRole,
    events: Events<'a>,
}

impl<'a> ToolBatch<'a> {
    pub(crate) async fn new(
        calls: Vec<Call>,
        engine: &'a Arc<ToolEngine>,
        ctx: &'a Arc<StudyToolContext>,
        role: ToolRole,
        events: Events<'a>,
    ) -> Self {
        // Publish the assembled arguments once, before any results can arrive.
        for (id, name, arguments) in &calls {
            events
                .send(RuntimeEvent::ToolStarted {
                    id: id.clone(),
                    name: name.clone(),
                    arguments: arguments.clone(),
                })
                .await;
        }
        Self {
            calls: calls.into_iter(),
            results: Default::default(),
            engine,
            ctx,
            role,
            events,
        }
    }

    /// A returned result was already dispatched and reported. The caller still
    /// handles model history, visual follow-up, and loop accounting in call order.
    pub(crate) async fn next(
        &mut self,
        mode: TeachingMode,
        cancel: &CancellationToken,
    ) -> Option<(Call, Option<ToolOutcome>)> {
        if self.results.len() == 0 && !cancel.is_cancelled() {
            let calls = self.calls.as_slice();
            let count = read_count(calls);
            if count > 1 {
                let role = self.role;
                self.results = Box::pin(run_reads(
                    &calls[..count],
                    &self.events,
                    cancel,
                    |(id, name, args)| {
                        let engine = self.engine.clone();
                        let ctx = self.ctx.clone();
                        async move {
                            engine
                                .execute_one_allowed_for_role(&id, &name, &args, &ctx, mode, role)
                                .await
                        }
                    },
                ))
                .await
                .into_iter();
            }
        }
        Some((self.calls.next()?, self.results.next()))
    }
}

async fn run_reads<F>(
    calls: &[Call],
    events: &Events<'_>,
    cancel: &CancellationToken,
    dispatch: impl Fn(Call) -> F,
) -> Vec<ToolOutcome>
where
    F: Future<Output = ToolOutcome> + Send + 'static,
{
    let mut jobs = JoinSet::new();
    let mut slots = Vec::with_capacity(calls.len());
    for call in calls {
        let task = jobs.spawn(dispatch(call.clone()));
        slots.push((task.id(), None));
    }
    while !jobs.is_empty() {
        let result = tokio::select! {
            biased;
            _ = cancel.cancelled() => return Vec::new(), // dropping the set aborts pending reads
            result = jobs.join_next_with_id() => result.expect("non-empty read group"),
        };
        let id = match &result {
            Ok((id, _)) => *id,
            Err(err) => err.id(),
        };
        let index = slots
            .iter()
            .position(|(task, _)| *task == id)
            .expect("known read task");
        let outcome = match result {
            Ok((_, outcome)) => outcome,
            Err(_) => ToolOutcome {
                tool_call_id: calls[index].0.clone(),
                tool_name: calls[index].1.clone(),
                content: "读取工具意外中断。".into(),
                is_error: true,
                concludes_turn: false,
                suppress_prefetch: false,
                lesson_completed: false,
                ui_effect: None,
            },
        };
        events
            .send(RuntimeEvent::ToolFinished {
                outcome: outcome.clone(),
            })
            .await;
        slots[index].1 = Some(outcome);
    }
    slots
        .into_iter()
        .map(|(_, result)| result.expect("joined read"))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::sync::{Barrier, Notify};
    use tokio::time::{timeout, Duration};

    fn call(id: &str) -> Call {
        (
            id.into(),
            "stage_read_exam".into(),
            format!(r#"{{"paperId":"{id}"}}"#),
        )
    }

    #[test]
    fn reads_are_bounded_and_do_not_cross_serial_calls() {
        let mut calls = vec![call("read"); READ_LIMIT + 2];
        assert_eq!(read_count(&calls), READ_LIMIT);
        for name in [
            "open_teaching_stage",
            "exam_create_paper",
            "skill",
            "commit_step",
            "web_fetch",
            "ask_user",
            "lab_run_tests",
            "unknown",
        ] {
            calls[2].1 = name.into();
            assert_eq!(read_count(&calls), 2);
            assert_eq!(read_count(&calls[2..]), 0);
        }
    }

    #[tokio::test]
    async fn reads_overlap_report_as_ready_and_preserve_model_order() {
        let barrier = Arc::new(Barrier::new(2));
        let release = Arc::new(Notify::new());
        let (tx, mut rx) = mpsc::channel(2);
        let calls = [call("slow"), call("fast")];
        let events = Events::Turn(&tx);
        let cancel = CancellationToken::new();
        let reads = run_reads(&calls, &events, &cancel, |(id, name, args)| {
            let barrier = barrier.clone();
            let release = release.clone();
            async move {
                barrier.wait().await;
                if id == "slow" {
                    release.notified().await;
                }
                ToolOutcome {
                    tool_call_id: id,
                    tool_name: name,
                    content: args,
                    is_error: false,
                    concludes_turn: false,
                    suppress_prefetch: false,
                    lesson_completed: false,
                    ui_effect: None,
                }
            }
        });
        let watch = async {
            assert!(
                matches!(rx.recv().await, Some(RuntimeEvent::ToolFinished { outcome })
                if outcome.tool_call_id == "fast" && outcome.content == calls[1].2)
            );
            release.notify_one();
            assert!(
                matches!(rx.recv().await, Some(RuntimeEvent::ToolFinished { outcome })
                if outcome.tool_call_id == "slow" && outcome.content == calls[0].2)
            );
        };
        let (results, ()) = timeout(Duration::from_secs(3), async { tokio::join!(reads, watch) })
            .await
            .unwrap();
        assert_eq!(results[0].tool_call_id, "slow");
        assert_eq!(results[1].tool_call_id, "fast");
    }

    #[tokio::test]
    async fn cancellation_drops_pending_reads_without_waiting_or_publishing() {
        let (tx, mut rx) = mpsc::channel(2);
        let cancel = CancellationToken::new();
        let result = timeout(
            Duration::from_secs(2),
            run_reads(&[call("a"), call("b")], &Events::Turn(&tx), &cancel, |_| {
                let cancel = cancel.clone();
                async move {
                    cancel.cancel();
                    std::future::pending::<ToolOutcome>().await
                }
            }),
        )
        .await
        .unwrap();
        assert!(result.is_empty());
        assert!(rx.try_recv().is_err());
    }
}
