import type { StoreApi } from 'zustand';
import * as api from '@/api/kernel';
import type { ChatDrawerItem, MessageTimelineEntry } from '@/types/models';
import type { PrefetchUpdate } from '@/types/prefetch';
import { appendTimelineDelta, upsertTimelineToolFinish, upsertTimelineToolStart } from '@/utils/messageTimeline';
import { isStepBranchSession } from '@/utils/sessionBranches';
import { mainlineHasBranches } from '@/utils/mainlineBranchPolicy';
import { isStageFileKind } from '@/utils/stageFiles';
import { sessionTurnKey } from './documentHelpers';
import { newAttemptId } from './turnRecovery';
import type { AcademyStore } from './types';

type Store = Pick<StoreApi<AcademyStore>, 'getState' | 'setState'>;

export interface PrefillChat {
  job: PrefetchUpdate;
  prefix: string;
  user: ChatDrawerItem;
  assistant: ChatDrawerItem;
}

// One speculative job per runtime. Re-entering Step mode can acknowledge the
// same job again. Neither a second reader nor a late reply should append a pair.
const lastJob = new WeakMap<Store, number>();

function matches(s: AcademyStore, job: PrefetchUpdate) {
  const lesson = s.doc.sessions.find(item => item.id === job.sessionId);
  return lesson && s.doc.id === job.notebookId && s.activeSessionId === job.sessionId &&
    s.doc.revision === job.baseCanvasRev && s.doc.steps.length + 1 === job.nextStepNumber &&
    sessionTurnKey(s.doc.id, s.activeSessionId) === job.turnKey && !s.runningTurns[job.turnKey] &&
    !isStepBranchSession(lesson) && !mainlineHasBranches(s.doc, job.sessionId);
}

// Scope stored previews to the actual graph. IDs remain distinct from normal
// turns so an unconsumed preview cannot be hydrated as an extra model turn.
export function prefillPairPrefix(s: AcademyStore) {
  const stage = s.doc.sessions.find(item => item.id === s.activeSessionId)?.activeStage;
  const file = isStageFileKind(stage) ? s.doc.stageFileActiveIds?.[stage] : undefined;
  const last = s.doc.steps.at(-1);
  // Reopening a classroom bumps the notebook revision without changing its Step.
  const stamp = Date.parse(last?.createdAt ?? '') || 0;
  return ['prefill', s.doc.steps.length + 1, stage, encodeURIComponent(file ?? ''),
    last?.canvasRev, stamp, ''].join('-');
}

export function withoutMatchingPrefill(rows: ChatDrawerItem[], prefix: string, prompt: string) {
  const user = rows.at(-2);
  const assistant = rows.at(-1);
  if (user?.role !== 'user' || assistant?.role !== 'assistant' || user.text !== prompt ||
      !user.id.startsWith(prefix) || !user.id.endsWith('-user')) return rows;
  return assistant.id === user.id.slice(0, -4) + 'assistant' ? rows.slice(0, -2) : rows;
}

function appendEntries(row: ChatDrawerItem, entries: MessageTimelineEntry[]): ChatDrawerItem {
  let { text, reasoning = '', timeline } = row;
  for (const entry of entries) {
    if (entry.kind === 'text' || entry.kind === 'reasoning') {
      timeline = appendTimelineDelta(timeline, entry.kind, entry.text);
      if (entry.kind === 'text') text += entry.text;
      else reasoning += entry.text;
    } else if (entry.kind === 'tool') {
      timeline = entry.pending ? upsertTimelineToolStart(timeline, entry.toolCallId, entry.toolName)
        : upsertTimelineToolFinish(timeline, { ...entry, content: entry.text, isError: !!entry.isError });
    }
  }
  return { ...row, text, reasoning, timeline };
}

/** Independent of the Step picker. Exit only changes which chat is visible. */
export async function watchPrefillChat(store: Store, job: PrefetchUpdate) {
  const s = store.getState();
  if (!job.sessionId || !matches(s, job) || (lastJob.get(store) ?? 0) >= job.jobId) return;
  lastJob.set(store, job.jobId);
  const prefix = prefillPairPrefix(s);
  const id = prefix + newAttemptId();
  const createdAt = new Date().toISOString();
  const user: ChatDrawerItem = { id: id + '-user', role: 'user', text: job.prompt, createdAt };
  let assistant: ChatDrawerItem = { id: id + '-assistant', role: 'assistant', text: '', createdAt };
  const owns = () => store.getState().prefillChat?.job === job;
  store.setState({ prefillChat: { job, user, assistant, prefix } });
  let cursor = 0;
  try {
    while (owns() && matches(store.getState(), job)) {
      const batch = await api.readPrefetchChat(job.jobId, job.notebookId, job.sessionId,
        job.baseCanvasRev, job.nextStepNumber, cursor);
      const live = store.getState();
      if (!batch || !owns() || !matches(live, job) || prefillPairPrefix(live) !== prefix) return;
      assistant = appendEntries(assistant, batch.entries);
      if (batch.ready) {
        assistant.thinkingDurationSec = batch.thinkingDurationSec;
        const chatItems = [...withoutMatchingPrefill(live.chatItems, prefix, job.prompt), user, assistant];
        const sessions = live.doc.sessions.map(lesson => lesson.id === job.sessionId
          ? { ...lesson, messages: chatItems, updatedAt: new Date().toISOString() } : lesson);
        const doc = { ...live.doc, sessions };
        store.setState({ doc, chatItems, prefillChat: null });
        void api.saveDocument(doc);
        return;
      }
      if (batch.cursor <= cursor) return;
      cursor = batch.cursor;
      store.setState({ prefillChat: { job, user, assistant, prefix } });
      // The IPC sleeps until new data arrives. Batch fast token streams.
      await new Promise(resolve => setTimeout(resolve, 120));
    }
  } catch {
    // Losing the drawer connection must never restart the model or block Next.
    console.warn('[prefetch] classroom transcript unavailable');
    if (lastJob.get(store) === job.jobId) lastJob.delete(store);
  } finally {
    if (owns()) store.setState({ prefillChat: null });
  }
}
