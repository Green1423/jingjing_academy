import { useCallback, useLayoutEffect, useRef } from 'react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { withRetryHint } from '@/utils/retry';

export function useVoiceTranscription(
  owner: unknown,
  onText: (text: string) => void,
  setTranscribing: (busy: boolean) => void,
) {
  const generation = useRef(0);
  const retryId = useRef<number | null>(null);
  const receive = useRef(onText);
  useLayoutEffect(() => { receive.current = onText; }, [onText]);

  const discard = useCallback(() => {
    generation.current++;
    const store = useAcademyStore.getState();
    if (retryId.current === store.retryPrompt?.id) store.clearRetry();
    retryId.current = null;
  }, []);
  useLayoutEffect(() => discard, [owner, discard]);

  const transcribe = async (wav: Uint8Array) => {
    const run = generation.current;
    const isCurrent = () => run === generation.current;
    const { transcribeWav, showToast, offerRetry } = useAcademyStore.getState();
    const attempt = async () => {
      let text: string | null;
      try {
        text = await transcribeWav(wav, isCurrent);
      } catch (error) {
        if (!isCurrent()) return;
        showToast(withRetryHint(`语音识别失败：${String(error)}`));
        const retry = offerRetry('重新转写语音', async () => {
          if (!isCurrent()) return;
          setTranscribing(true);
          try {
            await attempt();
          } finally {
            if (isCurrent()) setTranscribing(false);
          }
        });
        retryId.current = retry.id;
        return;
      }
      if (text && isCurrent()) receive.current(text);
    };
    await attempt();
  };

  return { transcribe, discard };
}
