/** 语音动作：朗读、停止、转写、语音配置与缓存。（自 useAcademyStore.ts 原样拆分，动作体保持原逻辑） */
import { getActiveStage } from '@/utils/stepFlow';
import { playBase64Audio, stopActiveAudio } from '@/utils/audio';
import {
  narrationBeatsFromFocus,
  narrationBeatsSource,
  narrationTargetSignature,
  normalizeCompanionRichText,
  splitNarrationSegments,
  stripCompanionTags,
} from '@/utils/narration';
import {
  BoundedReadScriptCache,
  NARRATION_TTS_SEGMENT_MAX_CHARS,
  containsMathFormula,
  normalizeConvertedReadScript,
  readScriptSignature,
  safePrepareFallbackSpeechText,
  type TtsScriptModelConfig,
  ttsScriptCacheKey,
} from '@/utils/ttsReadScript';
import { withRetryHint } from '@/utils/retry';
import * as api from '@/api/kernel';
import type { AcademyStore, NarrationReadPage, NarrationReadState } from '../types';
import type { NarrationBeat } from '@/types/models';
import type { StoreActionContext } from '../actionContext';
import type { SpeechOutcome } from '@/utils/narrationAutoPlay';

/** Incremented on every new utterance/stop so stale chunk loops end silently. */
let speechRunGeneration = 0;
let finishSystemSpeech: (() => void) | null = null;
/** Disposable derived read scripts only; never parts of model context or the vault. */
const readScriptCache = new BoundedReadScriptCache();
const readScriptInflight = new Map<string, Promise<string>>();
const activeReadScriptRequestIds = new Set<string>();
let readScriptRequestSeq = 0;
let narrationPrepareSeq = 0;
let activePrepare: { key: string; promise: Promise<NarrationReadState | null> } | null = null;
const NARRATION_PREPARE_TIMEOUT_MS = 185_000;
const READ_SCRIPT_MAX_ATTEMPTS = 3;
const READ_SCRIPT_RETRY_DELAYS_MS = [800, 1800];

function delayCancelable(ms: number, shouldAbort: () => boolean): Promise<void> {
  if (ms <= 0 || shouldAbort()) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const start = Date.now();
    const tick = () => {
      if (shouldAbort() || Date.now() - start >= ms) {
        resolve();
        return;
      }
      window.setTimeout(tick, Math.min(120, Math.max(20, ms - (Date.now() - start))));
    };
    window.setTimeout(tick, Math.min(120, ms));
  });
}

/**
 * Convert one formula page with bounded auto-retries on offline/timeout/failure.
 * Never falls back to degraded bracket-heavy local reading text.
 */
async function convertReadScriptWithRetry(
  key: string,
  rawNarration: string,
  regenerate: boolean,
  shouldAbort: () => boolean,
  onRetry: (attempt: number, totalRetries: number, error: unknown) => void,
): Promise<string> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= READ_SCRIPT_MAX_ATTEMPTS; attempt += 1) {
    if (shouldAbort()) throw new Error('读稿转换已取消');
    try {
      return await convertReadScriptOnce(key, rawNarration, regenerate || attempt > 1);
    } catch (error) {
      lastError = error;
      if (shouldAbort()) throw error;
      if (attempt < READ_SCRIPT_MAX_ATTEMPTS) {
        onRetry(attempt, READ_SCRIPT_MAX_ATTEMPTS - 1, error);
        await delayCancelable(READ_SCRIPT_RETRY_DELAYS_MS[attempt - 1] ?? 1800, shouldAbort);
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError ?? '读稿转换失败'));
}

/** Deduplicate requests for the same displayed script; failed conversions are retryable. */
function convertReadScriptOnce(key: string, rawNarration: string, regenerate = false): Promise<string> {
  if (!regenerate) {
    const cached = readScriptCache.get(key);
    if (cached) return Promise.resolve(cached);
    const existing = readScriptInflight.get(key);
    if (existing) return existing;
  } else {
    readScriptCache.delete(key);
  }
  const requestId = `tts-read-${Date.now().toString(36)}-${++readScriptRequestSeq}`;
  activeReadScriptRequestIds.add(requestId);
  const request = api.convertTtsReadScript(rawNarration, requestId).then((result) => {
    const normalized = normalizeConvertedReadScript(result?.spokenText ?? '');
    if (!normalized) throw new Error('empty read script');
    // A superseded request (possibly from an earlier regeneration) must not
    // repopulate the cache after a newer request started.
    if (readScriptInflight.get(key) === request) readScriptCache.set(key, normalized);
    return normalized;
  });
  readScriptInflight.set(key, request);
  void request.finally(() => {
    activeReadScriptRequestIds.delete(requestId);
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
  | 'prepareNarrationBeats'
  | 'persistNarrationTtsScripts'
  | 'speakNarration'
  | 'speakText'
  | 'setNarrationPageAnchor'
  | 'transcribeWav'
  | 'compactNow'
> => ({
  updateSpeechConfigPartial: async (patch) => {
    if (
      get().speechConfig.autoReadStepBubble &&
      patch.autoReadStepBubble === false
    ) {
      // Turning automatic voice off is an explicit stop request: cancel the
      // active clip/queue generation immediately, including pending synthesis.
      get().stopSpeaking();
    }
    const previous = get().speechConfig;
    const next = { ...previous, ...patch };
    set({ speechConfig: next });
    try {
      await api.updateSpeechConfig(next);
    } catch (error) {
      // The edit is optimistic for responsive typing. If persistence fails,
      // restore only if no newer edit superseded this snapshot, so a failed
      // clear cannot leave the UI claiming the key is gone.
      if (get().speechConfig === next) set({ speechConfig: previous });
      throw error;
    }
  },

  clearSpeechCacheNow: async () => {
    const stats = await api.clearSpeechCache();
    set({ speechCacheStats: stats });
    get().showToast('已清空本地语音缓存');
  },

  stopSpeaking: () => {
    const wasSpeaking = get().isTtsSpeaking;
    const interruptedSource = get().ttsPlayback?.source ?? get().narrationRead?.source ?? null;
    speechRunGeneration += 1;
    const runId = speechRunGeneration;
    finishSystemSpeech?.();
    stopActiveAudio();
    const pendingReadRequests = Array.from(activeReadScriptRequestIds);
    activeReadScriptRequestIds.clear();
    // A preparation may be between requests in its retry delay. Invalidate
    // that generation even when there is currently no IPC to cancel.
    readScriptInflight.clear();
    narrationPrepareSeq += 1;
    activePrepare = null;
    if (pendingReadRequests.length > 0 && api.isTauriRuntime()) {
      void api.cancelTtsReadScript(pendingReadRequests).catch(() => undefined);
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    const playback = get().ttsPlayback;
    set({
      isTtsSpeaking: false,
      lessonNarrationPending: false,
      ttsPlayback: playback ? { ...playback, active: false } : null,
      ...(wasSpeaking && interruptedSource
        ? {
            lastSpeechCompletion: {
              runId,
              source: interruptedSource,
              outcome: 'cancelled' as const,
              finishedAt: Date.now(),
            },
          }
        : {}),
    });
  },

  /**
   * Store the TTS read script beside (never inside) the displayed teaching
   * script. `bubble` stays Markdown/LaTeX; `ttsScript` is the speech-only field
   * persisted with its converter signature on the same beat in the Step file.
   */
  persistNarrationTtsScripts: (source, scriptedBeats, notebookId, sessionId, stepIndex, retry = 0) => {
    const state = get();
    if (state.doc.id !== notebookId || state.activeSessionId !== sessionId) return;
    const turnKey = `session:${notebookId}:${sessionId ?? 'default'}`;
    if (state.runningTurns[turnKey] || state.thinkingTurns[turnKey]) {
      // Never write the whole document under an active streaming turn. Retry
      // shortly after that turn settles; the read script lives in memory until then.
      if (retry < 120) {
        setTimeout(
          () => get().persistNarrationTtsScripts(source, scriptedBeats, notebookId, sessionId, stepIndex, retry + 1),
          750,
        );
      }
      return;
    }
    const patchSteps = (steps: typeof state.doc.steps): typeof state.doc.steps =>
      (steps ?? []).map((step) => {
        if (step.stepIndex !== stepIndex) return step;
        const existing = step.focus.narrationBeats ?? [];
        if (existing.length > 0) {
          if (narrationBeatsSource(existing) !== source || existing.length !== scriptedBeats.length) {
            return step;
          }
          return {
            ...step,
            focus: {
              ...step.focus,
              narrationBeats: existing.map((beat, index) => ({
                ...beat,
                ttsScript: scriptedBeats[index]?.ttsScript ?? null,
                ttsScriptSignature: scriptedBeats[index]?.ttsScriptSignature ?? null,
              })),
            },
          };
        }
        if (narrationBeatsSource(narrationBeatsFromFocus(step.focus)) !== source) return step;
        return {
          ...step,
          focus: {
            ...step.focus,
            ttsBubble: scriptedBeats.map((beat) => beat.ttsScript ?? '').filter(Boolean).join('\n'),
            ttsBubbleSignature: scriptedBeats[0]?.ttsScriptSignature ?? null,
          },
        };
      });
    const steps = patchSteps(state.doc.steps ?? []);
    const sessions = (state.doc.sessions ?? []).map((session) =>
      session.id === sessionId && session.stageData
        ? {
            ...session,
            stageData: {
              ...session.stageData,
              steps: patchSteps(session.stageData.steps ?? []),
            },
          }
        : session,
    );
    const nextDoc = { ...state.doc, steps, sessions };
    const currentFocusSource = narrationBeatsSource(narrationBeatsFromFocus({
      pose: 'explaining',
      bubble: state.focusBubble,
      narrationBeats: state.focusBeats,
      targetCardId: state.focusTargetCardId,
    }));
    set({
      doc: nextDoc,
      ...(currentFocusSource === source && state.focusBeats.length > 0
        ? { focusBeats: scriptedBeats }
        : {}),
    });
    void api.saveDocument(nextDoc);
  },

  /**
   * Build human-facing pages from the ORIGINAL narration and a separate,
   * index-aligned speech-only conversion. The TTS rewrite may never replace
   * the teacher's displayed script. Each original page gets one speech clip so
   * the visible page, playing clip and whale anchor always share an index.
   */
  prepareNarrationBeats: async (beats, options = {}) => {
    const regenerate = Boolean(options.regenerate);
    const normalized: NarrationBeat[] = beats
      .map((beat) => ({
        targetCardId: beat.targetCardId ?? null,
        pose: beat.pose ?? 'explaining',
        bubble: stripCompanionTags(beat.bubble).trim(),
        ...(beat.ttsScript ? { ttsScript: beat.ttsScript } : {}),
        ...(beat.ttsScriptSignature ? { ttsScriptSignature: beat.ttsScriptSignature } : {}),
      }))
      .filter((beat) => beat.bubble.length > 0);
    if (normalized.length === 0) return null;
    const source = narrationBeatsSource(normalized);
    const notebookId = get().doc.id;
    const sessionId = get().activeSessionId;
    const activeStepIndex = Math.max(1, get().activeStepIndex);
    const bySentence = getActiveStage(get().doc, sessionId) === 'slide';
    const visiblePages: NarrationReadPage[] = beats
      .map((beat) => ({
        targetCardId: beat.targetCardId ?? null,
        bubble: normalizeCompanionRichText(beat.bubble).trim(),
      }))
      .filter((beat) => stripCompanionTags(beat.bubble).length > 0)
      .flatMap((beat) =>
        splitNarrationSegments(beat.bubble, NARRATION_TTS_SEGMENT_MAX_CHARS, bySentence).map((text) => ({
          text,
          targetCardId: beat.targetCardId,
        })),
      );
    if (visiblePages.length === 0) return null;
    const beatPageCounts = normalized.map(
      (beat) =>
        splitNarrationSegments(
          normalizeCompanionRichText(beat.bubble),
          NARRATION_TTS_SEGMENT_MAX_CHARS,
          bySentence,
        ).length,
    );
    const targetSignature = narrationTargetSignature(visiblePages);
    const cfg = get().config;
    const signature = scriptConfigSignature(cfg);
    const existing = get().narrationRead;
    if (
      !regenerate &&
      existing?.ready &&
      existing.source === source &&
      existing.targetSignature === targetSignature &&
      existing.signature === signature &&
      existing.pages.length === visiblePages.length &&
      existing.speechPages?.length === visiblePages.length
    ) {
      return existing;
    }
    const prepareKey = JSON.stringify([notebookId, sessionId, activeStepIndex, source, targetSignature, signature]);
    if (!regenerate && activePrepare?.key === prepareKey) {
      // Deduplicate concurrent eager preparation (NarrationDock) and playback
      // preparation (speakNarration) so neither cancels the other via seq bump.
      return activePrepare.promise;
    }
    const seq = ++narrationPrepareSeq;
    let failed = false;
    const isStale = () => failed || seq !== narrationPrepareSeq;
    const commit = (
      pages: NarrationReadPage[],
      speechPages: NarrationReadPage[],
      converted: boolean,
      ready: boolean,
      failed = false,
      error: string | null = null,
    ): NarrationReadState => {
      const state: NarrationReadState = {
        source,
        targetSignature,
        signature,
        // Display is the original teaching script, never the TTS rewrite.
        text: pages.map((page) => page.text).join(' '),
        converted,
        ready,
        failed,
        error,
        pages,
        speechPages,
      };
      if (!isStale()) set({ narrationRead: state });
      return state;
    };

    const runPrepare = async (): Promise<NarrationReadState | null> => {
      commit(visiblePages, [], false, false, false, null);

      // Reuse persisted read scripts only for formula-bearing beats under the new
      // formula-only policy. Plain beats are always derived locally from prose.
      // A manual regeneration bypasses both the memory cache and saved scripts.
      if (!regenerate) {
        let preservedValid = normalized.length > 0;
        let speechCursor = 0;
        let preservedModel = false;
        const preservedSpeechPages: NarrationReadPage[] = [];
        for (let beatIndex = 0; beatIndex < normalized.length; beatIndex += 1) {
          const beat = normalized[beatIndex];
          const pageCount = beatPageCounts[beatIndex] ?? 0;
          const beatPages = visiblePages.slice(speechCursor, speechCursor + pageCount);
          if (containsMathFormula(beat.bubble)) {
            const savedPages = (beat.ttsScript ?? '').split('\n').filter((line) => line.trim());
            if (
              beat.ttsScriptSignature !== readScriptSignature(cfg, 'model') ||
              savedPages.length !== pageCount
            ) {
              preservedValid = false;
              break;
            }
            preservedModel = true;
            for (const text of savedPages) {
              preservedSpeechPages.push({ text, targetCardId: visiblePages[speechCursor]?.targetCardId ?? null });
              speechCursor += 1;
            }
          } else {
            for (const page of beatPages) {
              preservedSpeechPages.push({
                text: safePrepareFallbackSpeechText(page.text),
                targetCardId: page.targetCardId,
              });
              speechCursor += 1;
            }
          }
        }
        if (preservedValid && preservedSpeechPages.length === visiblePages.length) {
          return commit(visiblePages, preservedSpeechPages, preservedModel, true);
        }
      }

      let announcedRetryAttempt = 0;
      let results: Array<{ text: string; targetCardId: string | null; mode: 'direct' | 'model' }>;
      try {
        results = await Promise.all(
          visiblePages.map(async (page) => {
            const targetCardId = page.targetCardId;
            if (!containsMathFormula(page.text)) {
              // Prose-only pages never contact the converter model.
              return { text: safePrepareFallbackSpeechText(page.text), targetCardId, mode: 'direct' as const };
            }
            if (!api.isTauriRuntime()) {
              throw new Error('当前非桌面/移动端运行时，无法调用 AI 生成公式读稿');
            }
            const key = ttsScriptCacheKey(page.text, cfg);
            const spoken = await convertReadScriptWithRetry(
              key,
              page.text,
              regenerate,
              isStale,
              (attempt, totalRetries) => {
                if (attempt > announcedRetryAttempt && !isStale()) {
                  announcedRetryAttempt = attempt;
                  get().showToast(`公式读稿生成失败，正在自动重试（${attempt}/${totalRetries}）…`);
                }
              },
            );
            return {
              text: spoken,
              targetCardId,
              mode: 'model' as const,
            };
          }),
        );
      } catch (error) {
        if (isStale()) return null;
        const reason = error instanceof Error ? error.message : String(error);
        const message = `读稿生成失败（已自动重试 ${announcedRetryAttempt} 次），未回退原文朗读，请检查网络或模型设置后重试：${reason}`;
        commit(visiblePages, [], false, false, true, message);
        failed = true; // Stop retries on sibling pages after Promise.all rejected.
        if (!get().isTtsSpeaking) get().showToast(message);
        throw new Error(message);
      }
      if (isStale()) return null;
      const formulaPages = results.filter((result) => result.mode === 'model');
      const converted = formulaPages.length > 0;
      if (api.isTauriRuntime() && formulaPages.length > 0) {
        let scriptCursor = 0;
        const scriptedBeats: NarrationBeat[] = normalized.map((beat, beatIndex) => {
          const take = beatPageCounts[beatIndex] ?? 0;
          const pages = results.slice(scriptCursor, scriptCursor + take);
          scriptCursor += take;
          if (!containsMathFormula(beat.bubble)) return beat;
          return {
            ...beat,
            ttsScript: pages.map((page) => page.text).join('\n'),
            ttsScriptSignature: readScriptSignature(cfg, 'model'),
          };
        });
        get().persistNarrationTtsScripts(source, scriptedBeats, notebookId, sessionId, activeStepIndex);
      }
      return commit(
        visiblePages,
        results.map((result, index) => ({
          text: result.text,
          targetCardId: visiblePages[index]?.targetCardId ?? null,
        })),
        converted,
        true,
        false,
        null,
      );
    };
    const promise = runPrepare().finally(() => {
      if (activePrepare?.promise === promise) activePrepare = null;
    });
    activePrepare = { key: prepareKey, promise };
    return promise;
  },

  /** Compatibility wrapper for callers that only have one plain narration bubble. */
  prepareNarrationRead: async (text) => {
    const state = await get().prepareNarrationBeats([
      { bubble: text, pose: 'explaining', targetCardId: null },
    ]);
    return state?.text ?? '';
  },

  setNarrationPageAnchor: (targetCardId) => {
    // Only the anchor moves with the current page; the persisted snapshot,
    // focus bubble and pose remain authoritative/untouched.
    if (targetCardId) set({ focusTargetCardId: targetCardId });
  },

  speakNarration: async (beats, startSegment = 0) => {
    // Original pages drive display and whale anchors; converted speechPages
    // drive audio only. Conversion is isolated, bounded, and never writes back.
    const normalized = beats
      .map((beat) => ({ ...beat, bubble: stripCompanionTags(beat.bubble).trim() }))
      .filter((beat) => beat.bubble.length > 0);
    const source = narrationBeatsSource(normalized);
    if (!source) return false;
    const ownerNotebookId = get().doc.id;
    const runId = ++speechRunGeneration;
    finishSystemSpeech?.();
    const isCurrent = () => runId === speechRunGeneration;
    // Stamp the active source immediately so stopSpeaking() called during
    // read-script preparation still records `cancelled` against this exact Step.
    const initialSegment = Math.max(0, Math.trunc(startSegment));
    set({
      isTtsSpeaking: true,
      lastSpeechCompletion: null,
      ttsPlayback: { source, segmentIndex: initialSegment, active: true },
    });
    let outcome: SpeechOutcome = 'failed';
    try {
      let prepared: NarrationReadState | null = null;
      try {
        let timeoutHandle: number | undefined;
        const timeout = new Promise<never>((_, reject) => {
          timeoutHandle = window.setTimeout(
            () => reject(new Error('读稿准备超时，请检查网络或模型响应后重试')),
            NARRATION_PREPARE_TIMEOUT_MS,
          );
        });
        try {
          prepared = await Promise.race([get().prepareNarrationBeats(normalized), timeout]);
        } finally {
          if (timeoutHandle !== undefined) window.clearTimeout(timeoutHandle);
        }
      } catch (error) {
        if (isCurrent()) {
          outcome = 'failed';
          get().showToast(withRetryHint(`读稿准备失败，未开始朗读：${String(error)}`));
          get().offerRetry('重试语音朗读（TTS）', async () => {
            await get().speakNarration(normalized);
          });
        } else {
          outcome = 'cancelled';
        }
        return false;
      }
      if (!isCurrent()) {
        outcome = 'cancelled';
        return false;
      }
      if (!prepared) {
        outcome = isCurrent() ? 'failed' : 'cancelled';
        return false;
      }
      const pages = prepared.pages;
      const speechPages =
        prepared.speechPages?.length === pages.length ? prepared.speechPages : pages;
      if (pages.length === 0 || speechPages.length === 0) {
        outcome = isCurrent() ? 'failed' : 'cancelled';
        return false;
      }
      const segments = speechPages.map((page) => page.text);
      const firstSegment = Math.min(initialSegment, pages.length - 1);
      const markSegment = (index: number, active = true) => {
        if (!isCurrent()) return;
        const anchor = pages[index]?.targetCardId;
        set({
          ttsPlayback: { source: prepared.source, segmentIndex: index, active },
          ...(anchor ? { focusTargetCardId: anchor } : {}),
        });
      };
      markSegment(firstSegment);

      const speakWebSegment = (segment: string): Promise<boolean> =>
        new Promise<boolean>((resolve) => {
          if (
            typeof window === 'undefined' ||
            !('speechSynthesis' in window) ||
            typeof SpeechSynthesisUtterance === 'undefined'
          ) {
            resolve(false);
            return;
          }
          window.speechSynthesis.cancel();
          let settled = false;
          const interrupt = () => finish(false, true);
          // WebView2/Chromium can drop both onend and onerror when the speech
          // engine is unavailable or voices are being refreshed. Without a
          // watchdog the whole playback + auto-advance state machine stalls.
          const watchdogMs = Math.min(90_000, Math.max(8_000, segment.length * 450 + 4_000));
          const finish = (ok: boolean, cancelEngine = false) => {
            if (settled) return;
            settled = true;
            window.clearTimeout(watchdog);
            if (finishSystemSpeech === interrupt) finishSystemSpeech = null;
            if (cancelEngine) window.speechSynthesis.cancel();
            resolve(ok);
          };
          const watchdog = window.setTimeout(interrupt, watchdogMs);
          finishSystemSpeech = interrupt;
          try {
            const u = new SpeechSynthesisUtterance(segment);
            u.lang = 'zh-CN';
            u.onend = () => finish(true);
            u.onerror = () => finish(false);
            window.speechSynthesis.speak(u);
          } catch {
            finish(false);
          }
        });

      const offerTtsRetry = () => get().offerRetry('重试语音朗读（TTS）', async () => {
        await get().speakNarration(normalized);
      });

      const clipRequests: Array<Promise<Awaited<ReturnType<typeof api.synthesizeSpeech>>> | undefined> = [];
      const requestClip = (index: number) => {
        if (!clipRequests[index]) {
          if (!isCurrent()) {
            return Promise.reject(new Error('TTS cancelled'));
          }
          const request = api.synthesizeSpeech(
            segments[index],
            get().speechConfig.ttsVoice,
            ownerNotebookId,
          );
          // If playback falls back to system voice, queued requests may be unused.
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
      const useSystemVoice =
        !api.isTauriRuntime() || get().speechConfig.ttsProvider === 'system';
      if (
        useSystemVoice &&
        (typeof window === 'undefined' ||
          !('speechSynthesis' in window) ||
          typeof SpeechSynthesisUtterance === 'undefined')
      ) {
        outcome = 'failed';
        get().showToast('当前设备 WebView 不支持系统朗读，请在设置中选择网络 TTS');
        return false;
      }
      if (useSystemVoice) {
        const completed = await speakSystemPages(firstSegment);
        outcome = completed ? 'completed' : isCurrent() ? 'failed' : 'cancelled';
        return completed;
      }
      for (let index = firstSegment; index < segments.length; index += 1) {
        if (!isCurrent()) {
          outcome = 'cancelled';
          return false;
        }
        try {
          // Start the current clip and generate just the next one ahead in the
          // background while the current clip downloads/plays. The anchor and
          // visible page advance only when the previous audio segment finishes.
          markSegment(index);
          const clipPromise = requestClip(index);
          if (index + 1 < segments.length) requestClip(index + 1);
          const res = await clipPromise;
          if (!isCurrent()) {
            outcome = 'cancelled';
            return false;
          }
          void api
            .getSpeechCacheStats()
            .then((stats) => set({ speechCacheStats: stats }))
            .catch(() => undefined);
          const played = await playBase64Audio(res.audioBase64, res.mimeType);
          if (!isCurrent()) {
            outcome = 'cancelled';
            return false;
          }
          if (!played) {
            get().showToast(withRetryHint(`TTS 音频播放失败（${res.provider}），当前段回退系统朗读`));
            const retry = offerTtsRetry();
            const fallbackPlayed = await speakSystemPages(index);
            if (!fallbackPlayed && isCurrent()) {
              get().showToast('音频播放失败，且当前设备 WebView 不支持系统朗读；请检查网络后重试', retry.id);
            }
            outcome = fallbackPlayed ? 'completed' : isCurrent() ? 'failed' : 'cancelled';
            return fallbackPlayed;
          }
        } catch (e) {
          if (!isCurrent()) {
            outcome = 'cancelled';
            return false;
          }
          get().showToast(withRetryHint(`TTS API 回退本地朗读：${String(e)}`));
          const retry = offerTtsRetry();
          // Try the system voice for the remaining segments (and let the user
          // retry once the provider is reachable again; cached segments will not be re-billed).
          const fallbackPlayed = await speakSystemPages(index);
          if (!fallbackPlayed && isCurrent()) {
            get().showToast('TTS 合成失败，且当前设备 WebView 不支持系统朗读；请检查网络后重试', retry.id);
          }
          outcome = fallbackPlayed ? 'completed' : isCurrent() ? 'failed' : 'cancelled';
          return fallbackPlayed;
        }
      }
      outcome = isCurrent() ? 'completed' : 'cancelled';
      return outcome === 'completed';
    } finally {
      if (isCurrent()) {
        const playback = get().ttsPlayback;
        set({
          isTtsSpeaking: false,
          // Final-Step narration is launched by StepAutoController while this
          // pending flag is true. Release it with the authoritative outcome so
          // the completed UI and final-page timer are not held forever.
          lessonNarrationPending: false,
          ttsPlayback: playback ? { ...playback, active: false } : null,
          lastSpeechCompletion: {
            runId,
            source,
            outcome,
            finishedAt: Date.now(),
          },
        });
      }
    }
  },

  speakText: async (text, startSegment = 0) =>
    get().speakNarration(
      [{ bubble: text, pose: 'explaining', targetCardId: null }],
      startSegment,
    ),

  transcribeWav: async (wav, isCurrent) => {
    if (!api.isTauriRuntime()) {
      get().showToast('浏览器预览模式暂不可调用 Rust ASR，请使用桌面端');
      return null;
    }
    const res = await api.transcribeAudio(wav);
    if (!isCurrent()) return null;
    void api
      .getSpeechCacheStats()
      .then((stats) => set({ speechCacheStats: stats }))
      .catch(() => undefined);
    get().showToast(res.cached ? 'ASR 命中本地缓存' : `ASR 转写完成（${res.provider}）`);
    return res.text;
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
