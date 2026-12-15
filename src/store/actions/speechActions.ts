/** 语音动作：朗读、停止、转写、语音配置与缓存。（自 useAcademyStore.ts 原样拆分，动作体保持原逻辑） */
import { playBase64Audio, stopActiveAudio } from '@/utils/audio';
import { withRetryHint } from '@/utils/retry';
import * as api from '@/api/kernel';
import type { AcademyStore } from '../types';
import type { StoreActionContext } from '../actionContext';

export const createSpeechActions = ({ set, get }: StoreActionContext): Pick<
  AcademyStore,
  | 'updateSpeechConfigPartial'
  | 'clearSpeechCacheNow'
  | 'stopSpeaking'
  | 'speakText'
  | 'transcribeWav'
  | 'compactNow'
> => ({
  updateSpeechConfigPartial: async (patch) => {
    const next = { ...get().speechConfig, ...patch };
    set({ speechConfig: next });
    await api.updateSpeechConfig(next);
  },

  clearSpeechCacheNow: async () => {
    const stats = await api.clearSpeechCache();
    set({ speechCacheStats: stats });
    get().showToast('已清空本地语音缓存');
  },

  stopSpeaking: () => {
    stopActiveAudio();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    set({ isTtsSpeaking: false });
  },

  speakText: async (text) => {
    const clean = text
      .replace(/\$\$[\s\S]*?\$\$/g, ' ')
      .replace(/\$[^$\n]+\$/g, ' ')
      .replace(/[$#*`>]/g, '')
      .trim();
    if (!clean) return false;

    const speakWebFallback = (): Promise<boolean> =>
      new Promise<boolean>((resolve) => {
        if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
          resolve(false);
          return;
        }
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(clean);
        u.lang = 'zh-CN';
        u.onend = () => resolve(true);
        u.onerror = () => resolve(false);
        window.speechSynthesis.speak(u);
      });

    const offerTtsRetry = () => {
      get().offerRetry('重试语音朗读（TTS）', async () => {
        await get().speakText(text);
      });
    };

    set({ isTtsSpeaking: true });
    try {
      if (!api.isTauriRuntime()) {
        return await speakWebFallback();
      }
      try {
        const res = await api.synthesizeSpeech(clean, get().speechConfig.ttsVoice);
        // Cache statistics are informational only; a stats failure must never make a
        // successfully synthesized utterance fall back to the OS voice.
        void api
          .getSpeechCacheStats()
          .then((stats) => set({ speechCacheStats: stats }))
          .catch(() => undefined);
        const played = await playBase64Audio(res.audioBase64, res.mimeType);
        if (!played) {
          get().showToast(
            withRetryHint(`TTS 音频播放失败（${res.provider}），已回退为系统朗读`),
          );
          offerTtsRetry();
          return await speakWebFallback();
        }
        return true;
      } catch (e) {
        get().showToast(withRetryHint(`TTS API 回退本地朗读：${String(e)}`));
        offerTtsRetry();
        return await speakWebFallback();
      }
    } finally {
      set({ isTtsSpeaking: false });
    }
  },

  transcribeWav: async (wav) => {
    if (!api.isTauriRuntime()) {
      get().showToast('浏览器预览模式暂不可调用 Rust ASR，请使用桌面端');
      return null;
    }
    try {
      const res = await api.transcribeAudio(wav);
      // Cache statistics are informational only: a stats failure must not turn a
      // successful (potentially billed) transcription into an ASR retry.
      void api
        .getSpeechCacheStats()
        .then((stats) => set({ speechCacheStats: stats }))
        .catch(() => undefined);
      get().showToast(res.cached ? 'ASR 命中本地缓存' : `ASR 转写完成（${res.provider}）`);
      return res.text;
    } catch (e) {
      get().showToast(withRetryHint(`语音识别失败：${String(e)}`));
      get().offerRetry('重新转写语音', async () => {
        await get().transcribeWav(wav);
      });
      return null;
    }
  },

  compactNow: async () => {
    try {
      const report = await api.compactSession(get().doc.id, get().activeSessionId);
      get().showToast(
        report.shadowedMessages > 0
          ? `上下文已压缩（收拢 ${report.shadowedMessages} 条记录，剩余 ${report.remainingMessages} 条）`
          : report.summaryPreview,
      );
    } catch (e) {
      get().showToast(withRetryHint(`压缩失败：${String(e)}`));
      get().offerRetry('重新压缩上下文', async () => {
        await get().compactNow();
      });
    }
  },
});
