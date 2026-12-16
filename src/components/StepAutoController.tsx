import React, { useEffect, useRef } from 'react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { estimateNarrationMs } from '@/utils/audio';
import { slideReadiness } from '@/utils/slideReadiness';
import {
  buildMathNextStepPrompt,
  buildNextStepPrompt,
  getActiveStage,
  isGraphStepStage,
  isStepCompletedNow,
} from '@/utils/stepFlow';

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
  const {
    viewMode,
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
    speechConfig,
    autoAdvanceStep,
    autoCompleteSteps,
    doc,
    speakText,
    setAutoAdvanceCountdownSec,
  } = useAcademyStore();

  const lastHandledKeyRef = useRef<string>('');
  const autoLoopRef = useRef<{
    phase: 'idle' | 'awaiting';
    baselineSteps: number;
    sessionId: string | null;
    stage: string | null;
  }>({ phase: 'idle', baselineSteps: 0, sessionId: null, stage: null });

  const activeSession =
    viewMode === 'session'
      ? (doc.sessions ?? []).find((session) => session.id === activeSessionId) ?? null
      : null;
  const activeStage = activeSession?.activeStage ?? 'none';
  const isCompletedNow = isStepCompletedNow(doc, activeStepIndex, lessonCompleted);
  const slideInfo = slideReadiness(doc);
  const slideAutoAdvanceAllowed =
    activeStage !== 'slide' || (slideInfo.ready && doc.steps.length > 0);

  // Stop speech cleanly when exiting step mode or switching away from session
  useEffect(() => {
    if (!stepMode || viewMode !== 'session') {
      setAutoAdvanceCountdownSec(null);
      lastHandledKeyRef.current = '';
    }
  }, [stepMode, viewMode, activeSessionId, setAutoAdvanceCountdownSec]);

  useEffect(() => {
    if (
      viewMode !== 'session' ||
      !stepMode ||
      isRunning ||
      isThinking ||
      !focusBubble?.trim() ||
      pendingQuestion ||
      pendingApproval
    ) {
      setAutoAdvanceCountdownSec(null);
      return;
    }

    const narrationText = focusBubble.trim();
    const stepKey = `${activeSessionId ?? 'none'}:${activeStepIndex}:${narrationText.slice(0, 64)}`;
    const shouldSpeak = Boolean(speechConfig.autoReadStepBubble);
    const shouldAutoAdvance = Boolean(
      autoAdvanceStep &&
        !autoCompleteSteps &&
        slideAutoAdvanceAllowed &&
        !handoverActive &&
        !isCompletedNow,
    );

    if (!shouldSpeak && !shouldAutoAdvance) {
      setAutoAdvanceCountdownSec(null);
      return;
    }

    let cancelled = false;
    let countdownTimer: number | null = null;
    let advanceTimer: number | null = null;

    const triggerNextStep = () => {
      if (cancelled) return;
      const st = useAcademyStore.getState();
      if (
        !st.stepMode ||
        st.isRunning ||
        st.isThinking ||
        st.autoCompleteSteps ||
        st.handoverActive ||
        st.pendingQuestion ||
        st.pendingApproval ||
        st.viewMode !== 'session'
      ) {
        return;
      }
      // Slide 备课阶段 / 尚未开始讲解时绝不自动推进。
      const liveStage = getActiveStage(st.doc, st.activeSessionId);
      if (liveStage === 'slide') {
        const liveReadiness = slideReadiness(st.doc);
        if (!liveReadiness.ready || st.doc.steps.length === 0) return;
      }
      setAutoAdvanceCountdownSec(null);
      if (st.activeStepIndex < st.doc.steps.length) {
        st.jumpToStep(st.activeStepIndex + 1);
      } else {
        void st.sendPrompt(
          liveStage === 'math' ? buildMathNextStepPrompt(st.doc) : buildNextStepPrompt(st.doc),
          true,
          null,
        );
      }
    };

    const startTextCountdown = (totalMs: number) => {
      if (cancelled || !shouldAutoAdvance) return;
      const targetAt = Date.now() + totalMs;
      setAutoAdvanceCountdownSec(Math.max(1, Math.ceil(totalMs / 1000)));
      countdownTimer = window.setInterval(() => {
        if (cancelled) return;
        const left = Math.max(0, Math.ceil((targetAt - Date.now()) / 1000));
        setAutoAdvanceCountdownSec(left > 0 ? left : null);
      }, 400);
      advanceTimer = window.setTimeout(() => {
        if (countdownTimer !== null) {
          window.clearInterval(countdownTimer);
          countdownTimer = null;
        }
        triggerNextStep();
      }, totalMs);
    };

    const run = async () => {
      if (shouldSpeak && lastHandledKeyRef.current !== stepKey) {
        lastHandledKeyRef.current = stepKey;
        const playedNaturally = await speakText(narrationText);
        if (cancelled) return;
        if (shouldAutoAdvance) {
          if (playedNaturally) {
            // Brief natural breathing pause after TTS finishes, then advance
            startTextCountdown(1200);
          } else {
            // TTS failed/unavailable -> gracefully fall back to text-duration estimation
            startTextCountdown(estimateNarrationMs(narrationText));
          }
        }
        return;
      }

      if (shouldAutoAdvance) {
        startTextCountdown(estimateNarrationMs(narrationText));
      }
    };

    void run();

    return () => {
      cancelled = true;
      if (countdownTimer !== null) window.clearInterval(countdownTimer);
      if (advanceTimer !== null) window.clearTimeout(advanceTimer);
      setAutoAdvanceCountdownSec(null);
    };
  }, [
    viewMode,
    activeSessionId,
    stepMode,
    isRunning,
    isThinking,
    activeStepIndex,
    focusBubble,
    handoverActive,
    isCompletedNow,
    pendingQuestion,
    pendingApproval,
    speechConfig.autoReadStepBubble,
    autoAdvanceStep,
    autoCompleteSteps,
    slideAutoAdvanceAllowed,
    speakText,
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
      return;
    }

    const st = useAcademyStore.getState();
    const stopLoop = (message?: string) => {
      loop.phase = 'idle';
      loop.baselineSteps = 0;
      loop.sessionId = null;
      loop.stage = null;
      st.setAutoCompleteSteps(false, { silent: true });
      if (message) st.showToast(message);
    };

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
      stopLoop('全图讲解已完成 ✓');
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
      } else {
        // The turn finished (success/error/abort) without a new Step: never retry blindly.
        stopLoop('本轮未产出新的 Step，已停止「一键完成全图」');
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
    );
  }, [
    autoCompleteSteps,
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
    doc.steps.length,
  ]);

  // If the controller unmounts (leaving the session, flashcard stage, …) never leave a stale flag.
  useEffect(
    () => () => {
      const live = useAcademyStore.getState();
      if (live.autoCompleteSteps) live.setAutoCompleteSteps(false, { silent: true });
    },
    [],
  );

  return null;
};
