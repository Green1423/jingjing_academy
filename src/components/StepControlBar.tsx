import React, { useLayoutEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  FastForward,
  FileText,
  Loader2,
  Maximize2,
  Pause,
  Play,
  Send,
  Sparkles,
  Square,
  StickyNote,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import {
  buildSlidePrepPrompt,
  buildSlideStartPrompt,
  slideReadiness,
} from '@/utils/slideReadiness';
import {
  buildMathNextStepPrompt,
  buildNextStepPrompt,
  isGraphStepStage,
  isStepCompletedNow,
} from '@/utils/stepFlow';
import { isStepBranchSession, sessionBranchParentId } from '@/utils/sessionBranches';
import { autoCompleteBlock, automaticTurnBlockMessage } from '@/utils/stepGenerationGate';
import { sessionTurnKey } from '@/store/documentHelpers';
import { narrationBeatsSource } from '@/utils/narration';

/**
 * Floating M3 Step Control Pill in Step Explanation Mode.
 * Drives genuine Turn-by-Turn stepping + Snapshot Time Travel + Non-linear Branch Fork.
 */
interface StepControlBarProps {
  /** Render inside the shared bottom footer instead of floating absolutely. */
  embedded?: boolean;
  /** Completed Step: the learner opened the continuation-topic chooser. */
  extensionOpen?: boolean;
  onOpenExtension?: () => void;
  onCloseExtension?: () => void;
}

export const StepControlBar: React.FC<StepControlBarProps> = ({
  embedded = false,
  extensionOpen = false,
  onOpenExtension,
  onCloseExtension,
}) => {
  const { viewMode,
    activeSessionId,
    stepMode,
    docId,
    docRevision,
    steps,
    sessions,
    slideDeck,
    config,
    activeStepIndex,
    isRunning,
    isThinking,
    handoverActive,
    handoverTitle,
    handoverQuestions,
    socraticModalOpen,
    setSocraticModalOpen,
    focusBubble,
    focusBeats,
    sendPrompt,
    stopGeneration,
    lessonCompleted,
    lessonNarrationPending,
    lessonNextSuggestions,
    exitStepMode,
    stepCandidate,
    pendingStepPrefetch,
    sendStepFollowup,
    speechConfig,
    updateSpeechConfigPartial,
    isTtsSpeaking,
    lastSpeechCompletion,
    autoAdvanceStep,
    setAutoAdvanceStep,
    autoAdvanceCountdownSec,
    narrationResumeAnchor,
    autoCompleteSteps,
    setAutoCompleteSteps,
    pendingQuestion,
    pendingApproval, } = useAcademyStore(
    useShallow((s) => ({ viewMode: s.viewMode, activeSessionId: s.activeSessionId, stepMode: s.stepMode, docId: s.doc.id, docRevision: s.doc.revision, steps: s.doc.steps, sessions: s.doc.sessions, slideDeck: s.doc.slideDeck, config: s.config, activeStepIndex: s.activeStepIndex, isRunning: s.isRunning, isThinking: s.isThinking, handoverActive: s.handoverActive, handoverTitle: s.handoverTitle, handoverQuestions: s.handoverQuestions, socraticModalOpen: s.socraticModalOpen, setSocraticModalOpen: s.setSocraticModalOpen, focusBubble: s.focusBubble, focusBeats: s.focusBeats, sendPrompt: s.sendPrompt, stopGeneration: s.stopGeneration, lessonCompleted: s.lessonCompleted, lessonNarrationPending: s.lessonNarrationPending, lessonNextSuggestions: s.lessonNextSuggestions, exitStepMode: s.exitStepMode, stepCandidate: s.stepCandidate, pendingStepPrefetch: s.pendingStepPrefetch, sendStepFollowup: s.sendStepFollowup, speechConfig: s.speechConfig, updateSpeechConfigPartial: s.updateSpeechConfigPartial, isTtsSpeaking: s.isTtsSpeaking, lastSpeechCompletion: s.lastSpeechCompletion, autoAdvanceStep: s.autoAdvanceStep, setAutoAdvanceStep: s.setAutoAdvanceStep, autoAdvanceCountdownSec: s.autoAdvanceCountdownSec, narrationResumeAnchor: s.narrationResumeAnchor, autoCompleteSteps: s.autoCompleteSteps, setAutoCompleteSteps: s.setAutoCompleteSteps, pendingQuestion: s.pendingQuestion, pendingApproval: s.pendingApproval })),
  );

  const [socraticAnswer, setSocraticAnswer] = useState('');

  const activeSession =
    viewMode === 'session'
      ? (sessions ?? []).find((s) => s.id === activeSessionId) ?? null
      : null;
  const activeStage = activeSession?.activeStage ?? 'none';
  // Only Step follow-up forks are side Q&A. A delegated teaching-task is a
  // real lesson and must keep its autoplay / one-click completion / Next.
  const isBranchActive = isStepBranchSession(activeSession);
  const branchParentId = isBranchActive
    ? sessionBranchParentId(activeSession)
    : null;
  const mainlineSessionId = branchParentId ?? activeSessionId;
  const isGraphStage = isGraphStepStage(activeStage);
  const canShowPrefetch = stepMode && config.prefetchNextStep && isGraphStage &&
    !isBranchActive && !lessonCompleted && !steps.at(-1)?.isFinal && !handoverActive &&
    !pendingQuestion && !pendingApproval;
  const stepCandidateVisible = Boolean(
    canShowPrefetch && !isRunning && !isThinking &&
    stepCandidate &&
    stepCandidate.notebookId === docId &&
    stepCandidate.sessionId === mainlineSessionId &&
    stepCandidate.turnKey === sessionTurnKey(docId, mainlineSessionId) &&
    stepCandidate.baseCanvasRev === docRevision &&
    stepCandidate.nextStepNumber === steps.length + 1 &&
    activeStepIndex === steps.length,
  );
  // The queued metadata is emitted as soon as the backend shadow job exists.
  // Show the next Step immediately after the current last node as a loading
  // placeholder; it is not clickable until `ready` replaces it with a candidate.
  const pendingStepVisible = Boolean(
    canShowPrefetch &&
    !stepCandidateVisible &&
    pendingStepPrefetch &&
    pendingStepPrefetch.notebookId === docId &&
    pendingStepPrefetch.sessionId === mainlineSessionId &&
    pendingStepPrefetch.turnKey === sessionTurnKey(docId, mainlineSessionId) &&
    pendingStepPrefetch.baseCanvasRev === docRevision &&
    pendingStepPrefetch.nextStepNumber === steps.length + 1 &&
    activeStepIndex === steps.length,
  );
  const slideInfo = slideReadiness({ steps, slideDeck });
  const slideNeedsPrep = stepMode && activeStage === 'slide' && !slideInfo.ready;
  const slideNeedsStart =
    stepMode && activeStage === 'slide' && slideInfo.ready && steps.length === 0;

  const showSocraticBox =
    (handoverActive || config.teachingMode === 'socratic-drill') && !isRunning && !socraticModalOpen;

  const timelineRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const rail = timelineRef.current;
    if (!rail) return;
    const revealStep = () => {
      const target = rail.querySelector<HTMLElement>(
        pendingStepVisible || stepCandidateVisible
          ? '[data-step-state="loading"], [data-step-state="candidate"]'
          : '[aria-current="step"]',
      );
      if (!target) return;
      const bounds = rail.getBoundingClientRect();
      const node = target.getBoundingClientRect();
      // Keep navigation inside the timeline, never scroll the whole stage.
      if (node.right + 4 > bounds.right) rail.scrollLeft += Math.ceil(node.right + 4 - bounds.right);
      else if (node.left - 4 < bounds.left) rail.scrollLeft -= Math.ceil(bounds.left - node.left + 4);
    };
    revealStep();
    const observer = new ResizeObserver(revealStep);
    observer.observe(rail);
    return () => observer.disconnect();
  }, [activeStepIndex, stepMode, pendingStepVisible, stepCandidateVisible, extensionOpen, steps.length]);

  if (!stepMode && !showSocraticBox) return null;

  const totalSteps = Math.max(steps.length + (stepCandidateVisible || pendingStepVisible ? 1 : 0), 1);
  const stepsByIndex = new Map(steps.map((step) => [step.stepIndex, step]));
  const currentSnap = stepsByIndex.get(activeStepIndex);
  const isCompletedNow = isStepCompletedNow({ steps }, activeStepIndex, lessonCompleted);
  const isFinalNarrationStep =
    isCompletedNow &&
    (Boolean(steps.find((step) => step.stepIndex === activeStepIndex)?.isFinal) ||
      activeStepIndex >= steps.length - 1);
  const holdExtensionUntilNarrationDone =
    isFinalNarrationStep &&
    (lessonNarrationPending ||
      isTtsSpeaking ||
      (autoAdvanceStep && Boolean(focusBubble?.trim())));
  const suggestions =
    currentSnap?.nextSuggestions && currentSnap.nextSuggestions.length > 0
      ? currentSnap.nextSuggestions
      : lessonNextSuggestions;
  // Same pure gate as setAutoCompleteSteps(): every branch is blocked, and
  // the visible state/action can never disagree about why a mode is unavailable.
  const autoCompleteBlockedReason = autoCompleteBlock({
    session: activeSession,
    stepMode,
    isGraphStage,
    isCompleted: isCompletedNow,
    isBusy: isRunning || isThinking,
    isWaiting: Boolean(handoverActive || pendingQuestion || pendingApproval),
  })?.message ?? null;
  const canStartAutoComplete = autoCompleteBlockedReason === null;
  const autoCompleteLabel = autoCompleteSteps
    ? '停止一键完成全图（正在自动逐 Step 完成全图）'
    : canStartAutoComplete
      ? '一键完成全图'
      : `一键完成全图（不可用：${autoCompleteBlockedReason}）`;
  const autoCompleteTitle = autoCompleteSteps
    ? '正在自动逐 Step 完成全图 · 点击停止（同时停止当前生成）'
    : canStartAutoComplete
      ? '一键完成全图：自动按「下一步」逐 Step 推进直到本节结束（每步仍只生成 1 张卡 / 1 个导图节点 / 1~2 个数学对象）'
      : `一键完成全图不可用：${autoCompleteBlockedReason}`;

  const ensureMainline = async () => {
    const store = useAcademyStore.getState();
    const current = (store.doc.sessions ?? []).find(
      (session) => session.id === store.activeSessionId,
    );
    const parent = isStepBranchSession(current) ? sessionBranchParentId(current) : null;
    if (parent) await store.openSession(parent, { preserveChrome: true });
    return useAcademyStore.getState();
  };

  const handleNextStep = async () => {
    const store = useAcademyStore.getState();
    const current = (store.doc.sessions ?? []).find(
      (session) => session.id === store.activeSessionId,
    );
    const branchBlock = automaticTurnBlockMessage({
      session: current,
      isNextStep: true,
      requireStepCommit: false,
    });
    if (branchBlock) {
      store.showToast(branchBlock);
      return;
    }
    if (store.isRunning) return;
    const session = (store.doc.sessions ?? []).find((s) => s.id === store.activeSessionId);
    const stage = session?.activeStage ?? 'none';
    const readiness = slideReadiness(store.doc);
    if (store.stepMode && stage === 'slide' && !readiness.ready) {
      // Slide 备课：先定稿整套 Slide 与每页讲稿，绝不开始讲解 / commit_step。
      await store.sendPrompt(buildSlidePrepPrompt(store.doc, readiness), true, null);
      return;
    }
    if (store.stepMode && stage === 'slide' && readiness.ready && store.doc.steps.length === 0) {
      // Slide 讲稿已就绪：明确从第 1 页开始逐页讲解。
      await store.sendPrompt(buildSlideStartPrompt(store.doc), true, null, undefined, undefined, true);
      return;
    }
    if (store.activeStepIndex < store.doc.steps.length) {
      store.jumpToStep(store.activeStepIndex + 1);
      return;
    }
    await store.sendPrompt(
      stage === 'math' ? buildMathNextStepPrompt(store.doc) : buildNextStepPrompt(store.doc),
      true,
      null,
      undefined,
      undefined,
      true,
    );
  };

  const handleAutoCompleteToggle = async () => {
    if (isBranchActive) {
      // Follow-up branches never start or resume one-click generation; any stale
      // flag is cleared by openSession and the controller as well.
      if (autoCompleteSteps) setAutoCompleteSteps(false);
      return;
    }
    if (autoCompleteSteps) {
      if (isRunning) {
        // stopGeneration 会同时取消 autoCompleteSteps，避免暂停后循环又被重新拉起。
        await stopGeneration();
      } else {
        setAutoCompleteSteps(false);
      }
      return;
    }
    if (!canStartAutoComplete) return;
    setAutoCompleteSteps(true);
  };

  const handleStepNode = async (idx: number) => {
    const store = await ensureMainline();
    if (store.doc.steps.some((step) => step.stepIndex === idx)) store.jumpToStep(idx);
  };

  const handleCandidateStep = async () => {
    const store = useAcademyStore.getState();
    const candidate = store.stepCandidate;
    if (!stepCandidateVisible || !store.config.prefetchNextStep || store.prefetchHold ||
        store.pendingQuestion || store.pendingApproval || store.handoverActive || store.lessonCompleted ||
        !candidate || candidate.jobId !== stepCandidate?.jobId || store.isRunning || store.isThinking ||
        !store.stepMode || store.activeSessionId !== candidate.sessionId ||
        candidate.notebookId !== store.doc.id || candidate.baseCanvasRev !== store.doc.revision ||
        store.activeStepIndex !== store.doc.steps.length ||
        candidate.nextStepNumber !== store.doc.steps.length + 1) return;
    await store.sendPrompt(candidate.prompt, true, null, undefined, undefined, true);
  };

  const currentNarrationSource = narrationBeatsSource(
    focusBeats.length > 0
      ? focusBeats
      : focusBubble
        ? [{ bubble: focusBubble, pose: 'explaining', targetCardId: null }]
        : [],
  );
  const resumePageIndex =
    !autoAdvanceStep &&
    currentNarrationSource &&
    narrationResumeAnchor?.source === currentNarrationSource
      ? narrationResumeAnchor.pageIndex
      : 0;
  const speechWasPausedHere =
    !autoAdvanceStep &&
    Boolean(currentNarrationSource) &&
    lastSpeechCompletion?.source === currentNarrationSource &&
    lastSpeechCompletion.outcome === 'cancelled';
  const canResumeFromCurrent = resumePageIndex > 0 || speechWasPausedHere;

  const handleSocraticSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const ans = socraticAnswer.trim();
    if (!ans || isRunning) return;
    setSocraticAnswer('');
    if (stepMode && activeStepIndex > 0) {
      await sendStepFollowup(`【我的思考与回答】\n${ans}`);
    } else {
      await sendPrompt(`【我的思考与回答】\n${ans}`, false, null);
    }
  };

  const socraticCount = Math.max(1, handoverQuestions.length);
  const rootClassName = embedded
    ? 'relative flex w-full flex-col items-center gap-2 pointer-events-auto'
    : 'no-print absolute bottom-3 md:bottom-8 left-1/2 -translate-x-1/2 z-[60] flex flex-col items-center gap-2 w-max max-w-[calc(100%-1rem)]';

  return (
    <div data-testid="step-control-bar" className={rootClassName}>
      {/* Dedicated Socratic Answer Box when AI hands over control or in Socratic Drill mode */}
      {showSocraticBox && (
        <form
          onSubmit={handleSocraticSubmit}
          className={`w-[min(560px,92vw)] max-w-full p-3 rounded-2xl bg-[var(--md-sys-color-surface-container-low)]/95 border border-[var(--md-sys-color-tertiary)]/55 shadow-2xl space-y-2 animate-fade-in-up ${
            embedded ? 'mt-2' : ''
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-jj-11">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--md-sys-color-tertiary)] min-w-0">
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                {handoverTitle?.trim()
                  ? `苏格拉底作答 · ${handoverTitle.trim()}`
                  : handoverQuestions.length > 1
                    ? `苏格拉底多题演练 · 共 ${socraticCount} 题`
                    : '苏格拉底作答框 · 轮到你思考啦'}
              </span>
            </span>
            <button
              type="button"
              onClick={() => setSocraticModalOpen(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-jj-11 font-semibold bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-tertiary)] hover:opacity-90 shrink-0"
            >
              <Maximize2 className="w-3 h-3" />
              <span>
                {handoverQuestions.length > 1
                  ? `弹窗作答（${socraticCount} 题）`
                  : '弹窗多行作答'}
              </span>
            </button>
          </div>
          {focusBubble && handoverActive && (
            <div className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)] line-clamp-2 leading-snug">
              {focusBubble}
            </div>
          )}
          {handoverQuestions.length > 1 ? (
            <button
              type="button"
              onClick={() => setSocraticModalOpen(true)}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--md-sys-color-tertiary)] text-jj-amber-ink hover:opacity-90 transition-opacity"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span>继续在弹窗中作答（共 {socraticCount} 题 · 已保留草稿）</span>
            </button>
          ) : (
            <div className="flex items-end gap-2">
              <textarea
                rows={2}
                value={socraticAnswer}
                onChange={(e) => setSocraticAnswer(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
                  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                    e.preventDefault();
                    void handleSocraticSubmit();
                  }
                }}
                placeholder="写下你的推理过程、直觉猜想或答案（Enter 换行，Ctrl+Enter 提交，或点右上角弹窗多行作答）..."
                className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] text-xs leading-relaxed text-[var(--md-sys-color-on-surface)] outline-none focus:border-[var(--md-sys-color-tertiary)] resize-y min-h-[54px]"
              />
              <button
                type="submit"
                disabled={!socraticAnswer.trim() || isRunning}
                className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl text-xs font-medium bg-[var(--md-sys-color-tertiary)] text-jj-amber-ink hover:opacity-90 disabled:opacity-40 shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>提交回答</span>
              </button>
            </div>
          )}
        </form>
      )}

      <div
        className={
          embedded
            ? 'jj-step-rail flex w-full max-w-full items-center gap-2 px-3 py-2 md:gap-3 md:px-5 md:py-3'
            : 'jj-step-rail flex max-w-full items-center gap-1.5 overflow-hidden rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]/95 px-2.5 py-1.5 shadow-2xl md:gap-2.5 md:px-3.5 md:py-2'
        }
      >
        {/* Only the earlier Step timeline scrolls. Its own box is the sole
            horizontal scroll container; the action icons stay pinned right. */}
        <div
          ref={timelineRef}
          data-testid="step-timeline-scroll"
          className="no-scrollbar flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto overscroll-x-contain p-1 md:gap-2"
        >
          {isCompletedNow && extensionOpen && onCloseExtension ? (
            <button
              type="button"
              data-testid="step-extension-back"
              onClick={onCloseExtension}
              title="返回本节完成状态"
              className="jj-btn-md inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-[var(--md-sys-color-surface-container-high)] px-3 text-jj-11-5 font-semibold text-[var(--md-sys-color-on-surface)] transition-colors hover:bg-[var(--md-sys-color-surface-container-highest)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>返回</span>
            </button>
          ) : (
            <>
          {activeStage === 'slide' && (slideNeedsPrep || slideNeedsStart) ? (
            <>
              {/* During slide preparation there is no numbered timeline. */}
              <span className="shrink-0 whitespace-nowrap rounded-full bg-[var(--md-sys-color-primary-container)] px-2 py-0.5 text-jj-11 font-medium text-[var(--md-sys-color-on-primary-container)] sm:hidden">
                Step {Math.max(1, activeStepIndex)}/{totalSteps}
              </span>
            <span
              className="hidden min-w-0 items-center gap-1.5 text-jj-11-5 font-medium text-[var(--md-sys-color-on-surface-variant)] sm:inline-flex"
              title={slideInfo.hint}
            >
              <FileText
                className={`w-3.5 h-3.5 shrink-0 ${
                  slideInfo.ready
                    ? 'text-[var(--md-sys-color-mastery)]'
                    : 'text-[var(--md-sys-color-tertiary)]'
                }`}
              />
              <span className="truncate">{slideInfo.hint}</span>
            </span>
            </>
          ) : (
            /* Step Timeline Nodes (tablet & desktop): intrinsic width, never clipped by centering */
            <div className="flex shrink-0 items-center gap-1.5 pr-1 md:gap-2">
              {Array.from({ length: Math.max(totalSteps, 3) }, (_, i) => i + 1).map((idx) => {
                const snap = stepsByIndex.get(idx);
                const isCandidate =
    stepCandidateVisible && idx === (stepCandidate?.nextStepNumber ?? steps.length + 1);
                const isPending =
    pendingStepVisible && idx === (pendingStepPrefetch?.nextStepNumber ?? steps.length + 1);
                const exists = Boolean(snap) || isCandidate || isPending;
                const navigable = Boolean(snap) || isCandidate;
                const isFinalNode = Boolean(snap?.isFinal);
                const active = activeStepIndex === idx;
                return (
                  <React.Fragment key={idx}>
                    <button
                      type="button"
                      data-ctx-step-index={snap ? idx : undefined}
                      data-step-state={isPending ? 'loading' : isCandidate ? 'candidate' : snap ? 'committed' : 'empty'}
                      disabled={!navigable}
                      aria-busy={isPending || undefined}
                      aria-current={active ? 'step' : undefined}
                      onClick={() =>
                        isCandidate ? void handleCandidateStep() : void handleStepNode(idx)
                      }
                      title={
                        isPending
                          ? `Step ${idx} · 正在预取下一步，完成后点击进入`
                          : exists
                          ? isCandidate
                            ? `Step ${idx} · 已预生成，点击进入`
                            : isFinalNode
                            ? `Step ${idx} · 本节结束快照`
                            : `回到 Step ${idx} 快照`
                          : `Step ${idx} 尚未生成`
                      }
                      className={`relative w-6 h-6 rounded-full text-jj-11 font-medium flex items-center justify-center transition ${
                        isCandidate ? 'ui-motion-pop ' : ''
                      }${
                        active
                          ? isFinalNode
                            ? 'bg-[var(--md-sys-color-mastery)] text-jj-green-ink scale-105'
                            : 'bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] scale-105'
                          : isCandidate
                            ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] border border-dashed border-[var(--md-sys-color-primary)]/70 hover:bg-[var(--md-sys-color-primary-container)]/75'
                            : isPending
                              ? 'border border-dashed border-[var(--md-sys-color-primary)]/60 bg-[var(--md-sys-color-surface-container-low)] text-[var(--md-sys-color-primary)] cursor-wait'
                            : exists
                            ? isFinalNode
                              ? 'bg-[var(--md-sys-color-mastery-container)] text-[var(--md-sys-color-mastery)] ring-1 ring-[var(--md-sys-color-mastery)]/70'
                              : 'bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container-highest)]'
                            : 'bg-transparent text-[var(--md-sys-color-on-surface-variant)]/45 cursor-default'
                      }`}
                    >
                      {isPending ? (
                        <span className="relative flex h-6 w-6 items-center justify-center" aria-hidden="true">
                          <span className="text-jj-11 font-semibold tabular-nums">{idx}</span>
                          <Loader2 className="absolute -inset-1 h-8 w-8 animate-spin text-[var(--md-sys-color-primary)]/60" strokeWidth={1.5} />
                        </span>
                      ) : isFinalNode ? <Check className="w-3.5 h-3.5" /> : idx}
                    </button>
                    {idx < Math.max(totalSteps, 3) && (
                      <span
                        className={`jj-timeline-link w-3 h-0.5 rounded-full ${
                          idx < activeStepIndex
                            ? 'bg-[var(--md-sys-color-primary)]'
              : pendingStepVisible && idx === steps.length
                              ? 'bg-[var(--md-sys-color-primary)]/50'
                            : 'bg-[var(--md-sys-color-outline-variant)]'
                        }`}
                      />
                    )}
                  </React.Fragment>
                );
              })}
            </div>
          )}
            </>
          )}
        </div>

        {/* Pinned icon-only actions: never part of the Step scroll track. */}
        <div
          data-testid="step-action-group"
          className="jj-toolbar jj-step-actions flex shrink-0 items-center gap-1 border-l border-[var(--md-sys-color-outline-variant)]/80 pl-1.5 md:gap-1.5 md:pl-2.5"
        >
          {isRunning && (
            <button
              type="button"
              onClick={() => void stopGeneration()}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--md-sys-color-tertiary)] hover:bg-[var(--md-sys-color-surface-container-high)]"
              title="暂停生成"
              aria-label="暂停生成"
            >
              <Pause className="w-4 h-4" />
            </button>
          )}

          {slideNeedsPrep || slideNeedsStart ? (
            <button
              type="button"
              onClick={() => void handleNextStep()}
              disabled={isRunning}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--md-sys-color-tertiary)] text-jj-amber-ink hover:opacity-90 disabled:opacity-50 transition-opacity"
              title={
                slideNeedsPrep
                  ? '先让 AI 完成整套 Slide 与每页讲稿；备课时不会开始讲解，也不会提交 Step'
                  : '整套 Slide 与每页讲稿已就绪，从第 1 页开始正式讲解'
              }
              aria-label={
                isRunning
                  ? slideNeedsPrep
                    ? '备课中'
                    : '准备开讲中'
                  : slideNeedsPrep
                    ? '备课：生成 Slide 与讲稿'
                    : '开始讲解'
              }
            >
              {slideNeedsPrep ? (
                <StickyNote className="w-4 h-4" />
              ) : (
                <Play className="w-4 h-4 fill-current" />
              )}
              <span className="sr-only">
                {isRunning
                  ? slideNeedsPrep
                    ? '备课中...'
                    : '准备开讲...'
                  : slideNeedsPrep
                    ? '备课：生成 Slide 与讲稿'
                    : '开始讲解'}
              </span>
            </button>
          ) : isCompletedNow && !isRunning ? (
            <>
              {lessonNarrationPending && (
                <span
                  data-testid="step-narration-pending"
                  aria-label="语音讲解收尾中…"
                  title="语音讲解收尾中…"
                  className="jj-step-pending inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--md-sys-color-primary)]/40 bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]"
                >
                  <Volume2 className="w-4 h-4 jj-live-pulse" />
                  <span className="sr-only">语音讲解收尾中…</span>
                </span>
              )}
              {!holdExtensionUntilNarrationDone && (
              <button
                type="button"
                data-testid="step-continue-extension"
                onClick={() => {
                  if (extensionOpen) onCloseExtension?.();
                  else onOpenExtension?.();
                }}
                disabled={suggestions.length === 0 || !onOpenExtension}
                aria-expanded={extensionOpen && suggestions.length > 0}
                aria-label={extensionOpen ? '收起继续延伸主题' : '继续延伸'}
                title={
                  suggestions.length === 0
                    ? '本节已完成（暂无延伸主题）'
                    : extensionOpen
                      ? '收起继续延伸主题'
                      : '继续延伸：在鲸鱼讲稿栏选择下一步探究主题'
                }
                className={`sticky right-0 z-10 inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-jj-11-5 font-semibold transition-colors disabled:cursor-default disabled:opacity-65 ${
                  extensionOpen
                    ? 'bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]'
                    : 'border border-[var(--md-sys-color-primary)]/35 bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] hover:bg-[var(--md-sys-color-primary)] hover:text-[var(--md-sys-color-on-primary)]'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>继续延伸</span>
              </button>
              )}
              {!extensionOpen && (
                <button
                  type="button"
                  onClick={exitStepMode}
                  aria-label="退出讲解"
                  title="退出 Step 讲解并恢复自由浏览"
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface)] transition-colors hover:bg-[var(--md-sys-color-surface-container-highest)]"
                >
                  <X className="w-4 h-4" />
                  <span className="sr-only">退出讲解</span>
                </button>
              )}
            </>
          ) : (
            <button
              type="button"
              onClick={() => void handleNextStep()}
              disabled={isRunning}
              aria-label={isRunning ? '推演中' : '下一步'}
              title={isRunning ? '推演中...' : '下一步'}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              <ArrowRight className="w-4 h-4" />
              <span className="sr-only">{isRunning ? '推演中...' : '下一步'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              // Turning auto-read off stops the active narration immediately;
              // turning it on releases the muted claim and starts this Step.
              void updateSpeechConfigPartial({ autoReadStepBubble: !speechConfig.autoReadStepBubble });
            }}
            title={
              speechConfig.autoReadStepBubble
                ? '自动播放新讲稿：已开启 · 点击关闭并停止当前语音'
                : '自动播放新讲稿：已关闭 · 仍可在讲稿栏手动开始播放语音'
            }
            aria-pressed={speechConfig.autoReadStepBubble}
            aria-label={speechConfig.autoReadStepBubble ? '关闭自动播放语音' : '开启自动播放语音'}
            className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors ${
              speechConfig.autoReadStepBubble
                ? 'border border-[var(--md-sys-color-primary)]/40 bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
                : 'bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
            }`}
          >
            {speechConfig.autoReadStepBubble ? (
              <Volume2 className={`w-4 h-4 ${isTtsSpeaking ? 'jj-live-pulse text-[var(--md-sys-color-primary)]' : ''}`} />
            ) : (
              <VolumeX className="w-4 h-4" />
            )}
            <span className="sr-only">{speechConfig.autoReadStepBubble ? '语音开' : '语音关'}</span>
          </button>

          {stepMode && !isBranchActive && !autoCompleteSteps && (
            <button
              type="button"
              data-testid="step-auto-play"
              data-resumable={canResumeFromCurrent ? 'true' : 'false'}
              aria-pressed={autoAdvanceStep}
              aria-label={
                autoAdvanceStep
                  ? '暂停自动播放'
                  : canResumeFromCurrent
                    ? `恢复自动播放（从第 ${resumePageIndex + 1} 段继续）`
                    : '开启自动播放'
              }
              onClick={() =>
                setAutoAdvanceStep(
                  !autoAdvanceStep,
                  autoAdvanceStep ? { pauseSpeech: true } : undefined,
                )
              }
              title={
                autoAdvanceStep
                  ? '自动播放已开启：点击暂停当前语音与倒计时，下次从当前段恢复'
                  : canResumeFromCurrent
                    ? `恢复自动播放：从当前第 ${resumePageIndex + 1} 段继续播放并推进`
                    : '自动播放：按语音时长自动切换下一步；未开启语音时按文本估算时长切换'
              }
              className={`relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors ${
                autoAdvanceStep
                  ? 'border border-[var(--md-sys-color-tertiary)]/45 bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-on-tertiary-container)]'
                  : canResumeFromCurrent
                    ? 'border border-[var(--md-sys-color-primary)]/45 bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] hover:opacity-90'
                    : 'bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container-highest)]'
              }`}
            >
              {autoAdvanceStep ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 fill-current" />
              )}
              {canResumeFromCurrent && (
                <span
                  aria-hidden="true"
                  className="absolute right-0.5 top-0.5 h-2 w-2 rounded-full bg-[var(--md-sys-color-primary)]"
                />
              )}
              <span className="sr-only">
                {autoAdvanceStep
                  ? autoAdvanceCountdownSec !== null
                    ? `自动播放 ${autoAdvanceCountdownSec}s`
                    : '自动播放中'
                  : canResumeFromCurrent
                    ? `恢复自动播放（第 ${resumePageIndex + 1} 段）`
                    : '自动播放'}
              </span>
            </button>
          )}

          {stepMode && !isBranchActive && isGraphStage && (!isCompletedNow || autoCompleteSteps) && (
            <button
              type="button"
              data-testid="step-auto-complete"
              onClick={() => void handleAutoCompleteToggle()}
              disabled={!autoCompleteSteps && !canStartAutoComplete}
              aria-pressed={autoCompleteSteps}
              aria-label={autoCompleteLabel}
              title={autoCompleteTitle}
              className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-35 ${
                autoCompleteSteps
                  ? 'bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-tertiary)] hover:opacity-90'
                  : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)]'
              }`}
            >
              {autoCompleteSteps ? (
                <Square className={`w-4 h-4 fill-current ${isRunning ? 'jj-live-pulse' : ''}`} />
              ) : (
                <FastForward className="w-4 h-4" />
              )}
            </button>
          )}
        </div>
      </div>

    </div>
  );
};
