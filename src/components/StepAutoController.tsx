import React, { useEffect, useRef } from 'react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { estimateNarrationMs } from '@/utils/audio';

/**
 * Headless controller that powers:
 * 1. Default Narration TTS auto-playback whenever `speechConfig.autoReadStepBubble` is enabled.
 * 2. Automatic Step Progression across ALL teaching stages (Canvas / Mindmap / Slide / Socratic):
 *    - When TTS auto-read is ON: advances cleanly ~1.2s after TTS playback finishes (with text-duration fallback if TTS fails).
 *    - When TTS auto-read is OFF: estimates comfortable reading time from text length, ticks a live countdown, and advances automatically.
 *    - Automatically pauses whenever Socratic handover, AskUser, Command Approval, or lesson completion occurs.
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
    doc,
    speakText,
    stopSpeaking,
    jumpToStep,
    sendPrompt,
    setAutoAdvanceCountdownSec,
  } = useAcademyStore();

  const lastHandledKeyRef = useRef<string>('');

  const currentSnap = doc.steps.find((s) => s.stepIndex === activeStepIndex);
  const isCompletedNow =
    Boolean(currentSnap?.isFinal) || (lessonCompleted && activeStepIndex >= doc.steps.length);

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
    const shouldAutoAdvance = Boolean(autoAdvanceStep && !handoverActive && !isCompletedNow);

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
        st.handoverActive ||
        st.pendingQuestion ||
        st.pendingApproval ||
        st.viewMode !== 'session'
      ) {
        return;
      }
      setAutoAdvanceCountdownSec(null);
      if (st.activeStepIndex < st.doc.steps.length) {
        st.jumpToStep(st.activeStepIndex + 1);
      } else {
        const prompt =
          st.doc.steps.length === 0
            ? `请围绕当前笔记本《${st.doc.title}》开始真实单步讲解 Step 1：只推进一个最小认知增量（调用画布/导图工具并调用 stage_point_and_say），然后立刻调用 commit_step 结束本轮把控制权交给我。`
            : '继续下一步（Step 推演）：只推进一个最小认知增量并调用 commit_step 暂停。';
        void st.sendPrompt(prompt, true, null);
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
    speakText,
    stopSpeaking,
    jumpToStep,
    sendPrompt,
    setAutoAdvanceCountdownSec,
  ]);

  return null;
};
