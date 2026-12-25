import React, { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  ArrowLeft,
  BookOpen,
  Check,
  DraftingCompass,
  FileCheck2,
  GitFork,
  Layers,
  LayoutGrid,
  Menu,
  MessageSquare,
  NotebookPen,
  PanelLeftOpen,
  Pencil,
  Play,
  Presentation,
  Settings,
  Ellipsis,
  X,
} from 'lucide-react';
import * as Popover from '@radix-ui/react-popover';
import { useAcademyStore } from '@/store/useAcademyStore';
import { formatTelemetry } from '@/utils/format';
import { SafePopoverContent } from '@/components/ui/SafeMenuContent';
import { InlineMath } from '@/components/DeferredInlineMath';
import type { ManualStage } from '@/utils/stageManual';
import { supportsStepMode } from '@/utils/stepFlow';
import type { StageKind } from '@/types/models';
import { isBranchSession, sessionBranchParentId, stepChatIndex } from '@/utils/sessionBranches';
import { isMainlineWithBranches } from '@/utils/mainlineHall';
import {
  cleanModelDisplayName,
  EffortPickerPopover,
  ModelPickerPopover,
} from '@/components/ModelAndEffortControls';
import {
  ReasoningEffortSlider,
  getModelSupportedEfforts,
} from '@/components/ReasoningEffortSlider';

const StageManual = React.lazy(() => import('./StageManual'));

function stageShortLabel(stage: StageKind): string {
  if (stage === 'canvas') return '画布';
  if (stage === 'mindmap') return '导图';
  if (stage === 'slide') return 'Slide';
  if (stage === 'exam') return '试卷';
  if (stage === 'flashcard') return '词卡';
  if (stage === 'note') return '笔记';
  if (stage === 'math') return '画板';
  return '讲解';
}

function MenuTelemetry() {
  const telemetry = useAcademyStore(state => state.telemetry);
  const meter = formatTelemetry(telemetry);
  return (
    <div className="px-3 py-1.5 rounded-xl bg-[var(--md-sys-color-surface-container)] text-xs text-[var(--md-sys-color-on-surface-variant)] flex items-center justify-between">
      <span>
        {telemetry.turnCount} 轮 {telemetry.stepCount} 步 · {meter.speed}
      </span>
      <span title={meter.title}>缓存 {meter.cache}</span>
    </div>
  );
}

/**
 * Clean, uncluttered TopBar keeping ONLY:
 * - Left: Sidebar toggle + Notebook/Session breadcrumb + Stage/Step badge
 * - Right: Model & Effort pickers + Step 讲解 + 对话抽屉
 * (All stage tools such as 框选问 AI, 笔记卡, 纸纹, 讲解语音, 导出 live in each stage's toolbar.)
 */
export const TopBar: React.FC = () => {
  const { viewMode,
    labParent,
    backFromLab,
    activeSessionId,
    mobileSessionPane,
    setMobileSessionPane,
    openNotebookHub,
    sidebarOpen,
    setSidebarOpen,
    setSettingsOpen,
    docTitle,
    docStepsLength,
    activeSessionTitle,
    activeStage,
    branchParentId,
    branchParentTitle,
    hallAvailable,
    stepMode,
    enterStepMode,
    exitStepMode,
    chatDrawerOpen,
    setChatDrawerOpen,
    provider,
    model,
    reasoningEffort,
    models,
    setModelAndEffort,
    activeStepIndex,
    lessonCompleted,
    lessonNarrationPending,
    renameSession,
    openSession,
    mainlineHallOpen,
    setMainlineHallOpen, } = useAcademyStore(
    useShallow((s) => {
      // Keep the always-mounted header off the whole-document streaming path.
      // Only title/stage/branch identity affect what it renders.
      const activeSession = s.viewMode === 'session'
        ? (s.doc.sessions ?? []).find((session) => session.id === s.activeSessionId) ?? null
        : null;
      const branchParentId = activeSession && isBranchSession(activeSession)
        ? sessionBranchParentId(activeSession)
        : null;
      const branchParent = branchParentId
        ? (s.doc.sessions ?? []).find((session) => session.id === branchParentId) ?? null
        : null;
      return {
        viewMode: s.viewMode, activeSessionId: s.activeSessionId,
        labParent: s.labSelection?.sourceSessionId ? '课堂' : s.labSelection?.labId ? '实验列表' : null,
        backFromLab: s.backFromLab,
        mobileSessionPane: s.mobileSessionPane, setMobileSessionPane: s.setMobileSessionPane,
        openNotebookHub: s.openNotebookHub, sidebarOpen: s.sidebarOpen,
        setSidebarOpen: s.setSidebarOpen, setSettingsOpen: s.setSettingsOpen,
        docTitle: s.doc.title, docStepsLength: s.doc.steps.length,
        activeSessionTitle: activeSession?.title ?? null,
        activeStage: activeSession?.activeStage ?? 'none',
        branchParentId, branchParentTitle: branchParent?.title ?? null,
        hallAvailable: Boolean(activeSession && isMainlineWithBranches(s.doc, activeSession.id)),
        stepMode: s.stepMode, enterStepMode: s.enterStepMode, exitStepMode: s.exitStepMode,
        chatDrawerOpen: s.chatDrawerOpen, setChatDrawerOpen: s.setChatDrawerOpen,
        provider: s.config.provider, model: s.config.model, reasoningEffort: s.config.reasoningEffort,
        models: s.models, setModelAndEffort: s.setModelAndEffort,
        activeStepIndex: s.activeStepIndex, lessonCompleted: s.lessonCompleted,
        lessonNarrationPending: s.lessonNarrationPending,
        renameSession: s.renameSession, openSession: s.openSession,
        mainlineHallOpen: s.mainlineHallOpen, setMainlineHallOpen: s.setMainlineHallOpen,
      };
    }),
  );

  const [renamingTitle, setRenamingTitle] = useState<false | 'inline' | 'menu'>(false);
  const [titleDraft, setTitleDraft] = useState('');

  const selectedModel = React.useMemo(
    () => models.find(item => item.provider === provider && item.id === model),
    [models, provider, model],
  );

  const titleEditor = activeSessionTitle !== null && activeSessionId !== null && (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (titleDraft.trim()) renameSession(activeSessionId, titleDraft);
        setRenamingTitle(false);
      }}
      className="flex items-center gap-1 min-w-0 w-full"
    >
      <input
        type="text"
        aria-label="会话名称"
        value={titleDraft}
        onChange={(e) => setTitleDraft(e.target.value)}
        onBlur={() => {
          if (titleDraft.trim() && titleDraft.trim() !== activeSessionTitle) {
            renameSession(activeSessionId, titleDraft);
          }
          setRenamingTitle(false);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !e.nativeEvent.isComposing) setRenamingTitle(false);
        }}
        autoFocus
        className="px-2.5 py-1 rounded-full text-sm bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-primary)] min-w-0 w-full"
      />
    </form>
  );

  const hallVisible = hallAvailable && mainlineHallOpen;
  const backLabel = viewMode === 'lab' && labParent ? '返回' + labParent : '返回笔记本入口';
  const manualStage = viewMode === 'exam-bank' || viewMode === 'wrong-book' ? 'exam'
    : !hallVisible && activeStage !== 'none' ? activeStage : null;
  const [manual, setManual] = useState<ManualStage | null>(null);
  const moreButton = React.useRef<HTMLButtonElement>(null);
  const manualButton = React.useRef<HTMLButtonElement>(null);
  const isStepFollowupMode = stepChatIndex({ stepMode, activeStepIndex }, hallVisible) > 0;
  const drawerToggleLabel = chatDrawerOpen
    ? isStepFollowupMode
      ? `收起 Step ${Math.max(1, activeStepIndex)} · 追问`
      : '收起对话'
    : isStepFollowupMode
      ? `Step ${Math.max(1, activeStepIndex)} · 追问`
      : '对话抽屉';

  return (
    <header className="jj-topbar no-print px-[8px] md:px-[16px] flex flex-wrap items-center justify-between gap-[4px] bg-[var(--md-sys-color-surface)]/95 border-b border-[var(--md-sys-color-outline-variant)] shrink-0 z-20 max-w-full">
      {/* Left: Menu / Back + Title */}
      <div data-has-stage={viewMode === 'session' && activeStage !== 'none'}
        className="jj-topbar-start flex items-center gap-[4px] min-w-0 flex-1">
        {!sidebarOpen && (
          <button
            type="button"
            data-testid="sidebar-toggle"
            aria-label="展开导航栏"
            onClick={() => setSidebarOpen(true)}
            className="grid place-items-center p-2 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)] transition-colors shrink-0"
            title="展开导航栏"
          >
            <Menu className="w-4 h-4 md:hidden" />
            <PanelLeftOpen className="w-4 h-4 hidden md:block" />
          </button>
        )}

        {viewMode === 'session' ? (
          <>
            <button
              type="button"
              data-testid="hierarchy-back"
              aria-label={branchParentId ? "返回上一级「" + branchParentTitle + "」" : "返回笔记本入口"}
              onClick={() => {
                if (branchParentId) void openSession(branchParentId, { preserveChrome: true });
                else openNotebookHub();
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)] transition-colors shrink-0"
              title={branchParentId ? `返回上一级「${branchParentTitle}」` : '返回笔记本入口'}
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline-flex items-center max-w-[160px] lg:max-w-[200px] overflow-hidden">
                <InlineMath text={branchParentTitle ?? docTitle} />
              </span>
            </button>

            <span className="jj-topbar-separator hidden sm:inline text-[var(--md-sys-color-outline-variant)]">/</span>

            <h1 className="jj-topbar-title hidden w-0 flex-1 min-w-0 truncate text-sm font-medium">
              <InlineMath text={activeSessionTitle ?? '新会话'} />
            </h1>
            {renamingTitle === 'inline' ? (
              <div className="jj-topbar-inline min-w-0 max-w-52">{titleEditor}</div>
            ) : (
              <div className="jj-topbar-inline flex items-center gap-1 min-w-0">
                <h1
                  title={activeSessionTitle !== null ? `${activeSessionTitle}（点击修改会话名称）` : docTitle}
                  onClick={() => {
                    if (activeSessionTitle === null) return;
                    setTitleDraft(activeSessionTitle);
                    setRenamingTitle('inline');
                  }}
                  className={`text-jj-13-5 font-medium truncate min-w-0 cursor-pointer hover:text-[var(--md-sys-color-primary)] transition-colors ${
                    activeStage !== 'none'
                      ? 'hidden sm:block max-w-[180px] xl:max-w-[280px]'
                      : 'flex-1 md:max-w-[280px]'
                  }`}
                >
                  <InlineMath text={activeSessionTitle ?? '新会话'} />
                </h1>
                {activeSessionTitle !== null && (
                  <button
                    type="button"
                    onClick={() => {
                      setTitleDraft(activeSessionTitle);
                      setRenamingTitle('inline');
                    }}
                    className="p-1 size-8 grid place-items-center rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)] shrink-0"
                    title="修改会话名称"
                  >
                    <Pencil className="w-3 h-3" />
                  </button>
                )}
              </div>
            )}

            {hallVisible && (
              <span
                data-testid="mainline-hall-badge"
                className="hidden sm:inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--md-sys-color-tertiary)]/35 bg-[var(--md-sys-color-tertiary-container)]/60 px-2.5 py-1 text-jj-11 font-medium text-[var(--md-sys-color-on-tertiary-container)]"
              >
                <LayoutGrid className="h-3 w-3" aria-hidden="true" />
                <span>主线大厅</span>
              </span>
            )}

            {hallAvailable && !hallVisible && (
              <button
                type="button"
                data-testid="mainline-hall-open"
                onClick={() => setMainlineHallOpen(true)}
                title="回到主线大厅：主线对话、全部文件与全部支线"
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--md-sys-color-tertiary)]/35 bg-[var(--md-sys-color-tertiary-container)]/50 px-2.5 py-1 text-jj-11 font-medium text-[var(--md-sys-color-on-tertiary-container)] transition-colors hover:bg-[var(--md-sys-color-tertiary-container)]"
              >
                <LayoutGrid className="h-3 w-3" aria-hidden="true" />
                <span>主线大厅</span>
              </button>
            )}

            {activeStage !== 'none' && !stepMode && !hallVisible && (
              <span className="jj-topbar-stage hidden md:inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-jj-11 font-medium bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] shrink-0">
                {activeStage === 'canvas' && <LayoutGrid className="w-3 h-3" />}
                {activeStage === 'mindmap' && <GitFork className="w-3 h-3" />}
                {activeStage === 'slide' && <Presentation className="w-3 h-3" />}
                {activeStage === 'exam' && <FileCheck2 className="w-3 h-3" />}
                {activeStage === 'flashcard' && <Layers className="w-3 h-3" />}
                {activeStage === 'note' && <NotebookPen className="w-3 h-3" />}
                {activeStage === 'math' && <DraftingCompass className="w-3 h-3" />}
                <span>{stageShortLabel(activeStage)}舞台</span>
              </span>
            )}

            {stepMode && !hallVisible &&
              (lessonCompleted && !lessonNarrationPending && activeStepIndex >= docStepsLength ? (
                <span className="hidden sm:inline-flex px-2.5 py-1 rounded-full text-xs font-medium bg-[var(--md-sys-color-mastery-container)] text-[var(--md-sys-color-mastery)] border border-[var(--md-sys-color-mastery)]/35 whitespace-nowrap items-center gap-1.5 shrink-0">
                  <Check className="w-3.5 h-3.5" />
                  <span>讲解已完成 · 共 {Math.max(1, docStepsLength)} 步</span>
                </span>
              ) : (
                <span className="hidden sm:inline-flex px-2.5 py-1 rounded-full text-xs font-medium bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] whitespace-nowrap items-center gap-1.5 shrink-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--md-sys-color-primary)]" />
                  Step {Math.max(1, activeStepIndex)} / {Math.max(1, docStepsLength)}
                </span>
              ))}
          </>
        ) : (
          <div className="flex items-center gap-2 min-w-0">
            {!sidebarOpen && (viewMode === 'hub' || viewMode === 'new-notebook') && (
              <img
                src="/sprites/idle.webp"
                alt="鲸鲸大学堂"
                className="w-6 h-6 rounded-full object-contain bg-[var(--md-sys-color-primary-container)] p-0.5 shrink-0 md:hidden"
              />
            )}
            {viewMode === 'exam-bank' || viewMode === 'wrong-book' || viewMode === 'lab' ? (
              <>
                <button
                  type="button"
                  onClick={viewMode === 'lab' ? backFromLab : openNotebookHub}
                  className="inline-flex min-h-10 min-w-10 items-center justify-center gap-1.5 px-2.5 rounded-full text-xs text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] shrink-0"
                  title={backLabel}
                  aria-label={backLabel}
                >
                  <ArrowLeft className="size-4" />
                  <span className="hidden sm:inline-flex items-center max-w-[160px] lg:max-w-[200px] overflow-hidden">
                    {viewMode === 'lab' && labParent ? labParent : <InlineMath text={docTitle} />}
                  </span>
                </button>
                <span aria-hidden className="hidden sm:inline text-[var(--md-sys-color-outline-variant)]">/</span>
                <span className="text-jj-14 font-semibold truncate">
                  {viewMode === 'lab' ? '交互实验室' : viewMode === 'exam-bank' ? '试题集' : '错题本'}
                </span>
              </>
            ) : (
              <span className="text-jj-14 font-semibold truncate">
                {viewMode === 'new-notebook'
                  ? '新建笔记本'
                  : sidebarOpen
                    ? <InlineMath text={docTitle} />
                    : '鲸鲸大学堂'}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Center (Mobile ONLY inside session when AI has launched a stage): [对话 | 舞台] Switcher */}
      {viewMode === 'session' && activeStage !== 'none' && !stepMode && (
        <div className="jj-topbar-panes md:hidden flex items-center p-[2px] rounded-full bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] shrink-0">
          <button
            type="button"
            data-testid="mobile-chat-toggle"
            aria-pressed={mobileSessionPane === 'chat'}
            aria-expanded={mobileSessionPane === 'chat'}
            onClick={() => setMobileSessionPane('chat')}
            className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
              mobileSessionPane === 'chat'
                ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
                : 'text-[var(--md-sys-color-on-surface-variant)]'
            }`}
          >
            对话
          </button>
          <button
            type="button"
            data-testid="mobile-stage-toggle"
            aria-pressed={mobileSessionPane === 'stage'}
            onClick={() => setMobileSessionPane('stage')}
            className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
              mobileSessionPane === 'stage'
                ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
                : 'text-[var(--md-sys-color-on-surface-variant)]'
            }`}
          >
            {stageShortLabel(activeStage)}
          </button>
        </div>
      )}

      {/* Right Controls: ONLY Model/Effort + Step 讲解 + 对话抽屉 */}
      <div className="jj-topbar-actions flex items-center gap-[4px] shrink-0">
        <Popover.Root onOpenChange={(open) => {
          if (!open && renamingTitle === 'menu') setRenamingTitle(false);
        }}>
          <Popover.Trigger asChild>
            <button
              type="button"
              ref={moreButton}
              data-testid="topbar-more"
              aria-label="更多"
              className="jj-topbar-more place-items-center p-2 rounded-full bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface)]"
              title="更多"
            >
              <Ellipsis className="w-4 h-4" />
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <SafePopoverContent data-slot="popover-content"
              aria-label="更多"
              onEscapeKeyDown={(event) => {
                if (renamingTitle === 'menu') {
                  event.preventDefault();
                  setRenamingTitle(false);
                }
              }}
              align="end"
              sideOffset={8}
              className="z-50 w-[min(22rem,94vw)] max-h-[var(--radix-popover-content-available-height)] overflow-y-auto overscroll-contain p-[12px] rounded-3xl bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)] shadow-2xl space-y-3"
            >
              {manualStage && (
                <Popover.Close asChild>
                  <button type="button" aria-haspopup="dialog" data-testid="manual-more" onClick={() => setManual(manualStage)}
                    className="flex min-h-12 w-full items-center gap-2 rounded-xl px-2 text-sm hover:bg-[var(--md-sys-color-surface-container-highest)]">
                    <BookOpen aria-hidden className="size-4 shrink-0" />
                    舞台手册
                  </button>
                </Popover.Close>
              )}
              {viewMode === 'session' && activeSessionTitle !== null && (
                renamingTitle === 'menu' ? titleEditor : (
                  <button
                    type="button"
                    onClick={() => {
                      setTitleDraft(activeSessionTitle);
                      setRenamingTitle('menu');
                    }}
                    className="flex min-h-[48px] w-full items-center gap-2 rounded-xl px-2 text-sm hover:bg-[var(--md-sys-color-surface-container-highest)]"
                  >
                    <Pencil aria-hidden className="size-4 shrink-0" />
                    修改会话名称
                  </button>
                )
              )}
              <MenuTelemetry />
              <div className="space-y-3">
                <div className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)] px-1">
                  模型选择
                </div>
                <div className="space-y-1 max-h-36 overflow-y-auto">
                  {models.map((item) => {
                    const active = item === selectedModel;
                    return (
                      <button
                        key={`${item.provider}/${item.id}`}
                        type="button"
                        aria-pressed={active}
                        onClick={() => void setModelAndEffort(item.provider, item.id, reasoningEffort)}
                        className={`w-full min-h-[48px] text-left px-3 py-1.5 rounded-xl text-xs flex items-center justify-between ${
                          active
                            ? 'bg-[var(--md-sys-color-surface-container-highest)] text-[var(--md-sys-color-on-surface)] font-medium'
                            : 'bg-[var(--md-sys-color-surface-container)]'
                        }`}
                      >
                        <span className="min-w-0 wrap-anywhere">{cleanModelDisplayName(item, item.id)}</span>
                        {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
                <div className="pt-2 border-t border-[var(--md-sys-color-outline-variant)]">
                  <ReasoningEffortSlider
                    value={reasoningEffort}
                    supportedEfforts={getModelSupportedEfforts(selectedModel)}
                    fromApi={selectedModel?.fromApi}
                    onChange={(next) => void setModelAndEffort(provider, model, next)}
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="w-full py-2 rounded-full text-xs font-medium bg-[var(--md-sys-color-surface-container)] flex items-center justify-center gap-1.5"
              >
                <Settings className="w-3.5 h-3.5" />
                <span>打开完整设置</span>
              </button>
            </SafePopoverContent>
          </Popover.Portal>
        </Popover.Root>

        {/* Desktop Separated Model & Effort Pickers */}
        <div className="jj-topbar-pickers flex items-center gap-1.5">
          {manualStage && (
            <button ref={manualButton} type="button" data-testid="manual-trigger" aria-label="舞台手册"
              aria-haspopup="dialog" title="舞台手册" onClick={() => setManual(manualStage)}
              className="inline-flex min-w-12 items-center justify-center gap-1 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] px-2 py-1.5 text-xs hover:bg-[var(--md-sys-color-surface-container-high)]">
              <BookOpen aria-hidden className="size-4" />
              <span className="hidden xl:inline">手册</span>
            </button>
          )}
          <ModelPickerPopover
            side="bottom"
            triggerClassName="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs bg-[var(--md-sys-color-surface-container-low)] hover:bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)] whitespace-nowrap transition-colors"
          />
          <EffortPickerPopover
            side="bottom"
            triggerClassName="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs bg-[var(--md-sys-color-surface-container-low)] hover:bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)] whitespace-nowrap transition-colors"
          />
        </div>

        {/* Step 讲解 button */}
        {viewMode === 'session' && !hallVisible && supportsStepMode(activeStage) &&
          (stepMode ? (
            <button
              type="button"
              onClick={exitStepMode}
              aria-label="退出讲解"
              title="退出讲解"
              className="flex items-center gap-1 px-2.5 md:px-3 py-1.5 rounded-full text-xs font-medium bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)] whitespace-nowrap"
            >
              <X className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">退出讲解</span>
              <span className="sm:hidden">退出</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setMobileSessionPane('stage');
                enterStepMode();
              }}
              aria-label="进入 Step 讲解"
              title={activeStage === 'slide' ? '进入 Step 讲解，课件不完整时先由 AI 补齐全部页面和对应的 Step 讲稿' : '进入 Step 讲解'}
              className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1.5 rounded-full text-xs font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] hover:opacity-90 whitespace-nowrap shadow-sm"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span className="jj-topbar-caption hidden sm:inline">Step 讲解</span>
            </button>
          ))}

        {/* 对话抽屉 Toggle */}
        {viewMode === 'session' && !hallVisible && activeStage !== 'none' && (
          <button
            type="button"
            data-testid="drawer-toggle"
            aria-label={drawerToggleLabel}
            aria-expanded={chatDrawerOpen}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && chatDrawerOpen) setChatDrawerOpen(false);
            }}
            onClick={() => setChatDrawerOpen(!chatDrawerOpen)}
            className={`hidden md:flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border whitespace-nowrap transition-colors ${
              chatDrawerOpen
                ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] border-[var(--md-sys-color-primary)]/40'
                : 'bg-[var(--md-sys-color-surface-container-low)] text-[var(--md-sys-color-on-surface)] border-[var(--md-sys-color-outline-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]'
            }`}
            title={`${chatDrawerOpen ? '收起' : '展开'}对话抽屉`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span className="jj-topbar-caption hidden lg:inline">{drawerToggleLabel}</span>
          </button>
        )}
      </div>
      {manual && (
        <React.Suspense fallback={null}>
          <StageManual initialStage={manual} onClose={() => setManual(null)} restoreFocus={() => {
            const button = manualButton.current?.getClientRects().length ? manualButton.current : moreButton.current;
            button?.focus({ preventScroll: true });
          }} />
        </React.Suspense>
      )}
    </header>
  );
};
