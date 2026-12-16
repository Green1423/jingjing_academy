/** 语音动作：朗读、停止、转写、语音配置与缓存。（自 useAcademyStore.ts 原样拆分，动作体保持原逻辑） */
import { playBase64Audio, stopActiveAudio } from '@/utils/audio';
import { splitNarrationSegments, stripCompanionTags } from '@/utils/narration';
import { withRetryHint } from '@/utils/retry';
import * as api from '@/api/kernel';
import type { AcademyStore } from '../types';
import type { StoreActionContext } from '../actionContext';

/** Incremented on every new utterance/stop so stale chunk loops end silently. */
let speechRunGeneration = 0;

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
    speechRunGeneration += 1;
    stopActiveAudio();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    set({ isTtsSpeaking: false, lessonNarrationPending: false });
  },

  speakText: async (text) => {
    // TTS has its own speech-sized chunking (independent of the bubble's display
    // pages). Audio is synthesized/played sequentially in the background; turning
    // display pages never waits for or drives TTS generation.
    const clean = stripCompanionTags(text)
      .replace(/\$\$[\s\S]*?\$\$/g, ' 公式 ')
      .replace(/\$[^$\n]+\$/g, ' 公式 ')
      .replace(/[$#*`>]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!clean) return false;
    const segments = splitNarrationSegments(clean, 96);
    if (segments.length === 0) return false;

    const speakWebSegment = (segment: string): Promise<boolean> =>
      new Promise<boolean>((resolve) => {
        if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
          resolve(false);
          return;
        }
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(segment);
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

    const runId = ++speechRunGeneration;
    const isCurrent = () => runId === speechRunGeneration;
    set({ isTtsSpeaking: true });
    const clipRequests: Array<Promise<Awaited<ReturnType<typeof api.synthesizeSpeech>>> | undefined> = [];
    const requestClip = (index: number) => {
      if (!clipRequests[index]) {
        const request = api.synthesizeSpeech(segments[index], get().speechConfig.ttsVoice);
        // If playback falls back to system voice, queued requests may be unused.
        // Attach a no-op rejection handler so they can never become unhandled.
        void request.catch(() => undefined);
        clipRequests[index] = request;
      }
      return clipRequests[index]!;
    };
    const speakSystemPages = async (fromIndex: number): Promise<boolean> => {
      for (let index = fromIndex; index < segments.length; index += 1) {
        if (!isCurrent()) return false;
        const ok = await speakWebSegment(segments[index]);
        if (!isCurrent()) return false;
        if (!ok) return false;
      }
      return isCurrent();
    };
    try {
      const useSystemVoice =
        !api.isTauriRuntime() || get().speechConfig.ttsProvider === 'system';
      if (useSystemVoice) return await speakSystemPages(0);
      for (let index = 0; index < segments.length; index += 1) {
        if (!isCurrent()) return false;
        try {
          // Each speech segment is an independent request/cache entry. Start the
          // current segment and generate just the next one ahead in the background
          // while the current clip is downloading/playing.
          const clipPromise = requestClip(index);
          if (index + 1 < segments.length) requestClip(index + 1);
          const res = await clipPromise;
          if (!isCurrent()) return false;
          void api
            .getSpeechCacheStats()
            .then((stats) => set({ speechCacheStats: stats }))
            .catch(() => undefined);
          const played = await playBase64Audio(res.audioBase64, res.mimeType);
          if (!isCurrent()) return false;
          if (!played) {
            get().showToast(withRetryHint(`TTS 音频播放失败（${res.provider}），当前段回退系统朗读`));
            offerTtsRetry();
            return await speakSystemPages(index);
          }
        } catch (e) {
          if (!isCurrent()) return false;
          get().showToast(withRetryHint(`TTS API 回退本地朗读：${String(e)}`));
          offerTtsRetry();
          // Try the system voice for the remaining segments (and let the user retry
          // once the provider is reachable again; cached segments will not be re-billed).
          return await speakSystemPages(index);
        }
      }
      return isCurrent();
    } finally {
      if (isCurrent()) {
        set({ isTtsSpeaking: false });
      }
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
