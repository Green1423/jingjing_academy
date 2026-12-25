/** Shared retry helpers: automatic backoff for idempotent queries, plus UI retry labels. */
import type { MessageTimelineEntry, RuntimeConfig, TurnRecovery } from '@/types/models';
import { assistantEntries } from './messageTimeline.ts';

/** Delays before the 1st and 2nd automatic retry (3 attempts total, ~1.1s added worst case). */
const AUTO_RETRY_DELAYS_MS = [300, 800] as const;

export const RETRY_LABEL_SEND_PROMPT = '重新发送这条消息';
export const RETRY_LABEL_NEXT_STEP = '继续下一步讲解';

/** A retry may coexist with unrelated success notifications, e.g. copying text. */
export function isFailureToast(message: string | null): boolean {
  return !!message && /失败|错误|出错|无法|超时|异常|不支持|未完成|未能|不可用|可点「重试」|\b(?:error|failed|failure|timeout)\b/i.test(message);
}

export function isChatRetryLabel(label: string | null | undefined): boolean {
  return label === RETRY_LABEL_SEND_PROMPT || label === RETRY_LABEL_NEXT_STEP;
}

/** Adds the global RetryBanner hint to an existing failure toast. */
export function withRetryHint(message: string): string {
  return `${message}（可点「重试」）`;
}

export interface RetryContinuationPlan {
  continuation: boolean;
  hasPartialText: boolean;
  hasToolProgress: boolean;
  text: string;
  reasoning: string;
  timeline: MessageTimelineEntry[];
}

/** Keep the chain across multiple interruptions, but never carry a draft to a
 * different provider/model. Older clients restarted each attempt independently. */
export function thinkingCheckpoint(
  { provider, model }: Pick<RuntimeConfig, 'provider' | 'model'>,
  previous?: TurnRecovery,
  plan?: RetryContinuationPlan | null,
): NonNullable<TurnRecovery['thinkingCheckpoint']> {
  if (!previous || !plan) return { provider, model, start: 0 };
  const saved = previous.thinkingCheckpoint;
  const { timeline } = plan;
  let start = timeline.length;
  if (saved) {
    if (provider === saved.provider && model === saved.model &&
        Number.isSafeInteger(saved.start) && saved.start >= 0 && saved.start <= timeline.length) {
      start = saved.start;
    }
  } else {
    // A legacy record has no reliable link between attempts. Only use the last one.
    for (let i = timeline.length - 1; i >= 0; i--) {
      const entry = timeline[i];
      if (entry.kind === 'failure' || (entry.kind === 'text' && !entry.text.trim())) continue;
      if (entry.kind === 'reasoning') start = i;
      break;
    }
  }
  return { provider, model, start };
}

interface RetryableAssistantShape {
  id: string;
  role?: string;
  isError?: boolean;
  text: string;
  reasoning?: string;
  timeline?: MessageTimelineEntry[];
}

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

  const timeline = [...assistantEntries(failed)];
  const last = timeline.at(-1);
  if (last && (isWarningEntry(last) || (last.kind === 'system' && (failed.isError || last.text === warningText)))) {
    timeline[timeline.length - 1] = { kind: 'failure', text: last.text.trim().replace(/^⚠️\s*/, '') };
  }

  const text = timeline
    .filter((entry): entry is Extract<MessageTimelineEntry, { kind: 'text' }> => entry.kind === 'text')
    .map((entry) => entry.text)
    .join('');
  const reasoningTimeline = timeline
    .filter((entry): entry is Extract<MessageTimelineEntry, { kind: 'reasoning' }> => entry.kind === 'reasoning')
    .map((entry) => entry.text)
    .join('\n\n');
  const reasoning = reasoningTimeline || failed.reasoning || '';
  const hasPartialText = text.trim().length > 0;
  const hasToolProgress = timeline.some((entry) => entry.kind === 'tool');
  const continuation = hasPartialText || hasToolProgress;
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
      thinkingDurationSec: undefined,
      timeline: plan.timeline.at(-1)?.kind === 'failure'
        ? plan.timeline
        : [...plan.timeline, { kind: 'failure', text: '上次回复中断。' }],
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
