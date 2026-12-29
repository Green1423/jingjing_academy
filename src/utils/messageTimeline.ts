import type { ChatDrawerItem, MessageTimelineEntry, RuntimeEvent, SessionMessage } from '@/types/models';

/**
 * Timeline helpers for assistant turns.
 *
 * The legacy `text`/`reasoning` fields remain the aggregated values used by
 * copy/TTS/retry and by old persisted messages.  `timeline` records the exact
 * order in which reasoning, body text and tool calls arrived so the UI can
 * render them chronologically.
 */

// Older releases saved a retry instruction between two chunks of the same reply.
const legacyRetryNotice = /^上次回复(?:在思考时)?中断。请从当前进度继续，避免重复已有正文或已完成的操作。(?:上次未提交的 Step 草稿已丢弃，请重新构建。)?$/;

function isLegacyRetryNotice(entry: MessageTimelineEntry) {
  return entry.kind === 'system' && legacyRetryNotice.test(entry.text.trim());
}

export function assistantEntries(message: Pick<SessionMessage, 'text' | 'reasoning' | 'timeline'>): MessageTimelineEntry[] {
  const entries: MessageTimelineEntry[] = [];
  if (!message.timeline?.length) {
    if (message.reasoning) entries.push({ kind: 'reasoning', text: message.reasoning });
    if (message.text) entries.push({ kind: 'text', text: message.text });
    return entries;
  }
  if (!message.timeline.some(isLegacyRetryNotice)) return message.timeline;
  for (const entry of message.timeline) {
    if (isLegacyRetryNotice(entry)) continue;
    const last = entries.at(-1);
    if (entry.kind === 'text' && last?.kind === 'text') {
      entries[entries.length - 1] = { ...last, text: last.text + entry.text };
    } else {
      entries.push(entry);
    }
  }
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

function currentToolIndex(entries: readonly MessageTimelineEntry[], id: string) {
  for (let index = entries.length - 1; index >= 0; index--) {
    const entry = entries[index];
    if (entry.kind === 'failure') break;
    if (entry.kind === 'tool' && entry.toolCallId === id) return index;
  }
  return -1;
}

export function upsertTimelineToolStart(
  timeline: MessageTimelineEntry[] | undefined,
  toolCallId: string,
  toolName: string,
  args?: string,
): MessageTimelineEntry[] {
  const next = timeline ? [...timeline] : [];
  const index = currentToolIndex(next, toolCallId);
  const previous = next[index];
  const entry: MessageTimelineEntry = {
    kind: 'tool',
    toolCallId,
    toolName,
    arguments: args ?? (previous?.kind === 'tool' && previous.pending ? previous.arguments : undefined),
    text: '',
    pending: true,
  };
  if (previous?.kind === 'tool' && previous.pending) {
    next[index] = entry;
  } else {
    next.push(entry);
  }
  return next;
}

export function upsertTimelineToolFinish(
  timeline: MessageTimelineEntry[] | undefined,
  outcome: { toolCallId: string; toolName: string; content: string; isError: boolean; arguments?: string },
): MessageTimelineEntry[] {
  const next = timeline ? [...timeline] : [];
  const index = currentToolIndex(next, outcome.toolCallId);
  const previous = next[index];
  const entry: MessageTimelineEntry = {
    kind: 'tool',
    toolCallId: outcome.toolCallId,
    toolName: outcome.toolName,
    arguments: outcome.arguments ?? (previous?.kind === 'tool' ? previous.arguments : undefined),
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
  event: Extract<RuntimeEvent, { type: 'tool-preparing' | 'tool-started' | 'tool-finished' }>,
  prefix: 't-' | 'cm-t-' | 'sys-t-',
): SessionMessage[] {
  const next = messages.map(message => {
    if (message.id !== assistantId || message.role !== 'assistant') return message;
    const timeline = event.type === 'tool-finished'
      ? upsertTimelineToolFinish(message.timeline, event.outcome)
      : upsertTimelineToolStart(message.timeline, event.id, event.name, event.arguments);
    return { ...message, timeline };
  });
  if (event.type !== 'tool-finished') return next;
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

export function failAssistantMessage(
  messages: readonly SessionMessage[],
  assistantId: string,
  warning: string,
  interruptedToolMessage = '工具调用因错误中断，未返回结果。',
): SessionMessage[] {
  const warningText = warning.replace(/^⚠️\s*/, '').trim() || '回复中断。';
  return messages.map((message) => {
    if (message.id !== assistantId || message.role !== 'assistant') return message;
    const entries = assistantEntries(message);
    const timeline = finalizePendingTimelineTools(entries, interruptedToolMessage) ?? entries;
    const last = timeline.at(-1);
    const alreadyWarned = message.isError && last?.kind === 'failure' && last.text === warningText;
    return {
      ...message,
      isError: true,
      timeline: alreadyWarned ? timeline : [...timeline, { kind: 'failure' as const, text: warningText }],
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

/** Reasoning and tool entries are folded together as one "process" segment. */
export type ProcessEntry = Extract<MessageTimelineEntry, { kind: 'reasoning' | 'tool' }>;

export type AssistantDisplaySegment =
  | { kind: 'process'; entries: ProcessEntry[]; start: number }
  | { kind: 'text'; entry: Extract<MessageTimelineEntry, { kind: 'text' }>; index: number }
  | { kind: 'failure'; entry: Extract<MessageTimelineEntry, { kind: 'failure' }>; index: number }
  | { kind: 'system'; entry: Extract<MessageTimelineEntry, { kind: 'system' }>; index: number };

/**
 * Group contiguous reasoning/tool entries into one foldable process segment.
 * Text, system notices and failure notices stay visible and break the run.
 */
export function groupAssistantTimeline(
  entries: readonly MessageTimelineEntry[],
): AssistantDisplaySegment[] {
  const segments: AssistantDisplaySegment[] = [];
  let current: ProcessEntry[] | null = null;
  let start = 0;
  const flush = () => {
    if (current?.length) segments.push({ kind: 'process', entries: current, start });
    current = null;
  };
  entries.forEach((entry, index) => {
    if (entry.kind === 'reasoning' || entry.kind === 'tool') {
      if (!current) {
        current = [];
        start = index;
      }
      current.push(entry);
      return;
    }
    flush();
    if (entry.kind === 'text') segments.push({ kind: 'text', entry, index });
    else if (entry.kind === 'failure') segments.push({ kind: 'failure', entry, index });
    else segments.push({ kind: 'system', entry, index });
  });
  flush();
  return segments;
}

export interface ProcessSummary {
  reasoningCount: number;
  reasoningChars: number;
  toolCount: number;
  failedCount: number;
  pendingToolCount: number;
  pendingToolName?: string;
}

export function summarizeProcess(entries: readonly ProcessEntry[]): ProcessSummary {
  const summary: ProcessSummary = {
    reasoningCount: 0,
    reasoningChars: 0,
    toolCount: 0,
    failedCount: 0,
    pendingToolCount: 0,
  };
  for (const entry of entries) {
    if (entry.kind === 'reasoning') {
      summary.reasoningCount += 1;
      summary.reasoningChars += entry.text.length;
    } else {
      summary.toolCount += 1;
      if (entry.pending) {
        summary.pendingToolCount += 1;
        summary.pendingToolName = entry.toolName;
      } else if (entry.isError) {
        summary.failedCount += 1;
      }
    }
  }
  return summary;
}

export type StandaloneToolItem = {
  id: string;
  role: string;
  toolName?: string;
  text: string;
  isError?: boolean;
  createdAt?: string;
};

export type ChatDisplaySegment<T> =
  | { kind: 'item'; item: T; index: number }
  | { kind: 'tool-group'; items: T[]; start: number };

/**
 * Legacy standalone `role: 'tool'` rows (not represented in an assistant
 * timeline) are grouped into runs so they can be folded together.
 */
export function groupStandaloneToolItems<T extends StandaloneToolItem>(
  items: readonly T[],
  hiddenToolIds: ReadonlySet<string> = new Set(),
): ChatDisplaySegment<T>[] {
  const segments: ChatDisplaySegment<T>[] = [];
  let current: T[] | null = null;
  let start = 0;
  const flush = () => {
    if (current?.length) segments.push({ kind: 'tool-group', items: current, start });
    current = null;
  };
  items.forEach((item, index) => {
    if (item.role === 'tool') {
      if (hiddenToolIds.has(item.id)) return;
      if (!current) {
        current = [];
        start = index;
      }
      current.push(item);
      return;
    }
    flush();
    segments.push({ kind: 'item', item, index });
  });
  flush();
  return segments;
}
