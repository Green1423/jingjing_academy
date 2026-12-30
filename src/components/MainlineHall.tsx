import React, { useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  Check,
  ChevronRight,
  CircleAlert,
  Clock3,
  DraftingCompass,
  FileCheck2,
  FileText,
  FolderOpen,
  GitBranch,
  GitFork,
  Layers,
  LayoutGrid,
  Loader2,
  MessageSquare,
  MessagesSquare,
  Play,
  Plus,
  Presentation,
  RotateCcw,
  X,
} from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { sessionTurnKey } from '@/store/documentHelpers';
import type { StudySession } from '@/types/models';
import { InlineMath } from '@/components/MathMarkdown';
import {
  branchesForMainline,
  collectHallFiles,
  type HallFile,
} from '@/utils/mainlineHall';
import {
  effectiveTeachingBranchProduction,
  isBranchProducing,
  sessionBranchKind,
} from '@/utils/sessionBranches';
import type { SessionArtifactKind } from '@/utils/sessionArtifacts';

const FILE_ICONS: Record<SessionArtifactKind, React.ReactNode> = {
  canvas: <LayoutGrid className="h-4 w-4" aria-hidden="true" />,
  math: <DraftingCompass className="h-4 w-4" aria-hidden="true" />,
  mindmap: <GitFork className="h-4 w-4" aria-hidden="true" />,
  slide: <Presentation className="h-4 w-4" aria-hidden="true" />,
  flashcard: <Layers className="h-4 w-4" aria-hidden="true" />,
  note: <FileText className="h-4 w-4" aria-hidden="true" />,
  exam: <FileCheck2 className="h-4 w-4" aria-hidden="true" />,
};

const FILE_TONES: Record<SessionArtifactKind, string> = {
  canvas: 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]',
  math: 'bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-on-tertiary-container)]',
  mindmap: 'bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)]',
  slide: 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]',
  flashcard: 'bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)]',
  note: 'bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)]',
  exam: 'bg-[var(--md-sys-color-error)]/10 text-[var(--md-sys-color-error)]',
};

const STAGE_LABELS: Record<string, string> = {
  canvas: '画布',
  math: '数学画板',
  mindmap: '思维导图',
  slide: '幻灯片',
  flashcard: '知识小卡',
  note: '笔记',
  exam: '试卷',
  none: '对话',
};

const PANEL = 'flex min-h-0 flex-col overflow-hidden rounded-3xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] shadow-sm';

function branchPreview(branch: StudySession): string {
  const state = branch.viewState;
  if (sessionBranchKind(branch) === 'teaching-task') {
    return state?.branchTask?.trim() || '独立完成主线分派的一项具体教学任务。';
  }
  const own = [...(branch.messages ?? [])]
    .reverse()
    .find((message) => message.role !== 'tool' && message.text?.trim());
  const preview = own?.text
    .replace(/[`*_>#]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (preview) return preview.length > 140 ? `${preview.slice(0, 140)}…` : preview;
  const step = state?.branchParentStepIndex;
  return step ? `围绕 Step ${step} 展开的独立追问与讲解。` : '从主线分出的独立追问与讲解。';
}

export interface MainlineHallProps {
  /** Mainline conversation panel, supplied by SessionView so its composer and message stream stay real. */
  chatPane: React.ReactNode;
}

/**
 * Mainline overview shown whenever a mainline with branches is entered.
 * Left: real, interactive mainline conversation. Right top: every real file in
 * this mainline family. Right bottom: every branch, live production status,
 * and one-click entry. It is a view over existing session data — no copies of
 * messages, files or branches are stored here.
 */
export const MainlineHall: React.FC<MainlineHallProps> = ({ chatPane }) => {
  const {
    sessions, docId, examPapers,
    activeSessionId,
    runningTurns,
    prefillTurnKey,
    isRunning,
    isThinking,
    openSession,
    enterTeachingBranch,
    startTeachingBranchInBackground,
    startAllQueuedTeachingBranches,
    resetBranch,
    openCreateModal,
    setMainlineHallOpen,
  } = useAcademyStore(
    useShallow((state) => ({
      sessions: state.doc.sessions,
      docId: state.doc.id,
      examPapers: state.doc.examPapers,
      activeSessionId: state.activeSessionId,
      runningTurns: state.runningTurns,
      prefillTurnKey: state.prefillChat?.job.turnKey,
      isRunning: state.isRunning,
      isThinking: state.isThinking,
      openSession: state.openSession,
      enterTeachingBranch: state.enterTeachingBranch,
      startTeachingBranchInBackground: state.startTeachingBranchInBackground,
      startAllQueuedTeachingBranches: state.startAllQueuedTeachingBranches,
      resetBranch: state.resetBranch,
      openCreateModal: state.openCreateModal,
      setMainlineHallOpen: state.setMainlineHallOpen,
    })),
  );
  const mainline = (sessions ?? []).find((session) => session.id === activeSessionId) ?? null;
  // Hooks must run in the same order even when the hall has no mainline
  // session (e.g. switching notebooks); never place them after `return null`.
  const [resetConfirmId, setResetConfirmId] = useState<string | null>(null);
  const [resettingBranchId, setResettingBranchId] = useState<string | null>(null);
  const branches = useMemo(
    () => branchesForMainline({ sessions }, mainline?.id),
    [sessions, mainline?.id],
  );
  const files = useMemo(
    () => (mainline ? collectHallFiles(mainline, branches, examPapers) : []),
    [mainline, branches, examPapers],
  );
  if (!mainline) return null;

  const branchOwnedFiles = files.filter((file) => file.fromBranch).length;
  const runningBranchIds = new Set(
    branches
      .filter(
        (branch) => isBranchProducing(branch, sessionTurnKey(docId, branch.id), runningTurns, prefillTurnKey),
      )
      .map((branch) => branch.id),
  );
  const queuedTeachingCount = branches.filter(
    (branch) =>
      sessionBranchKind(branch) === 'teaching-task' &&
      !runningBranchIds.has(branch.id) &&
      effectiveTeachingBranchProduction(branch) === 'queued',
  ).length;
  const openFile = async (file: HallFile) => {
    setMainlineHallOpen(false);
    if (file.ownerSessionId !== activeSessionId) {
      // Branch-owned artifacts open inside their own branch, never copied or
      // accidentally loaded into the mainline workspace.
      await openSession(file.ownerSessionId, { preserveChrome: true });
    }
    const live = useAcademyStore.getState();
    if (live.doc.id !== docId || live.activeSessionId !== file.ownerSessionId) return;
    if (file.kind === 'exam') {
      if (file.paperId) live.openExamBank(file.paperId);
      return;
    }
    if (file.kind === 'note') {
      if (!file.noteId) return;
      live.selectSessionNote(file.noteId);
      live.switchSessionArtifact('note');
      return;
    }
    if (file.stage && file.fileId) live.switchSessionFile(file.fileId);
    else if (file.stage) live.switchSessionArtifact(file.stage);
  };

  const enterBranch = async (branchId: string) => {
    const branch = (sessions ?? []).find((session) => session.id === branchId);
    if (branch && sessionBranchKind(branch) === 'teaching-task') {
      // Explicitly opening a delegated branch is the user's instruction to
      // begin its production. Merely seeing its card in the hall never starts it.
      await enterTeachingBranch(branchId);
      return;
    }
    await openSession(branchId, { preserveChrome: true });
  };

  return (
    <div
      data-testid="mainline-hall"
      className="h-full min-h-0 w-full flex-1 overflow-y-auto bg-[var(--md-sys-color-surface)] p-3 md:p-4 lg:overflow-hidden"
    >
      <div className="mx-auto grid h-auto min-h-0 w-full max-w-[1680px] grid-cols-1 gap-3 lg:h-full lg:grid-cols-[minmax(0,1.38fr)_minmax(310px,0.92fr)] xl:gap-4">
        {/* Left: the actual mainline conversation and composer. */}
        <section
          data-testid="mainline-hall-chat"
          aria-label="主线对话"
          className={`${PANEL} min-h-[min(420px,62dvh)] lg:min-h-0`}
        >
          <header className="flex shrink-0 items-center gap-3 border-b border-[var(--md-sys-color-outline-variant)]/70 px-4 py-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]">
              <MessagesSquare className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <h2 className="text-jj-13 font-semibold text-[var(--md-sys-color-on-surface)]">主线对话</h2>
                <span className="rounded-full bg-[var(--md-sys-color-primary-container)] px-2 py-0.5 text-jj-9-5 font-medium text-[var(--md-sys-color-on-primary-container)]">
                  主线
                </span>
              </div>
              <p className="mt-0.5 truncate text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
                {isThinking
                  ? '主线正在思考…'
                  : isRunning
                    ? '主线正在回应…'
                    : `在这里继续讨论 · ${branches.length} 条支线分别推进`}
              </p>
            </div>
            {(isRunning || isThinking) && (
              <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--md-sys-color-primary)]" aria-label="主线正在运行" />
            )}
          </header>
          <div data-testid="mainline-hall-chat-body" className="min-h-0 flex-1 overflow-hidden">
            {chatPane}
          </div>
        </section>

        {/* Right: all files above, all branches below. */}
        <div className="grid min-h-0 grid-cols-1 gap-3 lg:grid-rows-[minmax(180px,0.92fr)_minmax(230px,1.08fr)] xl:gap-4">
          <section
            data-testid="mainline-hall-files"
            aria-label="全部文件"
            className={PANEL}
          >
            <header className="flex shrink-0 items-center gap-3 border-b border-[var(--md-sys-color-outline-variant)]/70 px-4 py-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)]">
                <FolderOpen className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <h2 className="text-jj-13 font-semibold text-[var(--md-sys-color-on-surface)]">全部文件</h2>
                  <span
                    data-testid="hall-file-count"
                    className="rounded-full bg-[var(--md-sys-color-surface-container-high)] px-2 py-0.5 text-jj-9-5 font-medium tabular-nums text-[var(--md-sys-color-on-surface-variant)]"
                  >
                    {files.length}
                  </span>
                </div>
                <p className="mt-0.5 truncate text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
                  {files.length === 0
                    ? '主线与支线生成的文件会汇总在这里'
                    : branchOwnedFiles > 0
                      ? `主线与支线共 ${files.length} 个文件，点击打开`
                      : '本会话的全部学习文件，点击打开'}
                </p>
              </div>
              <button
                type="button"
                data-testid="hall-new-file"
                onClick={() => openCreateModal('menu', 'session')}
                title="新建文件（需要填写文件名）"
                className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--md-sys-color-secondary-container)] px-2.5 py-1.5 text-jj-10-5 font-medium text-[var(--md-sys-color-on-secondary-container)] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]/55"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>新建文件</span>
              </button>
            </header>
            {files.length === 0 ? (
              <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-6 py-5 text-center">
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)]">
                  <FolderOpen className="h-5 w-5" aria-hidden="true" />
                </span>
                <p className="text-jj-11-5 font-medium text-[var(--md-sys-color-on-surface)]">还没有学习文件</p>
                <p className="max-w-xs text-jj-10-5 leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">
                  与主线讨论后生成的画布、导图、画板、笔记与练习，会自动出现在这里。
                </p>
              </div>
            ) : (
              <div
                data-testid="hall-file-list"
                className="ui-stagger min-h-0 flex-1 space-y-0.5 overflow-y-auto p-2"
              >
                {files.map((file) => (
                  <button
                    key={`${file.ownerSessionId}:${file.key}`}
                    type="button"
                    data-testid="hall-file"
                    data-file-key={file.key}
                    data-file-kind={file.kind}
                    data-file-name={file.fileName}
                    data-file-owner={file.ownerSessionId}
                    data-file-from-branch={file.fromBranch ? 'true' : 'false'}
                    data-file-branch-running={
                      file.fromBranch && runningBranchIds.has(file.ownerSessionId) ? 'true' : 'false'
                    }
                    onClick={() => void openFile(file)}
                    title={`打开 ${file.fileName}${file.fromBranch ? `（来自支线「${file.ownerTitle}」）` : ''}`}
                    className="group flex w-full items-center gap-2.5 rounded-2xl px-2 py-2 text-left transition-colors hover:bg-[var(--md-sys-color-surface-container-high)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]/55"
                  >
                    <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${FILE_TONES[file.kind]}`}>
                      {FILE_ICONS[file.kind]}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-jj-12 font-medium text-[var(--md-sys-color-on-surface)]">
                  <InlineMath text={file.fileName} />
                      </span>
                      <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-jj-9-5 text-[var(--md-sys-color-on-surface-variant)]">
                        <span className="shrink-0">{file.label}</span>
                        {file.fromBranch && (
                          <>
                            <span aria-hidden="true" className="shrink-0 opacity-60">·</span>
                            <span
                              data-testid="hall-file-branch-origin"
                              className="truncate text-[var(--md-sys-color-tertiary)]"
                            >
                              来自支线「<InlineMath text={file.ownerTitle} />」
                            </span>
                          </>
                        )}
                      </span>
                    </span>
                    {file.fromBranch && runningBranchIds.has(file.ownerSessionId) && (
                      <span
                        data-testid="hall-file-running-dot"
                        className="h-2 w-2 shrink-0 jj-live-pulse rounded-full bg-[var(--md-sys-color-mastery)]"
                        title="所属分支正在后台运行"
                        aria-label="所属分支正在后台运行"
                      />
                    )}
                    <ChevronRight
                      className="h-3.5 w-3.5 shrink-0 text-[var(--md-sys-color-on-surface-variant)] opacity-45 transition-opacity group-hover:opacity-90"
                      aria-hidden="true"
                    />
                  </button>
                ))}
              </div>
            )}
          </section>

          <section
            data-testid="mainline-hall-branches"
            aria-label="全部支线"
            className={PANEL}
          >
            <header className="flex shrink-0 items-center gap-3 border-b border-[var(--md-sys-color-outline-variant)]/70 px-4 py-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-on-tertiary-container)]">
                <GitFork className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <h2 className="text-jj-13 font-semibold text-[var(--md-sys-color-on-surface)]">全部支线</h2>
                  <span
                    data-testid="hall-branch-count"
                    className="rounded-full bg-[var(--md-sys-color-surface-container-high)] px-2 py-0.5 text-jj-9-5 font-medium tabular-nums text-[var(--md-sys-color-on-surface-variant)]"
                  >
                    {branches.length}
                  </span>
                </div>
                <p className="mt-0.5 truncate text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
                  各自独立制作与保存 · 支持多支线后台并行
                </p>
              </div>
              {queuedTeachingCount > 0 && (
                <button
                  type="button"
                  data-testid="hall-start-all-bg"
                  onClick={() => startAllQueuedTeachingBranches(mainline.id)}
                  title="并行在后台启动所有待制作的教学支线"
                  className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--md-sys-color-secondary-container)] px-2.5 py-1.5 text-jj-10-5 font-medium text-[var(--md-sys-color-on-secondary-container)] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]/55"
                >
                  <Play className="h-3 w-3" aria-hidden="true" />
                  <span>{queuedTeachingCount > 1 ? `全部后台制作 (${queuedTeachingCount})` : '后台制作'}</span>
                </button>
              )}
            </header>
            <div
              data-testid="hall-branch-list"
              className="ui-stagger min-h-0 flex-1 space-y-2 overflow-y-auto p-2.5"
            >
              {branches.map((branch) => {
                const kind = sessionBranchKind(branch);
                const isTeaching = kind === 'teaching-task';
                const running = runningBranchIds.has(branch.id);
                const production = running
                  ? 'running'
                  : isTeaching
                    ? effectiveTeachingBranchProduction(branch)
                    : branch.viewState?.branchProduction ?? null;
                const statusLabel =
                  production === 'done'
                    ? '已完成'
                    : production === 'error'
                      ? '制作中断'
                      : production === 'running'
                        ? '制作中'
                        : production === 'queued'
                          ? '待制作'
                          : '';
                const statusTone =
                  production === 'done'
                    ? 'bg-[var(--md-sys-color-mastery-container)]/60 text-[var(--md-sys-color-mastery)]'
                    : production === 'error'
                      ? 'bg-[var(--md-sys-color-error)]/10 text-[var(--md-sys-color-error)]'
                      : 'bg-[var(--md-sys-color-primary-container)]/70 text-[var(--md-sys-color-on-primary-container)]';
                const title = branch.viewState?.branchTitle?.trim() || branch.title;
                const description = branchPreview(branch);
                const ownFileCount = files.filter((file) => file.ownerSessionId === branch.id).length;
                const ownMessageCount = (branch.messages ?? []).filter((message) => message.role !== 'tool' && message.text?.trim()).length;
                const stepIndex = branch.viewState?.branchParentStepIndex;
                const resetDisabled = running || production === 'queued';
                const resetting = resettingBranchId === branch.id;
                const confirmingReset = resetConfirmId === branch.id;
                return (
                  <div key={branch.id} className="relative">
                  <button
                    type="button"
                    data-testid="hall-branch"
                    data-branch-session-id={branch.id}
                    data-branch-kind={kind}
                    data-branch-status={production ?? ''}
                    onClick={() => void enterBranch(branch.id)}
                    aria-label={`进入${isTeaching ? '教学支线' : 'Step 追问'}：${title}${statusLabel ? `（${statusLabel}）` : ''}`}
                    className="group flex w-full items-start gap-2.5 rounded-2xl border border-[var(--md-sys-color-outline-variant)]/70 bg-[var(--md-sys-color-surface-container)] p-3 pr-11 text-left transition-colors hover:border-[var(--md-sys-color-tertiary)]/45 hover:bg-[var(--md-sys-color-surface-container-high)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-tertiary)]/55"
                  >
                    <span
                      className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                        isTeaching
                          ? 'bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-on-tertiary-container)]'
                          : 'bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)]'
                      }`}
                    >
                      {isTeaching ? (
                        <GitBranch className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <MessageSquare className="h-4 w-4" aria-hidden="true" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className="shrink-0 rounded-full bg-[var(--md-sys-color-surface-container-highest)] px-2 py-0.5 text-jj-9-5 font-medium text-[var(--md-sys-color-on-surface-variant)]">
                          {isTeaching ? '教学支线' : 'Step 追问'}
                        </span>
                        {statusLabel && (
                          <span
                            data-testid="hall-branch-status"
                            className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-jj-9-5 font-medium ${statusTone}`}
                          >
                            {production === 'running' && (
                              <span
                                data-testid="hall-branch-running-dot"
                                className="h-1.5 w-1.5 shrink-0 jj-live-pulse rounded-full bg-[var(--md-sys-color-mastery)]"
                                aria-hidden="true"
                              />
                            )}
                            {production === 'running' ? (
                              <Loader2 className="h-2.5 w-2.5 animate-spin" aria-hidden="true" />
                            ) : production === 'done' ? (
                              <Check className="h-2.5 w-2.5" aria-hidden="true" />
                            ) : production === 'error' ? (
                              <CircleAlert className="h-2.5 w-2.5" aria-hidden="true" />
                            ) : (
                              <Clock3 className="h-2.5 w-2.5" aria-hidden="true" />
                            )}
                            {statusLabel}
                          </span>
                        )}
                        <span className="flex-1" />
                        <ChevronRight
                          className="h-3.5 w-3.5 shrink-0 text-[var(--md-sys-color-on-surface-variant)] opacity-50 transition-opacity group-hover:opacity-90"
                          aria-hidden="true"
                        />
                      </span>
                      <span className="mt-1.5 block truncate text-jj-12-5 font-semibold text-[var(--md-sys-color-on-surface)]" title={title}>
                  <InlineMath text={title} />
                      </span>
                      <span className="mt-1 block line-clamp-2 text-jj-10-5 leading-relaxed text-[var(--md-sys-color-on-surface-variant)]" title={description}>
                  <InlineMath text={description} />
                      </span>
                      <span className="mt-2 flex flex-wrap items-center gap-x-1.5 text-jj-9-5 text-[var(--md-sys-color-on-surface-variant)]">
                        {isTeaching ? (
                          <span>{STAGE_LABELS[branch.activeStage] ?? '教学制作'}</span>
                        ) : (
                          <span>Step {stepIndex ?? '—'}</span>
                        )}
                        <span aria-hidden="true" className="opacity-50">·</span>
                        <span>{ownMessageCount} 条消息</span>
                        {ownFileCount > 0 && (
                          <>
                            <span aria-hidden="true" className="opacity-50">·</span>
                            <span>{ownFileCount} 个文件</span>
                          </>
                        )}
                      </span>
                    </span>
                  </button>
                    {isTeaching && production === 'queued' && !running ? (
                      <button
                        type="button"
                        data-testid="hall-branch-start-bg"
                        data-branch-session-id={branch.id}
                        onClick={() => startTeachingBranchInBackground(branch.id)}
                        aria-label={`后台制作教学支线：${title}`}
                        title="在后台并行制作此支线（无需进入）"
                        className="absolute right-2 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]/55"
                      >
                        <Play className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        data-testid="hall-branch-reset"
                        data-branch-session-id={branch.id}
                        data-reset-enabled={resetDisabled ? 'false' : 'true'}
                        disabled={resetDisabled || resetting}
                        onClick={() => setResetConfirmId(confirmingReset ? null : branch.id)}
                        aria-label={`重置${isTeaching ? '教学支线' : 'Step 追问'}：${title}`}
                        title={
                          running
                            ? '正在运行，完成后可重置'
                            : production === 'queued'
                              ? '尚未开始制作，无需重置'
                              : '重置这条支线（不影响主线与其他支线）'
                        }
                        className="absolute right-2 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:bg-[var(--md-sys-color-surface-container-highest)] hover:text-[var(--md-sys-color-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]/55 disabled:cursor-not-allowed disabled:opacity-35"
                      >
                        <RotateCcw className={`h-3.5 w-3.5 ${resetting ? 'animate-spin' : ''}`} aria-hidden="true" />
                      </button>
                    )}
                    {confirmingReset && !resetDisabled && (
                      <div
                        data-testid="hall-branch-reset-confirm-panel"
                        data-branch-session-id={branch.id}
                        role="group"
                        aria-label={`确认重置支线 ${title}`}
                        className="mx-1 mt-1.5 flex flex-col gap-2 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] px-3 py-2.5"
                      >
                        <span className="text-jj-10-5 leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">
                          重置会清空此支线的消息与生成文件，保留主线和其它支线。
                          {isTeaching
                            ? '任务要求与首轮提示会保留，回到「待制作」。'
                            : '会从原主线 Step 的初始状态重新开始。'}
                        </span>
                        <span className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            data-testid="hall-branch-reset-cancel"
                            onClick={() => setResetConfirmId(null)}
                            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-jj-10-5 font-medium text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]/55"
                          >
                            <X className="h-3 w-3" aria-hidden="true" />
                            取消
                          </button>
                          <button
                            type="button"
                            data-testid="hall-branch-reset-confirm"
                            disabled={resetting}
                            onClick={() => {
                              setResettingBranchId(branch.id);
                              void resetBranch(branch.id).finally(() => {
                                setResettingBranchId(null);
                                setResetConfirmId(null);
                              });
                            }}
                            className="inline-flex items-center gap-1 rounded-full bg-[var(--md-sys-color-error)] px-3 py-1.5 text-jj-10-5 font-semibold text-[var(--md-sys-color-on-error)] shadow-sm hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-error)]/55 disabled:opacity-50"
                          >
                            {resetting ? (
                              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                            ) : (
                              <RotateCcw className="h-3 w-3" aria-hidden="true" />
                            )}
                            确认重置
                          </button>
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};

export default MainlineHall;
