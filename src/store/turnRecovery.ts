import type { SessionMessage, TurnRecovery } from '@/types/models';
import { failAssistantMessage, finalizeAssistantPendingTools } from '@/utils/messageTimeline';
import { RETRY_LABEL_NEXT_STEP, RETRY_LABEL_SEND_PROMPT } from '@/utils/retry';
import * as api from '@/api/kernel';
import type { StoreActionContext } from './actionContext';
import { conciergeTurnKey, sessionTurnKey } from './documentHelpers';

const interruption = '应用退出，回复中断。';

export function newAttemptId() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function clearRecovery(messages: SessionMessage[], assistantId?: string) {
  return messages.map(row => row.turnRecovery && (!assistantId || row.id === assistantId)
    ? { ...row, turnRecovery: undefined } : row);
}

function keyOf(turn: TurnRecovery) {
  return 'sessionId' in turn ? sessionTurnKey(turn.notebookId, turn.sessionId)
    : conciergeTurnKey(turn.notebookId, turn.conciergeSessionId);
}

function latestTurn(messages: readonly SessionMessage[], key: string) {
  let index = messages.length - 1;
  while (index >= 0) {
    const row = messages[index];
    if (row.role === 'tool') index--;
    else if (row.id.startsWith('sys-a-') && !row.turnRecovery &&
      messages[index - 1]?.id.startsWith('sys-u-') && messages[index - 1].text.startsWith('【系统事件】')) index -= 2;
    else break;
  }
  const assistant = messages[index];
  const turn = assistant?.turnRecovery;
  if (!turn || typeof turn !== 'object' || keyOf(turn) !== key ||
      assistant.role !== 'assistant' || assistant.id !== turn.assistantId ||
      messages[index - 1]?.role !== 'user' || messages[index - 1].id !== turn.userMessageId ||
      typeof turn.attemptId !== 'string' || typeof turn.preparedPrompt !== 'string' || !Array.isArray(turn.images) ||
      (turn.failureWarning !== undefined && typeof turn.failureWarning !== 'string') ||
      !turn.images.every(image => typeof image?.mediaType === 'string' && typeof image.base64Data === 'string') ||
      ('sessionId' in turn
        ? typeof turn.isNextStep !== 'boolean' || typeof turn.requireStepCommit !== 'boolean' ||
          !(turn.branchStep === null || Number.isInteger(turn.branchStep))
        : !Array.isArray(turn.savedSourceRefs))) return;
  return turn;
}

export function offerTurnRetry(get: StoreActionContext['get'], turn: TurnRecovery) {
  const turnKey = keyOf(turn);
  const label = 'sessionId' in turn
    ? turn.isNextStep ? RETRY_LABEL_NEXT_STEP : RETRY_LABEL_SEND_PROMPT
    : '重新发送管家消息';
  get().offerRetry(label, async () => {
    const state = get();
    if (state.doc.id !== turn.notebookId || state.runningTurns[turnKey]) {
      offerTurnRetry(get, turn);
      if (state.doc.id !== turn.notebookId) state.showToast('请先返回原笔记本，再重试这条消息');
      return;
    }
    const rows = 'sessionId' in turn
      ? state.doc.sessions.find(session => session.id === turn.sessionId)?.messages
      : state.doc.conciergeSessions?.find(thread => thread.id === turn.conciergeSessionId)?.messages;
    if (latestTurn(rows ?? [], turnKey)?.attemptId !== turn.attemptId) {
      state.showToast('这条消息已被替换或删除，无法重试');
      return;
    }
    if ('sessionId' in turn) {
      await state.sendPrompt(turn.preparedPrompt, turn.isNextStep, turn.branchStep,
        undefined, undefined, turn.requireStepCommit, undefined, turn);
    } else {
      await state.sendConciergePrompt(turn.preparedPrompt, undefined, turn);
    }
  }, { turnKey, assistantId: turn.assistantId });
}

export function reopenTurn(messages: readonly SessionMessage[], key: string, stepCount = 0) {
  const turn = latestTurn(messages, key);
  if (!turn) return;
  if ('sessionId' in turn && stepCount > turn.initialStepCount) {
    return { messages: clearRecovery(finalizeAssistantPendingTools(messages, turn.assistantId), turn.assistantId) };
  }
  const failed = messages.find(row => row.id === turn.assistantId)?.isError;
  return {
    messages: failed ? [...messages] : failAssistantMessage(messages, turn.assistantId, interruption),
    turn: failed ? turn : { ...turn, failureWarning: interruption },
  };
}

const active = new Map<string, { flush: () => void; stop: () => void }>();
const writes = new Set<Promise<void>>();

export function turnReply(assistantId?: string) {
  let current: SessionMessage | undefined;
  let detached = false;
  let queued: { turn: TurnRecovery; row: SessionMessage; stopped: boolean } | undefined;
  let saving = false;
  async function drain() {
    saving = true;
    try {
      while (queued) {
        const job = queued;
        queued = undefined;
        await api.saveTurnProgress(job.turn, job.row, job.stopped);
      }
    } finally {
      saving = false;
    }
  }
  return {
    update(messages: SessionMessage[] | undefined, apply: (rows: SessionMessage[]) => SessionMessage[]) {
      if (!messages) {
        if (current) current = apply([current])[0];
        detached = true;
        return [];
      }
      const rows = detached && current
        ? messages.map(row => row.id === current?.id ? current : row)
        : messages;
      detached = false;
      const updated = apply(rows);
      let index = updated.length - 1;
      while (index >= 0 && (assistantId ? updated[index].id !== assistantId : updated[index].role === 'tool')) index--;
      current = updated[index];
      return updated;
    },
    save(turn: TurnRecovery, stopped = false) {
      if (!current || current.id !== turn.assistantId || (!stopped && !current.turnRecovery)) return;
      queued = { turn, row: current, stopped };
      if (saving) return;
      const write = drain();
      writes.add(write);
      void write.finally(() => writes.delete(write));
    },
  };
}

export function trackTurn(
  key: string, flushDeltas: () => void, saveProgress: () => void, stopTurn: () => void,
) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let first = true;
  function dispose() {
    clearTimeout(timer);
    if (active.get(key) === tracker) active.delete(key);
  }
  function flush() {
    if (!timer || active.get(key) !== tracker) return;
    clearTimeout(timer);
    timer = undefined;
    first = false;
    flushDeltas();
    saveProgress();
  }
  const tracker = {
    flush, dispose,
    schedule() {
      if (!timer && active.get(key) === tracker) timer = setTimeout(flush, first ? 200 : 1000);
    },
    stop() {
      dispose();
      flushDeltas();
      stopTurn();
    },
  };
  active.set(key, tracker);
  return tracker;
}

export function stopTrackedTurns(key: string | null) {
  if (key) active.get(key)?.stop();
  else for (const tracker of active.values()) tracker.stop();
}

export function flushTurnProgress() {
  for (const tracker of active.values()) tracker.flush();
  const prefill = api.flushPrefetchChat().catch(error => console.error('保存预填进度失败', error));
  return Promise.all([api.flushDocumentSaves(), prefill, ...writes]);
}
