import React, { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  ArrowLeft,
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
  SlidersHorizontal,
  X,
} from 'lucide-react';
import * as Popover from '@radix-ui/react-popover';
import { useAcademyStore } from '@/store/useAcademyStore';
import { InlineMath } from '@/components/MathMarkdown';
import type { StageKind } from '@/types/models';
import { isBranchSession, sessionBranchParentId } from '@/utils/sessionBranches';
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

/**
 * Clean, uncluttered TopBar keeping ONLY:
 * - Left: Sidebar toggle + Notebook/Session breadcrumb + Stage/Step badge
 * - Right: Model & Effort pickers + Step 讲解 + 对话抽屉
 * (All stage tools such as 框选问 AI, 笔记卡, 纸纹, 讲解语音, 导出 live in each stage's toolbar.)
 */
export const TopBar: React.FC = () => {
  const { viewMode,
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
    config,
    models,
    setModelAndEffort,
    activeStepIndex,
    lessonCompleted,
    lessonNarrationPending,
    telemetry,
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
        config: s.config, models: s.models, setModelAndEffort: s.setModelAndEffort,
        activeStepIndex: s.activeStepIndex, lessonCompleted: s.lessonCompleted,
        lessonNarrationPending: s.lessonNarrationPending, telemetry: s.telemetry,
        renameSession: s.renameSession, openSession: s.openSession,
        mainlineHallOpen: s.mainlineHallOpen, setMainlineHallOpen: s.setMainlineHallOpen,
      };
    }),
  );

  const [renamingTitle, setRenamingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');

  const hallVisible = hallAvailable && mainlineHallOpen;
  const isStepFollowupMode = stepMode && activeStepIndex > 0;
  const drawerToggleLabel = chatDrawerOpen
    ? isStepFollowupMode
      ? `收起 Step ${Math.max(1, activeStepIndex)} · 追问`
      : '收起对话'
    : isStepFollowupMode
      ? `Step ${Math.max(1, activeStepIndex)} · 追问`
      : '对话抽屉';

  return (
    <header className="no-print h-13 md:h-14 px-2.5 md:px-3.5 flex items-center justify-between gap-2 bg-[var(--md-sys-color-surface)]/95 border-b border-[var(--md-sys-color-outline-variant)] shrink-0 z-20">
      {/* Left: Menu / Back + Title */}
      <div className="flex items-center gap-1.5 md:gap-2 min-w-0 flex-1">
        {!sidebarOpen && (
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            className="p-2 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)] transition-colors shrink-0"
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
              onClick={() => {
                if (branchParentId) void openSession(branchParentId, { preserveChrome: true });
                else openNotebookHub();
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)] transition-colors shrink-0"
              title={branchParentId ? `返回上一级「${branchParentTitle}」` : '返回笔记本入口'}
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline max-w-[130px] truncate">
                <InlineMath text={branchParentTitle ?? docTitle} />
              </span>
            </button>

            <span className="hidden sm:inline text-[var(--md-sys-color-outline-variant)]">/</span>

            {renamingTitle && activeSessionTitle !== null && activeSessionId !== null ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (titleDraft.trim()) renameSession(activeSessionId, titleDraft);
                  setRenamingTitle(false);
                }}
                className="flex items-center gap-1 min-w-0"
              >
                <input
                  type="text"
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onBlur={() => {
                    if (titleDraft.trim() && titleDraft.trim() !== activeSessionTitle) {
                      renameSession(activeSessionId, titleDraft);
                    }
                    setRenamingTitle(false);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') setRenamingTitle(false);
                  }}
                  autoFocus
                  className="px-2.5 py-1 rounded-full text-jj-13 bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-primary)] outline-none w-36 sm:w-52"
                />
              </form>
            ) : (
              <div className="flex items-center gap-1 min-w-0">
                <h1
                  title={activeSessionTitle !== null ? `${activeSessionTitle}（点击修改会话名称）` : docTitle}
                  onClick={() => {
                    if (activeSessionTitle === null) return;
                    setTitleDraft(activeSessionTitle);
                    setRenamingTitle(true);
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
                      setRenamingTitle(true);
                    }}
                    className="p-1 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)] shrink-0"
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
              <span className="hidden md:inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-jj-11 font-medium bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] shrink-0">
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
            {!sidebarOpen && (
              <img
                src="/sprites/idle.webp"
                alt="鲸鲸大学堂"
                className="w-6 h-6 rounded-full object-contain bg-[var(--md-sys-color-primary-container)] p-0.5 shrink-0 md:hidden"
              />
            )}
            {viewMode === 'exam-bank' || viewMode === 'wrong-book' ? (
              <>
                <button
                  type="button"
                  onClick={openNotebookHub}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] shrink-0"
                  title="返回笔记本入口"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline max-w-[130px] truncate">
                    <InlineMath text={docTitle} />
                  </span>
                </button>
                <span className="text-[var(--md-sys-color-outline-variant)]">/</span>
                <span className="text-jj-14 font-semibold truncate">
                  {viewMode === 'exam-bank' ? '试题集' : '错题本'}
                </span>
              </>
            ) : (
              <span className="text-jj-14 font-semibold truncate">
                {viewMode === 'new-notebook'
                  ? '新建笔记本'
                  : sidebarOpen
                    ? docTitle
                    : '鲸鲸大学堂'}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Center (Mobile ONLY inside session when AI has launched a stage): [对话 | 舞台] Switcher */}
      {viewMode === 'session' && activeStage !== 'none' && !stepMode && (
        <div className="md:hidden flex items-center p-0.5 rounded-full bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] shrink-0">
          <button
            type="button"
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
      <div className="flex items-center gap-1.5 shrink-0">
        {/* Mobile compact Model & Effort Popover (< md) */}
        <Popover.Root>
          <Popover.Trigger asChild>
            <button
              type="button"
              className="md:hidden p-2 rounded-full bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface)]"
              title="模型与思考强度"
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content data-slot="popover-content"
              align="end"
              sideOffset={8}
              className="z-50 w-[min(310px,92vw)] max-h-[75dvh] overflow-y-auto p-3.5 rounded-3xl bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)] shadow-2xl space-y-3"
            >
              <div className="px-3 py-1.5 rounded-xl bg-[var(--md-sys-color-surface-container)] text-jj-11 text-[var(--md-sys-color-on-surface-variant)] flex items-center justify-between">
                <span>
                  {telemetry.turnCount} 轮 {telemetry.stepCount} 步 · {Math.round(telemetry.tokensPerSec)} tok/s
                </span>
                <span>缓存 {Math.round(telemetry.cacheHitPct)}%</span>
              </div>

              <div className="space-y-3">
                <div className="text-jj-11 font-medium text-[var(--md-sys-color-on-surface-variant)] px-1">
                  模型选择
                </div>
                <div className="space-y-1 max-h-36 overflow-y-auto">
                  {models.map((m) => {
                    const active = m.provider === config.provider && m.id === config.model;
                    return (
                      <button
                        key={`${m.provider}/${m.id}`}
                        type="button"
                        onClick={() => void setModelAndEffort(m.provider, m.id, config.reasoningEffort)}
                        className={`w-full text-left px-3 py-1.5 rounded-xl text-xs flex items-center justify-between ${
                          active
                            ? 'bg-[var(--md-sys-color-surface-container-highest)] text-[var(--md-sys-color-on-surface)] font-medium'
                            : 'bg-[var(--md-sys-color-surface-container)]'
                        }`}
                      >
                        <span className="truncate">{cleanModelDisplayName(m, m.id)}</span>
                        {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
                <div className="pt-2 border-t border-[var(--md-sys-color-outline-variant)]">
                  <ReasoningEffortSlider
                    value={config.reasoningEffort}
                    supportedEfforts={getModelSupportedEfforts(
                      models.find((m) => m.provider === config.provider && m.id === config.model),
                    )}
                    fromApi={
                      models.find((m) => m.provider === config.provider && m.id === config.model)
                        ?.fromApi
                    }
                    onChange={(next) => void setModelAndEffort(config.provider, config.model, next)}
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
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>

        {/* Desktop Separated Model & Effort Pickers */}
        <div className="hidden md:flex items-center gap-1.5">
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
        {viewMode === 'session' && !hallVisible && activeStage !== 'none' && activeStage !== 'note' &&
          (stepMode ? (
            <button
              type="button"
              onClick={exitStepMode}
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
              className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] hover:opacity-90 whitespace-nowrap shadow-sm"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Step 讲解</span>
            </button>
          ))}

        {/* 对话抽屉 Toggle */}
        {viewMode === 'session' && !hallVisible && activeStage !== 'none' && (
          <button
            type="button"
            data-testid="drawer-toggle"
            onClick={() => setChatDrawerOpen(!chatDrawerOpen)}
            className={`hidden md:flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border whitespace-nowrap transition-colors ${
              chatDrawerOpen
                ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] border-[var(--md-sys-color-primary)]/40'
                : 'bg-[var(--md-sys-color-surface-container-low)] text-[var(--md-sys-color-on-surface)] border-[var(--md-sys-color-outline-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]'
            }`}
            title={`${chatDrawerOpen ? '收起' : '展开'}对话抽屉`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">{drawerToggleLabel}</span>
          </button>
        )}
      </div>
    </header>
  );
};
