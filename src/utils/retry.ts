/** Shared retry helpers: automatic backoff for idempotent queries, plus UI retry labels. */

/** Delays before the 1st and 2nd automatic retry (3 attempts total, ~1.1s added worst case). */
export const AUTO_RETRY_DELAYS_MS = [300, 800] as const;

export const RETRY_LABEL_SEND_PROMPT = '重新发送这条消息';
export const RETRY_LABEL_NEXT_STEP = '继续下一步讲解';

export function isChatRetryLabel(label: string | null | undefined): boolean {
  return label === RETRY_LABEL_SEND_PROMPT || label === RETRY_LABEL_NEXT_STEP;
}

/** Adds the global RetryBanner hint to an existing failure toast. */
export function withRetryHint(message: string): string {
  return `${message}（可点底部重试）`;
}

export function sleep(ms: number): Promise<void> {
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
