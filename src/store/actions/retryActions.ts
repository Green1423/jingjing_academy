/** 全局“联网操作失败可重试”状态：保存最近一次失败动作的可重放入口。 */
import type { AcademyStore, RetryPrompt } from '../types';
import type { StoreActionContext } from '../actionContext';

let nextRetryId = 1;

export const createRetryActions = ({ set, get }: StoreActionContext): Pick<
  AcademyStore,
  | 'offerRetry'
  | 'clearRetry'
  | 'retryLastAction'
> => ({
  offerRetry: (label, action, chat) => {
    const prompt: RetryPrompt = { id: nextRetryId++, label, run: action, chat };
    set({ retryPrompt: prompt });
    return prompt;
  },

  clearRetry: () => {
    set({ retryPrompt: null });
  },

  retryLastAction: async (expectedId) => {
    const retry = get().retryPrompt;
    if (!retry || get().retryBusy || (expectedId !== undefined && expectedId !== retry.id)) return;
    // The banner is disabled while a turn/TTS is active; this is a second line of defense
    // for programmatic calls and rapid double-clicks.
    if (get().isRunning || get().conciergeRunning || get().isTtsSpeaking) return;
    set({ retryBusy: true });
    let threw = false;
    try {
      await retry.run();
    } catch (err) {
      // All retry closures are expected to catch their own failures and re-offer; keep
      // the prompt if an unexpected error slips through instead of losing the retry.
      threw = true;
      console.warn('[retry] 重试动作未捕获错误:', err);
    }
    set((s) => ({
      retryBusy: false,
      // A failed/aborted retry registers a fresh prompt object (different identity), so
      // only clear when the run did not re-offer and the original prompt is still current.
      ...(!threw && s.retryPrompt === retry ? { retryPrompt: null } : {}),
    }));
  },
});
