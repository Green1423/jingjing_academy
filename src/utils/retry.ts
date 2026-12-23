/** Shared retry helpers: automatic backoff for idempotent queries, plus UI retry labels. */
import type { MessageTimelineEntry } from '@/types/models';

/** Delays before the 1st and 2nd automatic retry (3 attempts total, ~1.1s added worst case). */
const AUTO_RETRY_DELAYS_MS = [300, 800] as const;

export const RETRY_LABEL_SEND_PROMPT = '重新发送这条消息';
export const RETRY_LABEL_NEXT_STEP = '继续下一步讲解';

export function isChatRetryLabel(label: string | null | undefined): boolean {
  return label === RETRY_LABEL_SEND_PROMPT || label === RETRY_LABEL_NEXT_STEP;
}

/** Adds the global RetryBanner hint to an existing failure toast. */
export function withRetryHint(message: string): string {
  return `${message}（可点「重试」）`;
}

export interface RetryContinuationPlan {
  /** True when there is useful model-visible progress to continue from. */
  continuation: boolean;
  hasPartialText: boolean;
  hasToolProgress: boolean;
  text: string;
  reasoning: string;
  timeline: MessageTimelineEntry[];
}

interface RetryableAssistantShape {
  id: string;
  role?: string;
  text: string;
  reasoning?: string;
  timeline?: MessageTimelineEntry[];
}

/**
 * Inspect a failed assistant turn without mutating it. A retry with existing
 * prose/tool progress keeps that work and asks the model to continue; only a
 * warning with no progress (or reasoning-only content) is a clean replay.
 * The terminal failure warning is stripped from the continuation prefix.
 */
export function planRetryContinuation(
  failed: RetryableAssistantShape | undefined,
  warning?: string,
): RetryContinuationPlan {
  const empty: RetryContinuationPlan = {
    continuation: false,
    hasPartialText: false,
    hasToolProgress: false,
    text: '',
    reasoning: '',
    timeline: [],
  };
  if (!failed || failed.role === 'user' || failed.role === 'tool') return empty;
  const warningText = (warning ?? '').trim().replace(/^⚠️\s*/, '');
  const isWarningEntry = (entry: MessageTimelineEntry): boolean => {
    if (entry.kind !== 'text') return false;
    const value = entry.text.trim();
    if (warningText && (value === `⚠️ ${warningText}` || value === warningText)) return true;
    return value.startsWith('⚠️');
  };

  let timeline = [...(failed.timeline ?? [])];
  let legacyText = failed.text ?? '';
  if (timeline.length > 0) {
    const last = timeline[timeline.length - 1];
    if (last && last.kind === 'text' && isWarningEntry(last)) {
      timeline = timeline.slice(0, -1);
    }
  } else {
    const value = legacyText.trim();
    const warningOnly =
      !value ||
      (warningText !== '' && (value === warningText || value === `⚠️ ${warningText}`)) ||
      value.startsWith('⚠️');
    legacyText = warningOnly ? '' : legacyText;
    if (legacyText.trim()) timeline = [{ kind: 'text', text: legacyText }];
  }

  const text = timeline
    .filter((entry): entry is Extract<MessageTimelineEntry, { kind: 'text' }> => entry.kind === 'text')
    .map((entry) => entry.text)
    .join('');
  const reasoningTimeline = timeline
    .filter((entry): entry is Extract<MessageTimelineEntry, { kind: 'reasoning' }> => entry.kind === 'reasoning')
    .map((entry) => entry.text)
    .join('');
  const reasoning = reasoningTimeline || failed.reasoning || '';
  const hasPartialText = text.trim().length > 0;
  const hasToolProgress = timeline.some((entry) => entry.kind === 'tool');
  const continuation = hasPartialText || hasToolProgress;
  if (!continuation) return empty;
  return { continuation, hasPartialText, hasToolProgress, text, reasoning, timeline };
}

/** Restore only the kept partial prefix/timeline on the same failed assistant row. */
export function restoreAssistantForRetryContinuation<T extends RetryableAssistantShape>(
  messages: readonly T[],
  assistantId: string,
  plan: RetryContinuationPlan,
): T[] {
  return messages.map((message) => {
    if (message.id !== assistantId || message.role === 'user' || message.role === 'tool') {
      return message;
    }
    return {
      ...message,
      text: plan.text,
      isError: undefined,
      reasoning: plan.reasoning || undefined,
      timeline: plan.timeline,
    } as T;
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Runs an idempotent operation, retrying only after failures. Re-throws the original
 * error untouched once the retry budget is exhausted, so callers keep their existing
 * catch/toast semantics. Non-idempotent calls must NOT use this helper.
 */
export async function retryWithBackoff<T>(
  operation: () => Promise<T>,
  delaysMs: readonly number[] = AUTO_RETRY_DELAYS_MS,
): Promise<T> {
  let retryIndex = 0;
  for (;;) {
    try {
      return await operation();
    } catch (error) {
      if (retryIndex >= delaysMs.length) throw error;
      const delay = delaysMs[retryIndex];
      retryIndex += 1;
      await sleep(delay);
    }
  }
}
