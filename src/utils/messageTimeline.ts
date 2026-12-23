import type { ChatDrawerItem, MessageTimelineEntry, RuntimeEvent, SessionMessage } from '@/types/models';

/**
 * Timeline helpers for assistant turns.
 *
 * The legacy `text`/`reasoning` fields remain the aggregated values used by
 * copy/TTS/retry and by old persisted messages.  `timeline` records the exact
 * order in which reasoning, body text and tool calls arrived so the UI can
 * render them chronologically.
 */

export function assistantEntries(message: Pick<SessionMessage, 'text' | 'reasoning' | 'timeline'>): MessageTimelineEntry[] {
  if (message.timeline?.length) return message.timeline;
  const entries: MessageTimelineEntry[] = [];
  if (message.reasoning) entries.push({ kind: 'reasoning', text: message.reasoning });
  if (message.text) entries.push({ kind: 'text', text: message.text });
  return entries;
}

export function appendTimelineDelta(
  timeline: MessageTimelineEntry[] | undefined,
  kind: 'reasoning' | 'text',
  delta: string,
): MessageTimelineEntry[] {
  const next = timeline ? [...timeline] : [];
  const last = next[next.length - 1];
  if (last && last.kind === kind) {
    next[next.length - 1] = { ...last, text: last.text + delta };
  } else if (delta) {
    next.push({ kind, text: delta });
  }
  return next;
}

export function upsertTimelineToolStart(
  timeline: MessageTimelineEntry[] | undefined,
  toolCallId: string,
  toolName: string,
): MessageTimelineEntry[] {
  const next = timeline ? [...timeline] : [];
  const index = next.findIndex((entry) => entry.kind === 'tool' && entry.toolCallId === toolCallId);
  const entry: MessageTimelineEntry = {
    kind: 'tool',
    toolCallId,
    toolName,
    text: '',
    pending: true,
  };
  if (index >= 0) {
    next[index] = { ...entry, text: '', pending: true };
  } else {
    next.push(entry);
  }
  return next;
}

export function upsertTimelineToolFinish(
  timeline: MessageTimelineEntry[] | undefined,
  outcome: { toolCallId: string; toolName: string; content: string; isError: boolean },
): MessageTimelineEntry[] {
  const next = timeline ? [...timeline] : [];
  const index = next.findIndex((entry) => entry.kind === 'tool' && entry.toolCallId === outcome.toolCallId);
  const entry: MessageTimelineEntry = {
    kind: 'tool',
    toolCallId: outcome.toolCallId,
    toolName: outcome.toolName,
    text: outcome.content,
    isError: outcome.isError,
    pending: false,
  };
  if (index >= 0) {
    next[index] = entry;
  } else {
    // A tool may finish without us seeing tool-started (e.g. replayed prefetch events).
    next.push(entry);
  }
  return next;
}

/** Keep legacy standalone rows in sync with the ordered assistant timeline on replay. */
export function applyToolEvent(
  messages: readonly SessionMessage[],
  assistantId: string,
  event: Extract<RuntimeEvent, { type: 'tool-started' | 'tool-finished' }>,
  prefix: 't-' | 'cm-t-' | 'sys-t-',
): SessionMessage[] {
  const next = messages.map(message => {
    if (message.id !== assistantId || message.role !== 'assistant') return message;
    const timeline = event.type === 'tool-started'
      ? upsertTimelineToolStart(message.timeline, event.id, event.name)
      : upsertTimelineToolFinish(message.timeline, event.outcome);
    return { ...message, timeline };
  });
  if (event.type === 'tool-started') return next;
  const { toolCallId, toolName, content, isError } = event.outcome;
  const id = prefix + toolCallId;
  const index = next.findIndex(row => row.role === 'tool' && row.id === id);
  next[index < 0 ? next.length : index] = {
    id, role: 'tool', toolName, text: content, isError,
    createdAt: next[index]?.createdAt ?? new Date().toISOString(),
  };
  return next;
}

/**
 * Close tool entries that were still streaming/executing when a turn ended in an
 * error or abort, so the UI never shows a permanently pulsing “执行中…” row.
 */
export function finalizePendingTimelineTools(
  timeline: MessageTimelineEntry[] | undefined,
  message = '工具调用已中断，未返回结果。',
): MessageTimelineEntry[] | undefined {
  if (!timeline?.some((entry) => entry.kind === 'tool' && entry.pending)) return timeline;
  return timeline.map((entry) =>
    entry.kind === 'tool' && entry.pending
      ? { ...entry, pending: false, isError: true, text: entry.text || message }
      : entry,
  );
}

/**
 * Close any still-pending tool entries on one assistant message without adding
 * a visible warning. Aborted turns use this to settle their tool rows while
 * keeping whatever partial prose/reasoning was already received.
 */
export function finalizeAssistantPendingTools(
  messages: readonly SessionMessage[],
  assistantId: string,
  interruptedToolMessage = '工具调用已中止，未返回结果。',
): SessionMessage[] {
  return messages.map((message) => {
    if (message.id !== assistantId || message.role !== 'assistant') return message;
    const timeline = finalizePendingTimelineTools(message.timeline, interruptedToolMessage);
    return timeline === message.timeline ? message : { ...message, timeline };
  });
}

/**
 * Terminal failure for one assistant message: settle pending tools first, then
 * put the warning in both the aggregated `text` and the ordered timeline. The
 * latter keeps the error visible in UIs that prefer timeline entries whenever
 * any partial reasoning/text has already streamed in.
 */
export function failAssistantMessage(
  messages: readonly SessionMessage[],
  assistantId: string,
  warning: string,
  interruptedToolMessage = '工具调用因错误中断，未返回结果。',
): SessionMessage[] {
  const warningText = warning.startsWith('⚠️') ? warning : `⚠️ ${warning}`;
  return messages.map((message) => {
    if (message.id !== assistantId || message.role !== 'assistant') return message;
    const entries = assistantEntries(message);
    const timeline = finalizePendingTimelineTools(entries, interruptedToolMessage) ?? entries;
    const last = timeline.at(-1);
    const alreadyWarned = last?.kind === 'text' && last.text === warningText;
    return {
      ...message,
      isError: true,
      text: message.text.trim()
        ? alreadyWarned ? message.text : `${message.text}\n\n${warningText}`
        : warningText,
      timeline: alreadyWarned ? timeline : [...timeline, { kind: 'text' as const, text: warningText }],
    };
  });
}

/**
 * Prepare a failed assistant turn for an id-preserving retry. The new attempt
 * streams into an empty timeline, so standalone tool rows owned by the failed
 * attempt must be removed as well; otherwise they outlive the reset timeline
 * and duplicate/stale tool output remains visible after the retry.
 */
export function resetAssistantForRetry(
  messages: readonly SessionMessage[],
  assistantId: string,
  standaloneToolPrefix = 't-',
): SessionMessage[] {
  const failed = messages.find(
    (message) => message.id === assistantId && message.role === 'assistant',
  );
  const staleToolRowIds = failed
    ? timelineToolRowIds([failed], standaloneToolPrefix)
    : new Set<string>();
  return messages
    .filter((message) => !(message.role === 'tool' && staleToolRowIds.has(message.id)))
    .map((message) => {
      if (message.id !== assistantId || message.role !== 'assistant') return message;
      return {
        ...message,
        text: '',
        reasoning: '',
        isError: undefined,
        timeline: [],
        thinkingDurationSec: undefined,
        launchedStage: undefined,
        isLessonCompleted: undefined,
        nextSuggestions: undefined,
      };
    });
}

/**
 * Tool messages that are represented inside an assistant's timeline.  The
 * standalone `role: 'tool'` items must be hidden when rendering the timeline
 * to avoid showing each tool call twice.
 */
export function timelineToolRowIds(
  items: ReadonlyArray<Pick<ChatDrawerItem, 'timeline'>>,
  prefix = 't-',
): Set<string> {
  const ids = new Set<string>();
  for (const item of items) {
    for (const entry of item.timeline ?? []) {
      if (entry.kind === 'tool') ids.add(`${prefix}${entry.toolCallId}`);
    }
  }
  return ids;
}
