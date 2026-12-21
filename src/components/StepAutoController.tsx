import React, { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAcademyStore } from '@/store/useAcademyStore';
import { estimateNarrationMs } from '@/utils/audio';
import { planAutoNarration, reconcileAutoReadHandledKey } from '@/utils/narrationAutoPlay';
import { slideReadiness } from '@/utils/slideReadiness';
import {
  narrationBeatsFromFocus,
  narrationBeatsSource,
  normalizeCompanionRichText,
  splitNarrationSegments,
} from '@/utils/narration';
import { NARRATION_TTS_SEGMENT_MAX_CHARS } from '@/utils/ttsReadScript';
import type { PrefetchUpdate } from '@/types/prefetch';
import * as api from '@/api/kernel';
import {
  buildMathNextStepPrompt,
  buildNextStepPrompt,
  getActiveStage,
  isGraphStepStage,
  isStepCompletedNow,
} from '@/utils/stepFlow';
import { isStepBranchSession } from '@/utils/sessionBranches';
import { mainlineHasThreeTierBranches } from '@/utils/mainlineBranchPolicy';

/**
 * Headless controller that powers:
 * 1. Default Narration TTS auto-playback whenever `speechConfig.autoReadStepBubble` is enabled.
 * 2. Automatic Step Progression across teaching stages (Canvas / Mindmap / Slide):
 *    - When TTS auto-read is ON: advances cleanly ~1.2s after TTS playback finishes (with text-duration fallback if TTS fails).
 *    - When TTS auto-read is OFF: estimates comfortable reading time from text length, ticks a live countdown, and advances automatically.
 *    - Pauses whenever Socratic handover, AskUser, Command Approval, or lesson completion occurs.
 *    - Slide mode only auto-advances after the deck + every page's speaker notes are ready AND a lecture Step exists.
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
    slideAutoAdvanceAllowed,
    docId,
    docRevision,
    docStepsLength,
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
        slideAutoAdvanceAllowed: activeStage !== 'slide'
          || (slideReadiness(s.doc).ready && s.doc.steps.length > 0),
        docId: s.doc.id, docRevision: s.doc.revision, docStepsLength: s.doc.steps.length,
        speakNarration: s.speakNarration, setAutoAdvanceCountdownSec: s.setAutoAdvanceCountdownSec,
      };
    }),
  );
  const lastHandledKeyRef = useRef<string>('');
  const wasAutoReadEnabledRef = useRef<boolean>(Boolean(speechConfig.autoReadStepBubble));
  const prefetchKeyRef = useRef<string>('');
  // `prefetchKeyRef` reserves a revision; this ref records that the IPC which
  // actually registers the backend job was dispatched. Auto-advance can then
  // join that inflight job instead of racing the 450ms debounce with a real turn.
  const prefetchFiredKeyRef = useRef<string>('');
  const prefetchArmingRef = useRef<{ key: string; promise: Promise<void> } | null>(null);
  const armNextPrefetch = (key: string, prompt: string, docId: string, sessionId: string): Promise<void> => {
    const existing = prefetchArmingRef.current;
    if (prefetchFiredKeyRef.current === key && existing?.key === key) return existing.promise;
    prefetchKeyRef.current = key;
    prefetchFiredKeyRef.current = key;
    const promise = api.prefetchNextStep(prompt, docId, sessionId).then(() => undefined).catch((error) => {
      if (prefetchFiredKeyRef.current === key) prefetchFiredKeyRef.current = '';
      if (prefetchKeyRef.current === key) prefetchKeyRef.current = '';
      console.warn('[prefetch] failed to arm next step', error);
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

  // The prefetch job is a silent writer. It only tells the UI that a complete
  // next Step is ready (metadata, never reasoning/tools/prose) so the Step bar
  // can show the candidate node.
  useEffect(() => {
    if (!api.isTauriRuntime()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void import('@tauri-apps/api/event')
      .then(async ({ listen }) => {
        if (disposed) return;
        try {
          const off = await listen<PrefetchUpdate>('prefetch-record', (event) => {
            useAcademyStore.getState().applyStepCandidate(event.payload);
          });
          if (disposed) off();
          else unlisten = off;
        } catch (error) {
          console.warn('[prefetch-record] listener unavailable', error);
        }
      })
      .catch((error) => console.warn('[prefetch-record] event module unavailable', error));
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  // A speculative preview belongs to exactly one visible (notebook, session).
  // Never let a stale ready record resurface if the user left the session while
  // the listener was unmounted and missed the backend's discarded event.
  useEffect(() => {
    useAcademyStore.setState({ stepCandidate: null, pendingStepPrefetch: null });
    return () => {
      useAcademyStore.setState({ stepCandidate: null, pendingStepPrefetch: null });
    };
  }, [docId, activeSessionId, viewMode]);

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
    const stepKey = `${activeSessionId ?? 'none'}:${activeStepIndex}:${plainNarration.slice(0, 128)}`;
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
    if (plan === 'speak') {
      lastHandledKeyRef.current = stepKey;
      // The run owns its own cancellation generation and writes its completion
      // record in finally. This effect only launches it, once per Step.
      void speakNarration(narrationBeats).catch(() => undefined);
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
        !st.stepMode ||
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
        if (!liveReadiness.ready || st.doc.steps.length === 0) return;
      }
      setAutoAdvanceCountdownSec(null);
      if (st.activeStepIndex < st.doc.steps.length) {
        st.jumpToStep(st.activeStepIndex + 1);
      } else {
        const sessionId = st.activeSessionId;
        if (!sessionId) return;
        const prompt = liveStage === 'math' ? buildMathNextStepPrompt(st.doc) : buildNextStepPrompt(st.doc);
        const key = `${st.doc.id}:${sessionId}:${st.doc.steps.length}:${st.doc.revision}:${liveStage}:${prompt}`;
        const launchNext = async () => {
          if (prefetchFiredKeyRef.current !== key) {
            useAcademyStore.getState().showToast('画板已更新，正在按新版本重新预取下一步…');
          }
          // A slider release (or other late edit) just changed the revision;
          // its debounce timer may not have fired. Register the replacement
          // prefetch NOW. Await the IPC spawn acknowledgement even when the
          // timer armed it a moment ago: only then is prefetch_inflight
          // visible to run_turn, which can join it instead of launching a
          // duplicate foreground turn (old candidate was invalidated by the
          // revision change; the replacement is generated for the new state).
          await armNextPrefetch(key, prompt, st.doc.id, sessionId);
          const latest = useAcademyStore.getState();
          // The awaited IPC is short, but Stop/navigation/edit can still win.
          if (
            cancelled ||
            latest.doc.id !== st.doc.id ||
            latest.doc.revision !== st.doc.revision ||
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
          void latest.sendPrompt(prompt, true, null, undefined, undefined, true);
        };
        void launchNext();
      }
    };

    const startTextCountdown = (totalMs: number, syncVisiblePages = true) => {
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
              ),
            );
      const pageCosts = pageTexts.map((text) => Math.max(1, estimateNarrationMs(text)));
      const totalPageCost = pageCosts.reduce((sum, cost) => sum + cost, 0) || 1;
      const pageBoundaries: number[] = [];
      let cumulativeCost = 0;
      for (const cost of pageCosts) {
        cumulativeCost += cost;
        pageBoundaries.push((totalMs * cumulativeCost) / totalPageCost);
      }
      const startedAt = Date.now();
      const paintTimedPage = () => {
        if (cancelled || !syncVisiblePages || pageBoundaries.length === 0) return;
        const elapsed = Date.now() - startedAt;
        let page = 0;
        while (page < pageBoundaries.length - 1 && elapsed >= pageBoundaries[page]) page += 1;
        useAcademyStore.getState().setAutoAdvanceNarrationPage(page);
      };
      if (syncVisiblePages) paintTimedPage();
      const targetAt = Date.now() + totalMs;
      setAutoAdvanceCountdownSec(Math.max(1, Math.ceil(totalMs / 1000)));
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
      }, totalMs);
    };

    if (plan === 'pause-then-advance') {
      // All clips have ended naturally; keep the last page visible for a short
      // breath and let the user see it before asking for / moving to the next Step.
      startTextCountdown(1200, false);
    } else if (plan === 'timed-advance' || plan === 'timed-final') {
      startTextCountdown(estimateNarrationMs(plainNarration));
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
    focusBubble,
    focusBeats,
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
      mainlineHasThreeTierBranches(live.doc, activeSessionId) ||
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
    if (prefetchKeyRef.current === key) return;
    prefetchKeyRef.current = key;
    let fired = false;
    const timer = window.setTimeout(() => {
      fired = true;
      // Auto-advance may already have armed this exact revision while its
      // debounce timer was pending; never cancel/restart that same job.
      if (prefetchFiredKeyRef.current === key) return;
      void armNextPrefetch(key, prompt, live.doc.id, activeSessionId);
    }, 450);
    return () => {
      window.clearTimeout(timer);
      // A cancelled timer never reached the backend. Release its reservation
      // so returning to the same revision can schedule the prefetch again.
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
  ]);

  // If the controller unmounts (leaving the session, flashcard stage, …) never leave a stale flag.
  useEffect(
    () => () => {
      if (autoRetryTimerRef.current !== null) {
        window.clearTimeout(autoRetryTimerRef.current);
        autoRetryTimerRef.current = null;
      }
      const live = useAcademyStore.getState();
      if (live.autoCompleteSteps) live.setAutoCompleteSteps(false, { silent: true });
    },
    [],
  );

  return null;
};
