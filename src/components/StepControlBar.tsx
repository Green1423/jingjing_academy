import React, { useState } from 'react';
import {
  ArrowRight,
  Check,
  FastForward,
  FileText,
  Maximize2,
  MessageCircleQuestion,
  Pause,
  Play,
  Send,
  SkipBack,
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
import { sessionBranchParentId, isStepBranchSession } from '@/utils/sessionBranches';
import { sessionTurnKey } from '@/store/documentHelpers';

/**
 * Floating M3 Step Control Pill in Step Explanation Mode.
 * Drives genuine Turn-by-Turn stepping + Snapshot Time Travel + Non-linear Branch Fork.
 */
export const StepControlBar: React.FC = () => {
  const {
    viewMode,
    activeSessionId,
    stepMode,
    doc,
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
    sendPrompt,
    stopGeneration,
    setChatDrawerOpen,
    lessonCompleted,
    lessonNarrationPending,
    lessonNextSuggestions,
    exitStepMode,
    stepCandidate,
    sendStepFollowup,
    speechConfig,
    updateSpeechConfigPartial,
    stopSpeaking,
    isTtsSpeaking,
    autoAdvanceStep,
    setAutoAdvanceStep,
    autoAdvanceCountdownSec,
    autoCompleteSteps,
    setAutoCompleteSteps,
    pendingQuestion,
    pendingApproval,
  } = useAcademyStore();

  const [askingInterrupt, setAskingInterrupt] = useState(false);
  const [branchQuestion, setBranchQuestion] = useState('');
  const [socraticAnswer, setSocraticAnswer] = useState('');

  const activeSession =
    viewMode === 'session'
      ? (doc.sessions ?? []).find((s) => s.id === activeSessionId) ?? null
      : null;
  const activeStage = activeSession?.activeStage ?? 'none';
  const branchParentId = sessionBranchParentId(activeSession);
  const isBranchActive = isStepBranchSession(activeSession);
  const mainlineSessionId = branchParentId ?? activeSessionId;
  const stepCandidateVisible = Boolean(
    stepMode &&
      !isBranchActive &&
      stepCandidate &&
      stepCandidate.notebookId === doc.id &&
      stepCandidate.sessionId === mainlineSessionId &&
      stepCandidate.turnKey === sessionTurnKey(doc.id, mainlineSessionId) &&
      stepCandidate.baseCanvasRev === doc.revision &&
      stepCandidate.nextStepNumber === doc.steps.length + 1 &&
      activeStepIndex === doc.steps.length,
  );
  const isGraphStage = isGraphStepStage(activeStage);
  const slideInfo = slideReadiness(doc);
  const slideNeedsPrep = stepMode && activeStage === 'slide' && !slideInfo.ready;
  const slideNeedsStart =
    stepMode && activeStage === 'slide' && slideInfo.ready && doc.steps.length === 0;

  const showSocraticBox =
    (handoverActive || config.teachingMode === 'socratic-drill') && !isRunning && !socraticModalOpen;

  if (!stepMode && !showSocraticBox) return null;

  const totalSteps = Math.max(doc.steps.length + (stepCandidateVisible ? 1 : 0), 1);
  const currentSnap = doc.steps.find((s) => s.stepIndex === activeStepIndex);
  const isCompletedNow = isStepCompletedNow(doc, activeStepIndex, lessonCompleted);
  const suggestions =
    currentSnap?.nextSuggestions && currentSnap.nextSuggestions.length > 0
      ? currentSnap.nextSuggestions
      : lessonNextSuggestions;
  // Mirrors setAutoCompleteSteps()'s gates so the fast-forward button is only enabled
  // when the store action would actually start the one-click full-graph loop.
  const autoCompleteBlockedReason = !stepMode
    ? '请先进入 Step 讲解，再使用「一键完成全图」'
    : !isGraphStage
      ? '「一键完成全图」仅支持画布 / 思维导图 / 数学画板'
      : isCompletedNow
        ? '本节讲解已完成，无需再开启「一键完成全图」'
        : isRunning || isThinking
          ? '当前正在生成，请稍候再开启「一键完成全图」'
          : handoverActive || pendingQuestion || pendingApproval
            ? 'AI 正在等待你的作答或授权，请先完成交互'
            : null;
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
    const parent = sessionBranchParentId(current);
    if (parent) await store.openSession(parent, { preserveChrome: true });
    return useAcademyStore.getState();
  };

  const handleNextStep = async () => {
    const store = await ensureMainline();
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
      await store.sendPrompt(buildSlideStartPrompt(store.doc), true, null);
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
    );
  };

  const handleAutoCompleteToggle = async () => {
    if (isBranchActive) {
      const store = await ensureMainline();
      if (store.autoCompleteSteps) store.setAutoCompleteSteps(false);
      else store.setAutoCompleteSteps(true);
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

  const handlePrevStep = async () => {
    const store = await ensureMainline();
    if (store.activeStepIndex > 1) store.jumpToStep(store.activeStepIndex - 1);
  };

  const handleStepNode = async (idx: number) => {
    const store = await ensureMainline();
    if (store.doc.steps.some((step) => step.stepIndex === idx)) store.jumpToStep(idx);
  };

  const handleCandidateStep = async () => {
    const store = useAcademyStore.getState();
    if (store.isRunning || !store.stepCandidate) return;
    await store.sendPrompt(store.stepCandidate.prompt, true, null);
  };

  const handleBranchAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchQuestion.trim()) return;
    const q = branchQuestion;
    setBranchQuestion('');
    setAskingInterrupt(false);
    setChatDrawerOpen(true);
    await sendStepFollowup(q);
  };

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

  return (
    <div className="no-print absolute bottom-3 md:bottom-8 left-1/2 -translate-x-1/2 z-[60] flex flex-col items-center gap-2 w-max max-w-[calc(100%-1rem)]">
      {/* Dedicated Socratic Answer Box when AI hands over control or in Socratic Drill mode */}
      {showSocraticBox && !askingInterrupt && (
        <form
          onSubmit={handleSocraticSubmit}
          className="w-[min(560px,92vw)] max-w-full p-3 rounded-2xl bg-[var(--md-sys-color-surface-container-low)]/95 backdrop-blur-md border border-[var(--md-sys-color-tertiary)]/55 shadow-2xl space-y-2 animate-fade-in-up"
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

      {askingInterrupt && (
        <form
          onSubmit={handleBranchAsk}
          className="w-[min(460px,90vw)] max-w-full p-2 pl-4 rounded-full bg-[var(--md-sys-color-surface-container-high)]/95 backdrop-blur-md border border-[var(--md-sys-color-primary)]/45 shadow-2xl flex items-center gap-2"
        >
          <span className="text-jj-11 font-medium text-[var(--md-sys-color-tertiary)] shrink-0">
            Step {Math.max(1, activeStepIndex)}.1 分支
          </span>
          <input
            type="text"
            value={branchQuestion}
            onChange={(e) => setBranchQuestion(e.target.value)}
            placeholder="随时打断追问（不影响主线上下文）..."
            autoFocus
            className="flex-1 bg-transparent text-xs text-[var(--md-sys-color-on-surface)] outline-none"
          />
          <button
            type="submit"
            className="px-3 py-1.5 rounded-full text-xs font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]"
          >
            提问
          </button>
        </form>
      )}

      {!askingInterrupt && isCompletedNow && !isRunning && suggestions.length > 0 && (
        <div className="flex flex-wrap items-center justify-center gap-1.5 max-w-full md:max-w-[min(640px,92vw)]">
          {suggestions.map((sug, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() =>
                void (stepMode && activeStepIndex > 0
                  ? sendStepFollowup(sug)
                  : sendPrompt(sug, false, null))
              }
              className="px-3 py-1 rounded-full text-jj-11-5 font-medium bg-[var(--md-sys-color-surface-container-high)]/95 hover:bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-surface)] hover:text-[var(--md-sys-color-on-primary-container)] border border-[var(--md-sys-color-outline-variant)] shadow-lg backdrop-blur-md transition-colors"
            >
              继续延伸：{sug}
            </button>
          ))}
        </div>
      )}

      <div className="px-2.5 md:px-3.5 py-1.5 md:py-2 rounded-full bg-[var(--md-sys-color-surface-container-low)]/95 backdrop-blur-md border border-[var(--md-sys-color-outline-variant)] shadow-2xl flex items-center gap-1.5 md:gap-2.5 overflow-x-auto max-w-full">
        {/* Compact Step Counter on mobile */}
        <span
          className={`sm:hidden px-2 py-0.5 rounded-full text-jj-11 font-medium whitespace-nowrap ${
            isCompletedNow
              ? 'bg-[var(--md-sys-color-mastery-container)] text-[var(--md-sys-color-mastery)]'
              : 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
          }`}
        >
          {isCompletedNow ? `✓ 已完成 · ${totalSteps} 步` : `Step ${Math.max(1, activeStepIndex)}/${totalSteps}`}
        </span>

        {activeStage === 'slide' && (slideNeedsPrep || slideNeedsStart) ? (
          /* Slide：用备课 / 讲稿就绪状态替代 Step 时间轴，避免新增浮层遮挡讲稿提词条 */
          <span
            className="hidden sm:inline-flex items-center gap-1.5 min-w-0 max-w-[min(320px,34vw)] text-jj-11-5 font-medium text-[var(--md-sys-color-on-surface-variant)]"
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
        ) : (
          /* Step Timeline Nodes (tablet & desktop) */
          <div className="hidden sm:flex items-center gap-1.5 pr-1">
            {Array.from({ length: Math.max(totalSteps, 3) }, (_, i) => i + 1).map((idx) => {
              const snap = doc.steps.find((s) => s.stepIndex === idx);
              const isCandidate =
                stepCandidateVisible && idx === (stepCandidate?.nextStepNumber ?? doc.steps.length + 1);
              const exists = Boolean(snap) || isCandidate;
              const isFinalNode = Boolean(snap?.isFinal);
              const active = activeStepIndex === idx;
              return (
                <React.Fragment key={idx}>
                  <button
                    type="button"
                    data-ctx-step-index={snap ? idx : undefined}
                    disabled={!exists}
                    onClick={() =>
                      isCandidate ? void handleCandidateStep() : void handleStepNode(idx)
                    }
                    title={
                      exists
                        ? isCandidate
                          ? `Step ${idx} · 已预生成，点击进入`
                          : isFinalNode
                          ? `Step ${idx} · 本节结束快照`
                          : `回到 Step ${idx} 快照`
                        : `Step ${idx} 尚未生成`
                    }
                    className={`relative w-6 h-6 rounded-full text-jj-11 font-medium flex items-center justify-center transition-all ${
                      active
                        ? isFinalNode
                          ? 'bg-[var(--md-sys-color-mastery)] text-jj-green-ink scale-105'
                          : 'bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] scale-105'
                        : isCandidate
                          ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] border border-dashed border-[var(--md-sys-color-primary)]/70 hover:bg-[var(--md-sys-color-primary-container)]/75'
                          : exists
                          ? isFinalNode
                            ? 'bg-[var(--md-sys-color-mastery-container)] text-[var(--md-sys-color-mastery)] ring-1 ring-[var(--md-sys-color-mastery)]/70'
                            : 'bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container-highest)]'
                          : 'bg-transparent text-[var(--md-sys-color-on-surface-variant)]/45 cursor-default'
                    }`}
                  >
                    {isFinalNode ? <Check className="w-3.5 h-3.5" /> : idx}
                  </button>
                  {idx < Math.max(totalSteps, 3) && (
                    <span className="w-3 h-px bg-[var(--md-sys-color-outline-variant)]" />
                  )}
                </React.Fragment>
              );
            })}
          </div>
        )}

        <div className="w-px h-5 bg-[var(--md-sys-color-outline-variant)]" />

        <button
          type="button"
          onClick={handlePrevStep}
          disabled={activeStepIndex <= 1}
          className="p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] disabled:opacity-35"
          title="上一步快照"
        >
          <SkipBack className="w-4 h-4" />
        </button>

        {isRunning && (
          <button
            type="button"
            onClick={() => void stopGeneration()}
            className="p-1.5 rounded-full text-[var(--md-sys-color-tertiary)] hover:bg-[var(--md-sys-color-surface-container-high)]"
            title="暂停生成"
          >
            <Pause className="w-4 h-4" />
          </button>
        )}

        {slideNeedsPrep || slideNeedsStart ? (
          <button
            type="button"
            onClick={() => void handleNextStep()}
            disabled={isRunning}
            className="flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-semibold bg-[var(--md-sys-color-tertiary)] text-jj-amber-ink hover:opacity-90 disabled:opacity-50 whitespace-nowrap transition-opacity"
            title={
              slideNeedsPrep
                ? '先让 AI 完成整套 Slide 与每页讲稿；备课时不会开始讲解，也不会提交 Step'
                : '整套 Slide 与每页讲稿已就绪，从第 1 页开始正式讲解'
            }
          >
            {slideNeedsPrep ? (
              <StickyNote className="w-3.5 h-3.5" />
            ) : (
              <Play className="w-3.5 h-3.5 fill-current" />
            )}
            <span>
              {isRunning
                ? slideNeedsPrep
                  ? '备课中...'
                  : '准备开讲...'
                : slideNeedsPrep
                  ? '备课：生成 Slide 与讲稿'
                  : '开始讲解'}
            </span>
            {!isRunning && <ArrowRight className="w-3.5 h-3.5" />}
          </button>
        ) : isCompletedNow && !isRunning ? (
          <>
            {lessonNarrationPending ? (
              <span
                data-testid="step-narration-pending"
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] border border-[var(--md-sys-color-primary)]/40 whitespace-nowrap"
              >
                <Volume2 className="w-3.5 h-3.5 animate-pulse" />
                <span>语音讲解收尾中…</span>
              </span>
            ) : (
              <span className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-[var(--md-sys-color-mastery-container)] text-[var(--md-sys-color-mastery)] border border-[var(--md-sys-color-mastery)]/40 whitespace-nowrap">
                <Check className="w-3.5 h-3.5" />
                <span>本节讲解已完成</span>
              </span>
            )}
            <button
              type="button"
              onClick={exitStepMode}
              className="flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container-highest)] whitespace-nowrap transition-colors"
              title="退出 Step 讲解并恢复自由浏览"
            >
              <X className="w-3.5 h-3.5" />
              <span>退出讲解</span>
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => void handleNextStep()}
            disabled={isRunning}
            className="flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] hover:opacity-90 disabled:opacity-50 whitespace-nowrap transition-opacity"
          >
            <span>{isRunning ? '推演中...' : '下一步'}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            const next = !speechConfig.autoReadStepBubble;
            if (!next) stopSpeaking();
            void updateSpeechConfigPartial({ autoReadStepBubble: next });
          }}
          className={`flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors ${
            speechConfig.autoReadStepBubble
              ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] border border-[var(--md-sys-color-primary)]/40'
              : 'bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
          }`}
          title={
            speechConfig.autoReadStepBubble
              ? '已开启默认语音讲解 · 点击关闭'
              : '开启后，每步讲解默认自动播放语音'
          }
        >
          {speechConfig.autoReadStepBubble ? (
            <Volume2 className={`w-3.5 h-3.5 ${isTtsSpeaking ? 'animate-pulse text-[var(--md-sys-color-primary)]' : ''}`} />
          ) : (
            <VolumeX className="w-3.5 h-3.5" />
          )}
          <span className="hidden sm:inline">{speechConfig.autoReadStepBubble ? '语音开' : '语音关'}</span>
        </button>

        {stepMode && !isCompletedNow && !autoCompleteSteps && (
          <button
            type="button"
            data-testid="step-auto-play"
            aria-pressed={autoAdvanceStep}
            aria-label={autoAdvanceStep ? '关闭自动播放' : '开启自动播放'}
            onClick={() => setAutoAdvanceStep(!autoAdvanceStep)}
            title={
              autoAdvanceStep
                ? '自动播放已开启：当前讲解语音（关闭语音时按估算阅读时长）结束后自动进入下一步 · 点击关闭'
                : '自动播放：按语音时长自动切换下一步；未开启语音时按文本估算时长切换'
            }
            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors ${
              autoAdvanceStep
                ? 'bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-on-tertiary-container)] border border-[var(--md-sys-color-tertiary)]/45'
                : 'bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container-highest)]'
            }`}
          >
            {autoAdvanceStep ? (
              <Pause className="w-3.5 h-3.5 fill-current" />
            ) : (
              <Play className="w-3.5 h-3.5 fill-current" />
            )}
            <span className="hidden sm:inline">
              {autoAdvanceStep
                ? autoAdvanceCountdownSec !== null
                  ? `自动播放 ${autoAdvanceCountdownSec}s`
                  : '自动播放中'
                : '自动播放'}
            </span>
          </button>
        )}

        {stepMode && isGraphStage && (!isCompletedNow || autoCompleteSteps) && (
          <button
            type="button"
            data-testid="step-auto-complete"
            onClick={() => void handleAutoCompleteToggle()}
            disabled={!autoCompleteSteps && !canStartAutoComplete}
            aria-pressed={autoCompleteSteps}
            aria-label={autoCompleteLabel}
            title={autoCompleteTitle}
            className={`inline-flex items-center justify-center p-1.5 rounded-full transition-colors shrink-0 disabled:opacity-35 disabled:cursor-not-allowed ${
              autoCompleteSteps
                ? 'bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-tertiary)] hover:opacity-90'
                : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)]'
            }`}
          >
            {autoCompleteSteps ? (
              <Square className={`w-4 h-4 fill-current ${isRunning ? 'animate-pulse' : ''}`} />
            ) : (
              <FastForward className="w-4 h-4" />
            )}
          </button>
        )}

        <button
          type="button"
          onClick={() => setAskingInterrupt((v) => !v)}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container-highest)] whitespace-nowrap transition-colors"
        >
          <MessageCircleQuestion className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)]" />
          <span>打断提问</span>
        </button>
      </div>
    </div>
  );
};
