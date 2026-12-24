/** 同一个 store 的通知、过期计时器与重试入口共享生命周期。 */
import type { AcademyStore, RetryPrompt } from '../types';
import type { StoreActionContext } from '../actionContext';
import { isFailureToast } from '../../utils/retry.ts';

export const createRetryActions = ({ set, get }: StoreActionContext): Pick<
  AcademyStore,
  | 'showToast'
  | 'offerRetry'
  | 'clearRetry'
  | 'retryLastAction'
> => {
  let generation = 0;
  let runningId: number | undefined;
  let toastOwner: number | undefined;
  let toastTimer: ReturnType<typeof setTimeout> | undefined;

  function cancelToast() {
    clearTimeout(toastTimer);
    toastTimer = undefined;
    toastOwner = undefined;
  }

  return {
    showToast: (msg, retryId) => {
      if (retryId !== undefined && get().retryPrompt?.id !== retryId) return;
      cancelToast();
      toastOwner = retryId;
      toastTimer = setTimeout(() => {
        toastTimer = undefined;
        toastOwner = undefined;
        if (get().toastMessage === msg) set({ toastMessage: null });
      }, 3200);
      set({ toastMessage: msg });
    },

    offerRetry: (label, run, chat) => {
      const prompt: RetryPrompt = { id: ++generation, label, run, chat };
      // Failure handlers show the error immediately before offering its action.
      // Any later standalone toast (even with identical text) drops this link.
      if (toastOwner === undefined && isFailureToast(get().toastMessage)) toastOwner = prompt.id;
      set({ retryPrompt: prompt });
      return prompt;
    },

    clearRetry: () => {
      generation++;
      set({ retryPrompt: null });
    },

    retryLastAction: async (expectedId) => {
      const { retryPrompt: retry, retryBusy, isRunning, conciergeRunning, isTtsSpeaking } = get();
      if (!retry || retryBusy || isRunning || conciergeRunning || isTtsSpeaking) return;
      if (expectedId !== undefined && expectedId !== retry.id) return;

      const dismissToast = toastOwner === retry.id;
      if (dismissToast) cancelToast();
      runningId = retry.id;
      set({ retryBusy: true, retryPrompt: null, ...(dismissToast && { toastMessage: null }) });
      try {
        await retry.run();
      } catch (err) {
        console.warn('[retry] 重试动作未捕获错误:', err);
        // Most actions re-offer their own failure. Respect dismissal, replacement
        // and notebook resets if an unexpected rejection arrives afterwards.
        if (generation === retry.id && get().retryBusy) {
          const next = { ...retry, id: ++generation };
          set({ retryPrompt: next });
          if (!get().toastMessage) get().showToast('重试失败，请稍后再试', next.id);
        }
      } finally {
        if (runningId === retry.id) {
          runningId = undefined;
          if (get().retryBusy) set({ retryBusy: false });
        }
      }
    },
  };
};
