import type { ChatDrawerItem, MessageTimelineEntry } from '@/types/models';

/**
 * Timeline helpers for assistant turns.
 *
 * The legacy `text`/`reasoning` fields remain the aggregated values used by
 * copy/TTS/retry and by old persisted messages.  `timeline` records the exact
 * order in which reasoning, body text and tool calls arrived so the UI can
 * render them chronologically.
 */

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
