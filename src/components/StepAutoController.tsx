import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAcademyStore } from '@/store/useAcademyStore';
import { estimateNarrationMs } from '@/utils/audio';
import {
  computeRemainingNarrationTimeline,
  planAutoNarration,
  reconcileAutoPlayHandledKey,
  reconcileAutoReadHandledKey,
} from '@/utils/narrationAutoPlay';
import { slideReadiness } from '@/utils/slideReadiness';
import {
  narrationBeatsFromFocus,
  narrationBeatsSource,
  normalizeCompanionRichText,
  splitNarrationSegments,
} from '@/utils/narration';
import { NARRATION_TTS_SEGMENT_MAX_CHARS } from '@/utils/ttsReadScript';
import type { PrefetchRecord, PrefetchUpdate } from '@/types/prefetch';
import { sessionTurnKey } from '@/store/documentHelpers';
import { watchPrefillChat } from '@/store/prefillChat';
import { createPrefetchTracker, prefetchBlocked, teachingConfigKey } from '@/utils/prefetchLifecycle';
import * as api from '@/api/kernel';
import {
  buildMathNextStepPrompt,
  buildNextStepPrompt,
  getActiveStage,
  isGraphStepStage,
  isStepCompletedNow,
} from '@/utils/stepFlow';
import { isStepBranchSession } from '@/utils/sessionBranches';
import { mainlineHasBranches } from '@/utils/mainlineBranchPolicy';

/**
 * Headless controller that powers:
 * 1. Default Narration TTS auto-playback whenever `speechConfig.autoReadStepBubble` is enabled.
 * 2. Automatic Step Progression across teaching stages (Canvas / Mindmap / Math / Slide):
 *    - When TTS auto-read is ON: advances cleanly ~1.2s after TTS playback finishes (with text-duration fallback if TTS fails).
 *    - When TTS auto-read is OFF: estimates comfortable reading time from text length, ticks a live countdown, and advances automatically.
 *    - Pauses whenever Socratic handover, AskUser, Command Approval, or lesson completion occurs.
 *    - Slide advances locally through a fully prepared deck with one Step per page.
 * 3. 「一键完成全图」: while `autoCompleteSteps` is on (Canvas / Mindmap / Math only), keeps triggering the
 *    exact same single-step turn as the manual 「下一步」 button without waiting for TTS / reading time.
 *    It stops on completion, on stage/session change, on handover/pending interaction, or when a turn
 *    finishes without producing a new Step (so errors can never cause an infinite retry loop).
 */
export const StepAutoController: React.FC = () => {
  const { viewMode,
    activeSessionId,
    stepMode,
    isRunning,
    isThinking,
    activeStepIndex,
    focusBubble,
    handoverActive,
    lessonCompleted,
    pendingQuestion,
    pendingApproval,
    prefetchHold,
    focusBeats,
    speechConfig,
    autoAdvanceStep,
    autoCompleteSteps,
    isTtsSpeaking,
    lastSpeechCompletion,
    lessonNarrationPending,
    activeSessionIsBranch,
    activeStage,
    isCompletedNow,
    lectureDeck,
    lectureSteps,
    docId,
    docRevision,
    docStepsLength,
    prefetchEnabled,
    prefetchConfigKey,
    speakNarration,
    setAutoAdvanceCountdownSec, } = useAcademyStore(
    useShallow((s) => {
      // Streaming replaces s.doc on every delta. Return only values this
      // controller actually reads, so unchanged stage/completion state does
      // not rerender the always-mounted controller for each token.
      const activeSession = s.viewMode === 'session'
        ? (s.doc.sessions ?? []).find((session) => session.id === s.activeSessionId) ?? null
        : null;
      const activeStage = activeSession?.activeStage ?? 'none';
      return {
        viewMode: s.viewMode, activeSessionId: s.activeSessionId, stepMode: s.stepMode,
        isRunning: s.isRunning, isThinking: s.isThinking, activeStepIndex: s.activeStepIndex,
        focusBubble: s.focusBubble, handoverActive: s.handoverActive, lessonCompleted: s.lessonCompleted,
        pendingQuestion: s.pendingQuestion, pendingApproval: s.pendingApproval,
        prefetchHold: s.prefetchHold, focusBeats: s.focusBeats, speechConfig: s.speechConfig,
        autoAdvanceStep: s.autoAdvanceStep, autoCompleteSteps: s.autoCompleteSteps,
        isTtsSpeaking: s.isTtsSpeaking, lastSpeechCompletion: s.lastSpeechCompletion,
        lessonNarrationPending: s.lessonNarrationPending,
        activeSessionIsBranch: isStepBranchSession(activeSession),
        activeStage,
        isCompletedNow: isStepCompletedNow(s.doc, s.activeStepIndex, s.lessonCompleted),
        lectureDeck: s.stepMode && activeStage === 'slide' ? s.doc.slideDeck : null,
        lectureSteps: s.stepMode && activeStage === 'slide' ? s.doc.steps : null,
        docId: s.doc.id, docRevision: s.doc.revision, docStepsLength: s.doc.steps.length,
        prefetchEnabled: s.config.prefetchNextStep,
        prefetchConfigKey: teachingConfigKey(s.config),
        speakNarration: s.speakNarration, setAutoAdvanceCountdownSec: s.setAutoAdvanceCountdownSec,
      };
    }),
  );
  // An assistant delta or countdown tick doesn't change page-to-Step bindings.
  const slideAutoAdvanceAllowed = useMemo(() => activeStage !== 'slide' ||
    Boolean(lectureDeck && lectureSteps && slideReadiness({slideDeck: lectureDeck, steps: lectureSteps}).ready),
  [activeStage, lectureDeck, lectureSteps]);
  const lastHandledKeyRef = useRef<string>('');
  const wasAutoReadEnabledRef = useRef<boolean>(Boolean(speechConfig.autoReadStepBubble));
  const wasAutoAdvanceEnabledRef = useRef<boolean>(Boolean(autoAdvanceStep));
  const prefetchKeyRef = useRef<string>('');
  // `prefetchKeyRef` reserves a revision; this ref records that the IPC which
  // actually registers the backend job was dispatched. Auto-advance can then
  // join that inflight job instead of racing the 450ms debounce with a real turn.
  const prefetchFiredKeyRef = useRef<string>('');
  const prefetchArmingRef = useRef<{ key: string; promise: Promise<void> } | null>(null);
  const observerReady = useRef<Promise<boolean> | null>(null);
  const prefetchActivePartsRef = useRef<{
    key: string;
    tracker: ReturnType<typeof createPrefetchTracker>;
  } | null>(null);
  const MAX_PREFETCH_RETRIES = 2;
  const PREFETCH_RETRY_DELAYS_MS = [3000, 8000];
  const prefetchRetryTimerRef = useRef<number | null>(null);
  const prefetchRetryCountsRef = useRef<Map<string, number>>(new Map());
  const prefetchExhaustedToastedRef = useRef<Set<string>>(new Set());
  const [prefetchRetryNonce, setPrefetchRetryNonce] = useState(0);
  const schedulePrefetchRetry = (key: string, reason?: string) => {
    if (prefetchFiredKeyRef.current === key) prefetchFiredKeyRef.current = '';
    if (prefetchKeyRef.current === key) prefetchKeyRef.current = '';
    // The runtime has already tried to continue the unfinished reasoning.
    // Starting a fresh job here would lose that progress and repeat the cost.
    const attempts = reason === 'thinking-limit'
      ? MAX_PREFETCH_RETRIES + 1
      : (prefetchRetryCountsRef.current.get(key) ?? 0) + 1;
    prefetchRetryCountsRef.current.set(key, attempts);
    if (attempts <= MAX_PREFETCH_RETRIES) {
      if (prefetchRetryTimerRef.current !== null) {
        window.clearTimeout(prefetchRetryTimerRef.current);
      }
      const delayMs = PREFETCH_RETRY_DELAYS_MS[attempts - 1] ?? 8000;
      console.warn(`[prefetch] retrying (${attempts}/${MAX_PREFETCH_RETRIES}) in ${delayMs}ms:`, reason ?? 'unknown');
      prefetchRetryTimerRef.current = window.setTimeout(() => {
        prefetchRetryTimerRef.current = null;
        if (prefetchActivePartsRef.current?.key !== key) return;
        setPrefetchRetryNonce((value) => value + 1);
      }, delayMs);
      return;
    }
    if (!prefetchExhaustedToastedRef.current.has(key)) {
      prefetchExhaustedToastedRef.current.add(key);
      const detail = reason === 'thinking-limit' ? '（思考达到输出上限）' : reason ? `（${reason}）` : '';
      useAcademyStore.getState().showToast(`后台预取下一步失败${detail}，不影响继续阅读；点击下一步时将直接生成`);
    }
  };
  const armNextPrefetch = (key: string, prompt: string, docId: string, sessionId: string): Promise<void> => {
    const existing = prefetchArmingRef.current;
    if (prefetchFiredKeyRef.current === key && existing?.key === key) return existing.promise;
    if (prefetchBlocked(prefetchRetryCountsRef.current.get(key) ?? 0,
        prefetchRetryTimerRef.current !== null, MAX_PREFETCH_RETRIES)) return Promise.resolve();
    const snapDoc = useAcademyStore.getState().doc;
    prefetchKeyRef.current = key;
    prefetchFiredKeyRef.current = key;
    if (prefetchActivePartsRef.current?.key !== key) {
      prefetchRetryCountsRef.current.clear();
      prefetchExhaustedToastedRef.current.clear();
    }
    const release = () => {
      prefetchKeyRef.current = '';
      prefetchFiredKeyRef.current = '';
      prefetchArmingRef.current = null;
    };
    const apply = (update: PrefetchUpdate) => {
      if (update.state === 'queued' || update.state === 'ready') {
        void watchPrefillChat(useAcademyStore, update);
      }
      if (prefetchActivePartsRef.current?.tracker !== tracker || prefetchKeyRef.current !== key) return;
      useAcademyStore.getState().applyStepCandidate(update);
      if (update.state === 'queued' || update.state === 'ready') {
        // Reconcile a lost broadcast. The tracker deduplicates both delivery
        // paths, including terminal events racing the command response.
        void api.waitPrefetchChange(update.jobId, update.state).then((record) => {
          if (prefetchActivePartsRef.current?.tracker !== tracker) return;
          tracker.receive(record ?? { ...update, state: 'discarded', reason: 'superseded' });
        }).catch(() => console.warn('[prefetch] state-sync-unavailable'));
      }
      if (update.state === 'discarded' || update.state === 'consumed') {
        release();
        if (update.state === 'discarded') {
          console.info('[prefetch] discarded', update.reason);
          if (update.reason === 'history-changed' || update.reason === 'config-changed') {
            setPrefetchRetryNonce((value) => value + 1);
          }
        }
      }
      // Once a user has joined, failure/Stop belongs to the foreground.
      // Do not start a fresh background request behind the retry button.
      if (update.reason === 'cancelled' ||
          (update.state === 'failed' && useAcademyStore.getState().runningTurns[update.turnKey])) {
        release();
        prefetchRetryCountsRef.current.set(key, MAX_PREFETCH_RETRIES + 1);
        return;
      }
      if (update.state === 'ready' || update.state === 'consumed') {
        prefetchRetryCountsRef.current.delete(key);
        prefetchExhaustedToastedRef.current.delete(key);
      } else if (update.state === 'failed') {
        release();
        schedulePrefetchRetry(key, update.reason);
      }
    };
    const tracker = createPrefetchTracker({
      notebookId: docId, sessionId, turnKey: sessionTurnKey(docId, sessionId),
      stepCount: snapDoc.steps.length, revision: snapDoc.revision, prompt,
    }, apply);
    prefetchActivePartsRef.current = { key, tracker };
    const register = async () => {
      const [observing] = await Promise.all([
        observerReady.current, api.flushDocumentSaves(), api.flushRuntimeConfig(),
      ]);
      if (prefetchActivePartsRef.current?.tracker !== tracker) return;
      const live = useAcademyStore.getState();
      if (!observing || live.doc.id !== docId || live.activeSessionId !== sessionId ||
          live.doc.revision !== snapDoc.revision || live.activeStepIndex !== snapDoc.steps.length ||
          live.doc.steps.length !== snapDoc.steps.length || teachingConfigKey(live.config) !== prefetchConfigKey ||
          !live.stepMode || live.viewMode !== 'session' || live.prefetchHold || live.isRunning ||
          live.isThinking || live.pendingApproval || live.pendingQuestion || live.handoverActive ||
          live.autoCompleteSteps || live.lessonCompleted || live.doc.steps.at(-1)?.isFinal ||
          mainlineHasBranches(live.doc, sessionId)) {
        release();
        return;
      }
      const { status, record } = await api.prefetchNextStep(
        prompt, docId, sessionId, snapDoc.revision, snapDoc.steps.length + 1,
      );
      // Exit can clear the Step picker while this request is in flight.
      // Still acknowledge the classroom chat for this exact registration.
      const acknowledged = (status === 'started' || status === 'reused') && tracker.acknowledge(record);
      if (prefetchActivePartsRef.current?.tracker !== tracker) return;
      if (status === 'started' || status === 'reused') {
        if (!acknowledged) {
          release();
          schedulePrefetchRetry(key, 'invalid-ack');
        }
        return;
      }
      release();
      if (status === 'skipped:turn-active' || status === 'skipped:empty-history' || status === 'skipped:no-session' || status === 'skipped:stale-view') {
        schedulePrefetchRetry(key, status);
      } else {
        console.info('[prefetch]', status);
      }
    };
    const promise = register().catch(() => {
      if (prefetchActivePartsRef.current?.tracker !== tracker) return;
      prefetchArmingRef.current = null;
      if (prefetchFiredKeyRef.current === key) prefetchFiredKeyRef.current = '';
      if (prefetchKeyRef.current === key) prefetchKeyRef.current = '';
      console.warn('[prefetch] failed to arm next step');
      schedulePrefetchRetry(key, 'ipc-error');
    });
    prefetchArmingRef.current = { key, promise };
    return promise;
  };
  const autoLoopRef = useRef<{
    phase: 'idle' | 'awaiting' | 'retrying';
    baselineSteps: number;
    sessionId: string | null;
    stage: string | null;
    consecutiveMisses: number;
  }>({ phase: 'idle', baselineSteps: 0, sessionId: null, stage: null, consecutiveMisses: 0 });
  // A one-click turn can occasionally finish without a committed snapshot
  // (prose-only reply, transient error, or an interrupted stream). The backend
  // transaction safely discarded that attempt. Treat it as transient and retry
  // with bounded exponential backoff instead of aborting the whole graph run.
  const MAX_AUTO_COMPLETE_MISSES = 3;
  const [autoRetryNonce, setAutoRetryNonce] = useState(0);
  const autoRetryTimerRef = useRef<number | null>(null);

  // The global listener carries only Step bar metadata. The classroom reads
  // its own transcript through a separate, job-scoped channel.
  useEffect(() => {
    if (!api.isTauriRuntime()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    observerReady.current = import('@tauri-apps/api/event')
      .then(async ({ listen }) => {
        if (disposed) return false;
        const off = await listen<PrefetchRecord>('prefetch-record', ({ payload }) => {
          if (!disposed) prefetchActivePartsRef.current?.tracker.receive(payload);
        });
        if (disposed) off();
        else unlisten = off;
        return !disposed;
      })
      .catch(() => {
        if (!disposed) {
          console.warn('[prefetch] observer-unavailable');
          useAcademyStore.getState().showToast('无法监听后台预取，点击下一步时将直接生成');
        }
        return false;
      });
    return () => {
      disposed = true;
      observerReady.current = null;
      unlisten?.();
    };
  }, []);

  // A speculative preview belongs to exactly one visible (notebook, session).
  // Never let a stale ready record resurface if the user left the session while
  // the listener was unmounted and missed the backend's discarded event.
  useEffect(() => {
    const clearPrefetchSlots = () => {
      prefetchKeyRef.current = '';
      prefetchFiredKeyRef.current = '';
      prefetchArmingRef.current = null;
      prefetchActivePartsRef.current = null;
      prefetchRetryCountsRef.current.clear();
      prefetchExhaustedToastedRef.current.clear();
      if (prefetchRetryTimerRef.current !== null) {
        window.clearTimeout(prefetchRetryTimerRef.current);
        prefetchRetryTimerRef.current = null;
      }
      const s = useAcademyStore.getState();
      if (s.stepCandidate === null && s.pendingStepPrefetch === null) return;
      useAcademyStore.setState({ stepCandidate: null, pendingStepPrefetch: null });
    };
    clearPrefetchSlots();
    return clearPrefetchSlots;
  }, [docId, activeSessionId, viewMode, docRevision, activeStage, stepMode,
    prefetchEnabled, prefetchConfigKey, prefetchHold, activeStepIndex, docStepsLength]);

  const narrationBeats =
    focusBeats.length > 0
      ? focusBeats
      : narrationBeatsFromFocus(null, {
          bubble: focusBubble ?? '',
          pose: 'explaining',
          targetCardId: null,
        });
  const narrationSource = narrationBeatsSource(narrationBeats);

  // Stop speech cleanly when exiting step mode or switching away from session
  useEffect(() => {
    if (!stepMode || viewMode !== 'session') {
      setAutoAdvanceCountdownSec(null);
      lastHandledKeyRef.current = '';
    }
  }, [stepMode, viewMode, activeSessionId, setAutoAdvanceCountdownSec]);

  // Auto-play is a policy over one live speech run, never a second renderer.
  // Toggling it, persisting read scripts, or any other React re-entry must not
  // reset the handled key or launch an estimated countdown beside real audio.
  // `lastSpeechCompletion` is written atomically with isTtsSpeaking=false, so
  // this effect can always wait for the authoritative outcome and then act.
  useEffect(() => {
    if (activeSessionIsBranch) {
      if (autoAdvanceStep) useAcademyStore.getState().setAutoAdvanceStep(false);
      setAutoAdvanceCountdownSec(null);
      useAcademyStore.getState().setAutoAdvanceNarrationPage(null);
      return;
    }
    if (
      viewMode !== 'session' ||
      !stepMode ||
      prefetchHold ||
      autoCompleteSteps ||
      isRunning ||
      isThinking ||
      !narrationSource ||
      pendingQuestion ||
      pendingApproval
    ) {
      setAutoAdvanceCountdownSec(null);
      useAcademyStore.getState().setAutoAdvanceNarrationPage(null);
      return;
    }

    const plainNarration = narrationSource;
    const stepKey = `${activeSessionId ?? 'none'}:${activeStepIndex}:${plainNarration}`;
    // Muted Steps are claimed to prevent surprise speech. Turning the control
    // on releases only that muted claim once, so the visible unspoken Step can
    // start playback; disabling never stops a run already in flight.
    lastHandledKeyRef.current = reconcileAutoReadHandledKey({
      autoReadEnabled: speechConfig.autoReadStepBubble,
      wasEnabled: wasAutoReadEnabledRef.current,
      handledKey: lastHandledKeyRef.current,
      stepKey,
    });
    wasAutoReadEnabledRef.current = speechConfig.autoReadStepBubble;
    // A stopped final Step also needs its claim released when auto-play resumes.
    const preShouldSpeak = Boolean(speechConfig.autoReadStepBubble);
    lastHandledKeyRef.current = reconcileAutoPlayHandledKey({
      autoAdvanceEnabled: autoAdvanceStep,
      wasAutoAdvanceEnabled: wasAutoAdvanceEnabledRef.current,
      shouldSpeak: preShouldSpeak,
      isSpeaking: isTtsSpeaking,
      handledKey: lastHandledKeyRef.current,
      stepKey,
      completionMatches: lastSpeechCompletion?.source === narrationSource,
      completionOutcome: lastSpeechCompletion?.outcome ?? null,
    });
    wasAutoAdvanceEnabledRef.current = autoAdvanceStep;
    const finalSpeechUnhandled = isCompletedNow && lastHandledKeyRef.current !== stepKey;
    const shouldSpeak =
      Boolean(speechConfig.autoReadStepBubble) &&
      (!isCompletedNow || lessonNarrationPending || finalSpeechUnhandled);
    const shouldAutoAdvance = Boolean(
      autoAdvanceStep &&
        !autoCompleteSteps &&
        slideAutoAdvanceAllowed &&
        !handoverActive &&
        !isCompletedNow,
    );
    const shouldPlayFinalNarration = Boolean(
      autoAdvanceStep &&
        !autoCompleteSteps &&
        slideAutoAdvanceAllowed &&
        !handoverActive &&
        isCompletedNow,
    );
    const plan = planAutoNarration({
      eligible: true,
      shouldSpeak,
      shouldAutoAdvance,
      shouldPlayFinal: shouldPlayFinalNarration,
      isSpeaking: isTtsSpeaking,
      handledCurrent: lastHandledKeyRef.current === stepKey,
      completionMatches: lastSpeechCompletion?.source === narrationSource,
      completionOutcome: lastSpeechCompletion?.outcome ?? null,
    });

    if (plan === 'idle' || plan === 'final-complete') {
      setAutoAdvanceCountdownSec(null);
      useAcademyStore.getState().setAutoAdvanceNarrationPage(null);
      if (plan === 'final-complete') {
        // The final narration has really finished. Stop auto-play now that the
        // last page is on screen; this also reveals "继续延伸" in StepControlBar.
        useAcademyStore.getState().setAutoAdvanceStep(false);
      }
      return;
    }
    const resumeAnchor = useAcademyStore.getState().narrationResumeAnchor;
    const resumePage =
      resumeAnchor && resumeAnchor.source === narrationSource
        ? Math.max(0, resumeAnchor.pageIndex)
        : 0;

    if (plan === 'speak') {
      lastHandledKeyRef.current = stepKey;
      // The run owns its own cancellation generation and writes its completion
      // record in finally. This effect only launches it, once per Step.
      void speakNarration(narrationBeats, resumePage).catch(() => undefined);
      return;
    }
    if (plan === 'wait') {
      // Adopt a manual playback already in progress for this Step. Its store
      // completion record will drive the next decision; never launch a second
      // narration when this render first observes it.
      if (shouldSpeak) lastHandledKeyRef.current = stepKey;
      setAutoAdvanceCountdownSec(null);
      return;
    }

    let cancelled = false;
    let countdownTimer: number | null = null;
    let advanceTimer: number | null = null;
    useAcademyStore.getState().setAutoAdvanceNarrationPage(null);

    const triggerNextStep = () => {
      if (cancelled) return;
      const st = useAcademyStore.getState();
      if (
        !st.stepMode || !st.autoAdvanceStep ||
        st.activeSessionId !== activeSessionId || st.doc.id !== docId ||
        st.isRunning ||
        st.isThinking ||
        st.isTtsSpeaking ||
        st.activeStepIndex !== activeStepIndex ||
        st.autoCompleteSteps ||
        st.handoverActive ||
        st.pendingQuestion ||
        st.pendingApproval ||
        st.viewMode !== 'session' ||
        isStepBranchSession(st.doc.sessions?.find((session) => session.id === st.activeSessionId))
      ) {
        return;
      }
      const liveStage = getActiveStage(st.doc, st.activeSessionId);
      if (liveStage === 'slide') {
        const liveReadiness = slideReadiness(st.doc);
        if (!liveReadiness.ready || st.activeStepIndex >= st.doc.steps.length) return;
      } else if (!isGraphStepStage(liveStage)) {
        return;
      }
      setAutoAdvanceCountdownSec(null);
      if (st.activeStepIndex < st.doc.steps.length) {
        st.jumpToStep(st.activeStepIndex + 1);
      } else {
        const sessionId = st.activeSessionId;
        if (!sessionId) return;
        const prompt = liveStage === 'math' ? buildMathNextStepPrompt(st.doc) : buildNextStepPrompt(st.doc);
        const key = `${st.doc.id}:${sessionId}:${st.doc.steps.length}:${st.doc.revision}:${liveStage}:${prompt}`;
        // A view edit should not restart the reading countdown. If the edit
        // occurs during IPC, re-evaluate the new revision after React cleanup.
        const retryEditedView = () => {
          if (!cancelled) advanceTimer = window.setTimeout(triggerNextStep, 0);
        };
        const launchNext = async () => {
          const canPrefetch = st.config.prefetchNextStep && isGraphStepStage(liveStage) &&
            !st.prefetchHold && !prefetchBlocked(prefetchRetryCountsRef.current.get(key) ?? 0,
              prefetchRetryTimerRef.current !== null, MAX_PREFETCH_RETRIES);
          if (canPrefetch && prefetchFiredKeyRef.current !== key) {
            useAcademyStore.getState().showToast('画板已更新，正在按新版本重新预取下一步…');
          }
          // A slider release (or other late edit) just changed the revision;
          // its debounce timer may not have fired. Register the replacement
          // prefetch NOW. Await the IPC spawn acknowledgement even when the
          // timer armed it a moment ago: only then is prefetch_inflight
          // visible to run_turn, which can join it instead of launching a
          // duplicate foreground turn (old candidate was invalidated by the
          // revision change; the replacement is generated for the new state).
          if (canPrefetch) {
            await api.flushDocumentSaves();
            const beforeArm = useAcademyStore.getState();
            if (cancelled || !beforeArm.autoAdvanceStep || !beforeArm.stepMode ||
                beforeArm.doc.id !== st.doc.id ||
                beforeArm.activeSessionId !== sessionId || beforeArm.activeStepIndex !== st.activeStepIndex) return;
            if (beforeArm.doc.revision !== st.doc.revision) return retryEditedView();
            await armNextPrefetch(key, prompt, st.doc.id, sessionId);
          }
          const latest = useAcademyStore.getState();
          // The awaited IPC is short, but Stop/navigation/edit can still win.
          if (
            cancelled ||
            latest.doc.id !== st.doc.id ||
            latest.prefetchHold || teachingConfigKey(latest.config) !== prefetchConfigKey ||
            isStepCompletedNow(latest.doc, latest.activeStepIndex, latest.lessonCompleted) ||
            mainlineHasBranches(latest.doc, sessionId) ||
            latest.activeSessionId !== st.activeSessionId ||
            latest.activeStepIndex !== st.activeStepIndex ||
            getActiveStage(latest.doc, latest.activeSessionId) !== liveStage ||
            latest.isRunning ||
            latest.isThinking ||
            latest.isTtsSpeaking ||
            latest.autoAdvanceStep !== true ||
            latest.autoCompleteSteps ||
            latest.handoverActive ||
            latest.pendingQuestion ||
            latest.pendingApproval ||
            latest.viewMode !== 'session' ||
            !latest.stepMode
          ) {
            return;
          }
          if (latest.doc.revision !== st.doc.revision) return retryEditedView();
          void latest.sendPrompt(prompt, true, null, undefined, undefined, true);
        };
        void launchNext();
      }
    };

    const startTextCountdown = (totalMs: number, syncVisiblePages = true, startPageIndex = 0) => {
      if (cancelled) return;
      if (!syncVisiblePages) {
        useAcademyStore.getState().setAutoAdvanceNarrationPage(null);
      }
      const read = useAcademyStore.getState().narrationRead;
      const pageTexts =
        read?.ready && read.source === narrationSource
          ? read.pages.map((page) => page.text)
          : narrationBeats.flatMap((beat) =>
              splitNarrationSegments(
                normalizeCompanionRichText(beat.bubble),
                NARRATION_TTS_SEGMENT_MAX_CHARS,
                activeStage === 'slide',
              ),
            );
      const pageCosts = pageTexts.map((text) => Math.max(1, estimateNarrationMs(text)));
      const timeline = computeRemainingNarrationTimeline(
        pageCosts,
        syncVisiblePages ? startPageIndex : 0,
        totalMs,
      );
      const effectiveMs = syncVisiblePages ? timeline.remainingMs : totalMs;
      const startedAt = Date.now();
      const paintTimedPage = () => {
        if (cancelled || !syncVisiblePages || timeline.pageBoundaries.length === 0) return;
        const elapsed = Date.now() - startedAt;
        let offset = 0;
        while (offset < timeline.pageBoundaries.length - 1 && elapsed >= timeline.pageBoundaries[offset]) {
          offset += 1;
        }
        useAcademyStore.getState().setAutoAdvanceNarrationPage(timeline.startPage + offset);
      };
      if (syncVisiblePages) paintTimedPage();
      const targetAt = Date.now() + effectiveMs;
      setAutoAdvanceCountdownSec(Math.max(1, Math.ceil(effectiveMs / 1000)));
      countdownTimer = window.setInterval(() => {
        if (cancelled) return;
        paintTimedPage();
        const left = Math.max(0, Math.ceil((targetAt - Date.now()) / 1000));
        setAutoAdvanceCountdownSec(left > 0 ? left : null);
      }, 400);
      advanceTimer = window.setTimeout(() => {
        paintTimedPage();
        if (countdownTimer !== null) {
          window.clearInterval(countdownTimer);
          countdownTimer = null;
        }
        setAutoAdvanceCountdownSec(null);
        if (shouldAutoAdvance) triggerNextStep();
        else if (shouldPlayFinalNarration) {
          // Text-timed final reading reached its last page. Do not leave the
          // auto-play control armed with nowhere further to go.
          useAcademyStore.getState().setAutoAdvanceStep(false);
        }
      }, effectiveMs);
    };

    if (plan === 'pause-then-advance') {
      // All clips have ended naturally; keep the last page visible for a short
      // breath and let the user see it before asking for / moving to the next Step.
      startTextCountdown(1200, false);
    } else if (plan === 'timed-advance' || plan === 'timed-final') {
      startTextCountdown(estimateNarrationMs(plainNarration), true, resumePage);
    }

    return () => {
      cancelled = true;
      if (countdownTimer !== null) window.clearInterval(countdownTimer);
      if (advanceTimer !== null) window.clearTimeout(advanceTimer);
      setAutoAdvanceCountdownSec(null);
      useAcademyStore.getState().setAutoAdvanceNarrationPage(null);
    };
  }, [
    viewMode,
    activeSessionId,
    stepMode,
    isRunning,
    isThinking,
    activeStepIndex,
    docId,
    prefetchConfigKey,
    prefetchHold,
    narrationSource,
    handoverActive,
    isCompletedNow,
    pendingQuestion,
    pendingApproval,
    speechConfig.autoReadStepBubble,
    lessonNarrationPending,
    autoAdvanceStep,
    autoCompleteSteps,
    slideAutoAdvanceAllowed,
    activeSessionIsBranch,
    isTtsSpeaking,
    lastSpeechCompletion,
    speakNarration,
    setAutoAdvanceCountdownSec,
  ]);

  // 「一键完成全图」loop: reuses the same one-step sendPrompt as the manual Next button.
  // `autoLoopRef.phase === 'awaiting'` means we already triggered a turn and are waiting for it
  // to finish; progress is measured by a new Step snapshot, never by text / TTS completion.
  useEffect(() => {
    const loop = autoLoopRef.current;

    if (!autoCompleteSteps) {
      loop.phase = 'idle';
      loop.baselineSteps = 0;
      loop.sessionId = null;
      loop.stage = null;
      loop.consecutiveMisses = 0;
      if (autoRetryTimerRef.current !== null) {
        window.clearTimeout(autoRetryTimerRef.current);
        autoRetryTimerRef.current = null;
      }
      return;
    }

    const st = useAcademyStore.getState();
    const stopLoop = (message?: string) => {
      loop.phase = 'idle';
      loop.baselineSteps = 0;
      loop.sessionId = null;
      loop.stage = null;
      loop.consecutiveMisses = 0;
      if (autoRetryTimerRef.current !== null) {
        window.clearTimeout(autoRetryTimerRef.current);
        autoRetryTimerRef.current = null;
      }
      st.setAutoCompleteSteps(false, { silent: true });
      if (message) st.showToast(message);
    };

    if (activeSessionIsBranch) {
      stopLoop('已进入支线，已停止「一键完成全图」');
      return;
    }
    if (loop.sessionId === null && loop.stage === null) {
      loop.sessionId = activeSessionId;
      loop.stage = activeStage;
    }
    if (viewMode !== 'session' || !stepMode) {
      stopLoop();
      return;
    }
    if (activeSessionId !== loop.sessionId || activeStage !== loop.stage) {
      stopLoop('舞台或会话已切换，已停止「一键完成全图」');
      return;
    }
    if (!isGraphStepStage(activeStage)) {
      stopLoop();
      return;
    }
    if (isCompletedNow) {
      stopLoop('一键全图已生成 ✓');
      return;
    }
    // Handover / AskUser / approval pauses the loop (never auto-answers for the learner).
    if (handoverActive || pendingQuestion || pendingApproval) return;
    if (isRunning || isThinking) return;

    // Read fresh state before triggering so duplicate renders / double effects can't double-send.
    const live = useAcademyStore.getState();
    if (live.isRunning || live.isThinking || live.autoCompleteSteps !== true) return;

    if (loop.phase === 'awaiting') {
      if (live.doc.steps.length > loop.baselineSteps) {
        loop.phase = 'idle';
        loop.consecutiveMisses = 0;
      } else {
        loop.consecutiveMisses += 1;
        if (loop.consecutiveMisses > MAX_AUTO_COMPLETE_MISSES) {
          stopLoop(`连续 ${MAX_AUTO_COMPLETE_MISSES + 1} 次未产出新的 Step，已停止「一键完成全图」`);
          return;
        }
        loop.phase = 'retrying';
        const delayMs = 600 * loop.consecutiveMisses;
        if (autoRetryTimerRef.current === null) {
          autoRetryTimerRef.current = window.setTimeout(() => {
            autoRetryTimerRef.current = null;
            setAutoRetryNonce((value) => value + 1);
          }, delayMs);
        }
        return;
      }
    }

    if (live.activeStepIndex < live.doc.steps.length) {
      // Same as the manual Next button: walk forward through existing snapshots first.
      live.jumpToStep(live.activeStepIndex + 1);
      return;
    }

    loop.phase = 'awaiting';
    loop.baselineSteps = live.doc.steps.length;
    void live.sendPrompt(
      activeStage === 'math' ? buildMathNextStepPrompt(live.doc) : buildNextStepPrompt(live.doc),
      true,
      null,
      undefined,
      undefined,
      true,
    );
  }, [
    autoCompleteSteps,
    autoRetryNonce,
    viewMode,
    stepMode,
    activeSessionId,
    activeStage,
    isCompletedNow,
    handoverActive,
    pendingQuestion,
    pendingApproval,
    isRunning,
    isThinking,
    activeStepIndex,
    docStepsLength,
    activeSessionIsBranch,
  ]);

  // Speculative next-Step generation driven by what the learner is actually viewing:
  // if Step 5 is on screen, its snapshot is committed/non-final, and no Step 6 exists
  // yet, start generating Step 6 in the backend shadow buffer immediately. This also
  // covers sessions restored from disk, stopping auto-complete, or edits that
  // invalidated an earlier speculative buffer. The turn-finished path is intentionally
  // NOT the trigger (it used to be the only trigger and missed every restored view).
  useEffect(() => {
    if (
      viewMode !== 'session' ||
      !stepMode ||
      !prefetchEnabled ||
      autoCompleteSteps ||
      isRunning ||
      isThinking ||
      handoverActive ||
      pendingQuestion ||
      pendingApproval ||
      activeSessionIsBranch
    ) {
      return;
    }
    if (!activeSessionId || !isGraphStepStage(activeStage)) return;
    const live = useAcademyStore.getState();
    if (
      live.doc.id !== docId ||
      live.activeSessionId !== activeSessionId ||
      live.isRunning ||
      live.isThinking ||
      live.autoCompleteSteps ||
      live.prefetchHold ||
      live.handoverActive ||
      live.pendingQuestion ||
      live.pendingApproval ||
      mainlineHasBranches(live.doc, activeSessionId) ||
      isStepBranchSession(live.doc.sessions?.find((s) => s.id === live.activeSessionId)) ||
      !live.stepMode
    ) {
      return;
    }
    const steps = live.doc.steps ?? [];
    const last = steps[steps.length - 1];
    // Only when looking at the last committed Step and its next Step does not exist.
    if (
      !last ||
      live.activeStepIndex !== steps.length ||
      last.isFinal ||
      live.lessonCompleted ||
      isStepCompletedNow(live.doc, live.activeStepIndex, live.lessonCompleted)
    ) {
      return;
    }
    const prompt =
      activeStage === 'math' ? buildMathNextStepPrompt(live.doc) : buildNextStepPrompt(live.doc);
    // Revision participates in the key: learner edits invalidate the shadow buffer
    // (and its base revision) in the backend, so a new revision asks for a fresh one.
    // Wait for a short quiet period so a drag, slider move or rapid typing does
    // not schedule one costly LLM prefetch per persisted revision.
    const key = `${live.doc.id}:${activeSessionId}:${steps.length}:${live.doc.revision}:${activeStage}:${prompt}`;
    if (prefetchActivePartsRef.current && prefetchActivePartsRef.current.key !== key && prefetchRetryTimerRef.current !== null) {
      window.clearTimeout(prefetchRetryTimerRef.current);
      prefetchRetryTimerRef.current = null;
    }
    const retries = prefetchRetryCountsRef.current.get(key) ?? 0;
    if (prefetchBlocked(retries, prefetchRetryTimerRef.current !== null, MAX_PREFETCH_RETRIES)) return;
    if (prefetchKeyRef.current === key) return;
    prefetchKeyRef.current = key;
    let fired = false;
    const timer = window.setTimeout(() => {
      fired = true;
      // Auto-advance may already have armed this exact revision while its
      // debounce timer was pending; never cancel/restart that same job.
      if (prefetchFiredKeyRef.current === key) return;
      void armNextPrefetch(key, prompt, live.doc.id, activeSessionId);
    }, retries ? 0 : 450);
    return () => {
      window.clearTimeout(timer);
      // A cancelled timer never reached the backend. Release its reservation
      // so returning to the same revision can schedule the prefetch again.
      if (prefetchFiredKeyRef.current === key) return;
      if (!fired && prefetchKeyRef.current === key) prefetchKeyRef.current = '';
    };
  }, [
    viewMode,
    stepMode,
    autoCompleteSteps,
    prefetchHold,
    activeSessionIsBranch,
    isRunning,
    isThinking,
    handoverActive,
    pendingQuestion,
    pendingApproval,
    activeStage,
    activeSessionId,
    docId,
    docRevision,
    docStepsLength,
    activeStepIndex,
    lessonCompleted,
    prefetchEnabled,
    prefetchConfigKey,
    prefetchRetryNonce,
  ]);

  // If the controller unmounts (leaving the session, flashcard stage, …) never leave a stale flag.
  useEffect(
    () => () => {
      if (autoRetryTimerRef.current !== null) {
        window.clearTimeout(autoRetryTimerRef.current);
        autoRetryTimerRef.current = null;
      }
      if (prefetchRetryTimerRef.current !== null) {
        window.clearTimeout(prefetchRetryTimerRef.current);
        prefetchRetryTimerRef.current = null;
      }
      const live = useAcademyStore.getState();
      if (live.autoCompleteSteps) live.setAutoCompleteSteps(false, { silent: true });
    },
    [],
  );

  return null;
};
