import type { StoreApi } from 'zustand';
import * as api from '@/api/kernel';
import type { ChatDrawerItem, MessageTimelineEntry } from '@/types/models';
import type { PrefetchUpdate } from '@/types/prefetch';
import { appendTimelineDelta, finalizePendingTimelineTools, upsertTimelineToolFinish, upsertTimelineToolStart } from '@/utils/messageTimeline';
import { isStepBranchSession } from '@/utils/sessionBranches';
import { mainlineHasBranches } from '@/utils/mainlineBranchPolicy';
import { isStageFileKind } from '@/utils/stageFiles';
import { sessionTurnKey } from './documentHelpers';
import { newAttemptId } from './turnRecovery';
import type { AcademyStore } from './types';

type Store = Pick<StoreApi<AcademyStore>, 'getState' | 'setState' | 'subscribe'>;

export interface PrefillChat {
  job: PrefetchUpdate;
  prefix: string;
  user: ChatDrawerItem;
  assistant: ChatDrawerItem;
}

// One speculative job per runtime. Re-entering Step mode can acknowledge the
// same job again. Neither a second reader nor a late reply should append a pair.
const lastJob = new WeakMap<Store, number>();

export function hasClassroomPrefill(s: AcademyStore) {
  const id = s.activeSessionId;
  return !!id && (
    api.isPrefetchRegistering(s.doc.id, id) ||
    s.prefillChat?.job.sessionId === id ||
    s.pendingStepPrefetch?.sessionId === id ||
    s.stepCandidate?.sessionId === id ||
    !!s.chatItems.at(-1)?.id.startsWith('prefill-')
  );
}

function targetSteps(s: AcademyStore, sessionId: string) {
  const lesson = s.doc.sessions.find(item => item.id === sessionId);
  return sessionId === s.activeSessionId ? s.doc.steps : lesson?.stageData?.steps ?? [];
}

/** Keep a prefill attached to its classroom while the user changes views. */
function matches(s: AcademyStore, job: PrefetchUpdate) {
  if (!job.sessionId || s.doc.id !== job.notebookId || s.runningTurns[job.turnKey]) return false;
  const lesson = s.doc.sessions.find(item => item.id === job.sessionId);
  if (!lesson || isStepBranchSession(lesson) || mainlineHasBranches(s.doc, job.sessionId)) return false;
  const steps = targetSteps(s, job.sessionId);
  if (steps.length + 1 !== job.nextStepNumber) return false;
  if (sessionTurnKey(s.doc.id, job.sessionId) !== job.turnKey) return false;

  return true;
}

// Scope stored previews to the actual graph. IDs remain distinct from normal
// turns so an unconsumed preview cannot be hydrated as an extra model turn.
export function prefillPairPrefix(s: AcademyStore, sessionId = s.activeSessionId, job?: PrefetchUpdate) {
  const lesson = sessionId ? s.doc.sessions.find(item => item.id === sessionId) : undefined;
  const stage = lesson?.activeStage;
  const stageData = sessionId === s.activeSessionId ? s.doc : lesson?.stageData;
  const file = isStageFileKind(stage)
    ? stageData?.stageFileActiveIds?.[stage]
    : undefined;
  const last = stageData?.steps?.at(-1);
  // Reopening a classroom bumps the notebook revision without changing its Step.
  const stamp = Date.parse(last?.createdAt ?? '') || 0;
  return ['prefill', job?.nextStepNumber ?? ((stageData?.steps?.length ?? 0) + 1), stage,
    encodeURIComponent(file ?? ''), last?.canvasRev ?? job?.baseCanvasRev ?? '', stamp, ''].join('-');
}

export function prefillMatchesVisibleClassroom(s: AcademyStore, prefill: PrefillChat) {
  const lesson = s.doc.sessions.find(item => item.id === prefill.job.sessionId);
  return Boolean(prefill.job.sessionId && s.activeSessionId === prefill.job.sessionId &&
    lesson && !isStepBranchSession(lesson) && !s.stepMode && matches(s, prefill.job) &&
    prefillPairPrefix(s, s.activeSessionId, prefill.job) === prefill.prefix);
}

function matchesPair(rows: ChatDrawerItem[], end: number, prefix: string, prompt: string) {
  const user = rows[end - 2];
  const assistant = rows[end - 1];
  return user?.role === 'user' && assistant?.role === 'assistant' && user.text === prompt &&
    user.id.startsWith(prefix) && user.id.endsWith('-user') &&
    assistant.id === user.id.slice(0, -4) + 'assistant';
}

export function withoutMatchingPrefill(rows: ChatDrawerItem[], prefix: string, prompt: string) {
  return matchesPair(rows, rows.length, prefix, prompt) ? rows.slice(0, -2) : rows;
}

/** Next may replay a prepared reply before commit. Project that handoff as one
 * exchange, then use the same match to remove its backup on successful commit. */
export function mergeNextPrefill(rows: ChatDrawerItem[], assistantId: string, prefix: string, live = false) {
  let index = rows.length - 1;
  while (index >= 3 && rows[index].id !== assistantId) index--;
  const next = rows[index];
  const marker = next?.turnRecovery;
  if (index < 3 || !marker || !('isNextStep' in marker) || !marker.isNextStep ||
      marker.branchStep || marker.images?.length || rows[index - 1].id !== marker.userMessageId ||
      !matchesPair(rows, index - 1, prefix, marker.preparedPrompt)) return rows;
  const result = [...rows.slice(0, index - 3), ...rows.slice(index - 1)];
  const prepared = rows[index - 2];
  if (live && (!next.timeline?.length || (prepared.text.length > next.text.length &&
      prepared.text.startsWith(next.text)))) {
    // Keep the existing prose visible until the foreground channel catches up.
    result[index - 2] = { ...next, text: prepared.text, reasoning: prepared.reasoning, timeline: prepared.timeline };
  }
  return result;
}

function appendEntries(row: ChatDrawerItem, entries: MessageTimelineEntry[]): ChatDrawerItem {
  let { text, reasoning = '', timeline } = row;
  for (const entry of entries) {
    if (entry.kind === 'text' || entry.kind === 'reasoning') {
      timeline = appendTimelineDelta(timeline, entry.kind, entry.text);
      if (entry.kind === 'text') text += entry.text;
      else reasoning += entry.text;
    } else if (entry.kind === 'tool') {
      timeline = entry.pending ? upsertTimelineToolStart(timeline, entry.toolCallId, entry.toolName, entry.arguments)
        : upsertTimelineToolFinish(timeline, { ...entry, content: entry.text, isError: !!entry.isError });
    }
  }
  return { ...row, text, reasoning, timeline };
}

// Persist a quiescent snapshot. Only the live projection in the drawer may
// show an executing tool or a streaming cursor. A cold open needs no cleanup.
function checkpoint(assistant: ChatDrawerItem): ChatDrawerItem {
  return { ...assistant, isError: true, timeline: finalizePendingTimelineTools(assistant.timeline) };
}

/** Exit changes the view, not the owner of an acknowledged classroom chat. */
export async function watchPrefillChat(store: Store, job: PrefetchUpdate) {
  const s = store.getState();
  const sessionId = job.sessionId;
  if (!sessionId || !matches(s, job) || (lastJob.get(store) ?? 0) >= job.jobId) return;
  lastJob.set(store, job.jobId);
  const prefix = prefillPairPrefix(s, sessionId, job);
  const id = prefix + newAttemptId();
  const createdAt = new Date().toISOString();
  let user: ChatDrawerItem = { id: id + '-user', role: 'user', text: job.prompt, createdAt };
  let assistant: ChatDrawerItem = { id: id + '-assistant', role: 'assistant', text: '', createdAt };
  const owns = () => store.getState().prefillChat?.job === job;
  const rowsOf = (state: AcademyStore) => state.activeSessionId === sessionId
    ? state.chatItems : state.doc.sessions.find(item => item.id === sessionId)?.messages ?? [];
  const historyOf = (state: AcademyStore) => withoutMatchingPrefill(rowsOf(state), prefix, job.prompt);
  const anchor = historyOf(s).at(-1)?.id;
  // A trip to the hub and back can fit entirely inside one long-poll. Observe
  // the navigation itself, never infer it from whichever view a read woke in.
  let revision = job.baseCanvasRev;
  const unsubscribe = store.subscribe((next, prev) => {
    if (next.activeSessionId === sessionId && prev.activeSessionId !== sessionId &&
        next.doc.id === job.notebookId) revision = next.doc.revision;
  });
  const valid = (state: AcademyStore) => owns() && matches(state, job) &&
    (state.activeSessionId !== sessionId || state.doc.revision === revision) &&
    prefillPairPrefix(state, sessionId, job) === prefix && historyOf(state).at(-1)?.id === anchor;
  store.setState({ prefillChat: { job, user, assistant, prefix } });
  let cursor = 0;
  let failures = 0;
  try {
    while (valid(store.getState())) {
      let batch;
      try {
        batch = await api.readPrefetchChat(job.jobId, job.notebookId, sessionId,
          job.baseCanvasRev, job.nextStepNumber, cursor);
        failures = 0;
      } catch {
        // Re-read only the unacknowledged suffix. Never launch a second turn.
        if (++failures === 3 && valid(store.getState())) {
          // The worker can keep generating even when streaming IPC is down.
          // Wait on its independent lifecycle channel, then read the suffix once.
          const settled = await api.waitPrefetchChange(job.jobId, 'queued').catch(() => null);
          if (settled?.jobId === job.jobId && settled.state === 'ready') continue;
        }
        if (failures > 2) {
          if (owns()) {
            lastJob.delete(store);
            store.getState().showToast('预填显示暂时中断，可重新打开课堂查看已保存的内容');
          }
          return;
        }
        await new Promise(resolve => setTimeout(resolve, 150 * failures));
        continue;
      }
      const live = store.getState();
      if (!batch || !valid(live) || (!batch.ready && batch.cursor <= cursor)) return;
      if (batch.pairId) {
        if (!batch.pairId.startsWith(prefix)) return;
        user = { ...user, id: batch.pairId + '-user' };
        assistant = { ...assistant, id: batch.pairId + '-assistant' };
      }
      assistant = appendEntries(batch.replace ? { ...assistant, text: '', reasoning: '', timeline: [] } : assistant, batch.entries);
      cursor = batch.cursor;
      if (batch.ready) assistant = { ...assistant, thinkingDurationSec: batch.thinkingDurationSec };
      const prefillChat = batch.ready ? null : { job, user, assistant, prefix };
      const current = rowsOf(live);
      const history = historyOf(live);
      // Do not replace an earlier complete answer with an empty or partial retry.
      if (!assistant.timeline?.length || (!batch.ready && history !== current && !current.at(-1)?.isError)) {
        store.setState({ prefillChat });
      } else {
        const chatItems = [...history, user, batch.ready ? assistant : checkpoint(assistant)];
        const sessions = live.doc.sessions.map(lesson => lesson.id === sessionId
          ? { ...lesson, messages: chatItems, updatedAt: new Date().toISOString() } : lesson);
        const doc = { ...live.doc, sessions };
        store.setState({ doc, ...(live.activeSessionId === sessionId ? { chatItems } : {}), prefillChat });
        // Native jobs checkpoint directly from the model stream, even while
        // the WebView is suspended. Older hosts only deliver the projection.
        if (!batch.pairId || batch.saveFailed) void api.saveDocument(doc);
      }
      if (batch.ready) return;
      await new Promise(resolve => setTimeout(resolve, 120));
    }
  } finally {
    unsubscribe();
    if (owns()) store.setState({ prefillChat: null });
  }
}
