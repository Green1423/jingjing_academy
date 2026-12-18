/** 语音动作：朗读、停止、转写、语音配置与缓存。（自 useAcademyStore.ts 原样拆分，动作体保持原逻辑） */
import { playBase64Audio, stopActiveAudio } from '@/utils/audio';
import { splitNarrationSegments, stripCompanionTags } from '@/utils/narration';
import {
  BoundedReadScriptCache,
  NARRATION_TTS_SEGMENT_MAX_CHARS,
  normalizeConvertedReadScript,
  prepareFallbackSpeechText,
  type TtsScriptModelConfig,
  ttsScriptCacheKey,
} from '@/utils/ttsReadScript';
import { withRetryHint } from '@/utils/retry';
import * as api from '@/api/kernel';
import type { AcademyStore } from '../types';
import type { StoreActionContext } from '../actionContext';

/** Incremented on every new utterance/stop so stale chunk loops end silently. */
let speechRunGeneration = 0;
/** Disposable derived read scripts only; never parts of model context or the vault. */
const readScriptCache = new BoundedReadScriptCache();
const readScriptInflight = new Map<string, Promise<string>>();
let warnedReadScriptSignature = '';
let narrationPrepareSeq = 0;

/** Deduplicate requests for the same displayed script; failed conversions are retryable. */
function convertReadScriptOnce(key: string, rawNarration: string): Promise<string> {
  const cached = readScriptCache.get(key);
  if (cached) return Promise.resolve(cached);
  const existing = readScriptInflight.get(key);
  if (existing) return existing;
  const request = api.convertTtsReadScript(rawNarration).then((result) => {
    const normalized = normalizeConvertedReadScript(result?.spokenText ?? '');
    if (!normalized) throw new Error('empty read script');
    readScriptCache.set(key, normalized);
    return normalized;
  });
  readScriptInflight.set(key, request);
  void request.finally(() => {
    if (readScriptInflight.get(key) === request) readScriptInflight.delete(key);
  }).catch(() => undefined);
  return request;
}

function scriptConfigSignature(cfg: TtsScriptModelConfig): string {
  return `${cfg.ttsScriptProvider}/${cfg.ttsScriptModel}/${cfg.ttsScriptReasoningEffort}`;
}

export const createSpeechActions = ({ set, get }: StoreActionContext): Pick<
  AcademyStore,
  | 'updateSpeechConfigPartial'
  | 'clearSpeechCacheNow'
  | 'stopSpeaking'
  | 'prepareNarrationRead'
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
    const playback = get().ttsPlayback;
    set({
      isTtsSpeaking: false,
      lessonNarrationPending: false,
      ttsPlayback: playback ? { ...playback, active: false } : null,
    });
  },

  /**
   * Resolve one displayed narration to the read-script shared by the screen and
   * TTS. Runs eagerly for a visible bubble (even when auto-read is off), with a
   * stateless converter call and bounded in-memory reuse. The original bubble
   * in step/message data is never overwritten.
   */
  prepareNarrationRead: async (text) => {
    const rawNarration = stripCompanionTags(text).trim();
    if (!rawNarration) return '';
    const cfg = get().config;
    const signature = scriptConfigSignature(cfg);
    const existing = get().narrationRead;
    if (
      existing?.ready &&
      existing.source === rawNarration &&
      existing.signature === signature
    ) {
      return existing.text;
    }
    const seq = ++narrationPrepareSeq;
    const setReadState = (text: string, converted: boolean, ready: boolean) => {
      if (seq !== narrationPrepareSeq) return;
      set({
        narrationRead: { source: rawNarration, signature, text, converted, ready },
      });
    };
    const key = ttsScriptCacheKey(rawNarration, cfg);
    const cached = readScriptCache.get(key);
    if (cached) {
      setReadState(cached, true, true);
      return cached;
    }
    setReadState(rawNarration, false, false);
    if (!api.isTauriRuntime()) {
      // Browser preview has no background model; both screen and browser TTS
      // use the same deterministic plain-text fallback.
      const fallback = prepareFallbackSpeechText(rawNarration);
      setReadState(fallback, false, true);
      return fallback;
    }
    try {
      const converted = await convertReadScriptOnce(key, rawNarration);
      setReadState(converted, true, true);
      return converted;
    } catch {
      const fallback = prepareFallbackSpeechText(rawNarration);
      setReadState(fallback, false, true);
      return fallback;
    }
  },

  speakText: async (text, startSegment = 0) => {
    // One read-script is shared by display and speech. It is converted once in
    // an isolated background call, split on ONE boundary table, then every
    // spoken segment updates ttsPlayback.segmentIndex so the visible page is
    // exactly the audio segment being read. No independent display timer.
    const rawNarration = stripCompanionTags(text).trim();
    if (!rawNarration) return false;
    const runId = ++speechRunGeneration;
    const isCurrent = () => runId === speechRunGeneration;
    set({ isTtsSpeaking: true });
    const clean = await get().prepareNarrationRead(rawNarration);
    if (!isCurrent()) return false;
    const segments = splitNarrationSegments(clean, NARRATION_TTS_SEGMENT_MAX_CHARS);
    if (segments.length === 0) {
      if (isCurrent()) set({ isTtsSpeaking: false, ttsPlayback: null });
      return false;
    }
    const firstSegment = Math.min(Math.max(0, Math.trunc(startSegment)), segments.length - 1);
    const currentRead = get().narrationRead;
    const signature = scriptConfigSignature(get().config);
    const converted = Boolean(currentRead?.converted && currentRead.signature === signature);
    if (api.isTauriRuntime() && !converted) {
      const warned = signature;
      if (warnedReadScriptSignature !== warned) {
        warnedReadScriptSignature = warned;
        get().showToast('读稿转换模型暂不可用，已按降级读稿同步展示和朗读');
      }
    }
    const markSegment = (index: number, active = true) => {
      if (isCurrent()) set({ ttsPlayback: { source: rawNarration, segmentIndex: index, active } });
    };
    markSegment(firstSegment);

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
        markSegment(index);
        const ok = await speakWebSegment(segments[index]);
        if (!isCurrent()) return false;
        if (!ok) return false;
      }
      return isCurrent();
    };
    try {
      const useSystemVoice =
        !api.isTauriRuntime() || get().speechConfig.ttsProvider === 'system';
      if (useSystemVoice) return await speakSystemPages(firstSegment);
      for (let index = firstSegment; index < segments.length; index += 1) {
        if (!isCurrent()) return false;
        try {
          // Each speech segment is an independent request/cache entry. Start the
          // current segment and generate just the next one ahead in the background
          // while the current clip is downloading/playing.
          markSegment(index);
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
        const playback = get().ttsPlayback;
        set({
          isTtsSpeaking: false,
          ttsPlayback: playback ? { ...playback, active: false } : null,
        });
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
