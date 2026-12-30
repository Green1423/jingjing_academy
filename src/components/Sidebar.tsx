import React, { useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  BookX,
  BookOpen,
  Check,
  ClipboardList,
  FlaskConical,
  Download,
  MessageSquare,
  PanelLeftClose,
  Pencil,
  Plus,
  Search,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { countWrongQuestions } from '@/utils/examCollection';
import { createSidebarLibrarySelector } from '@/utils/sidebarLibrary';
import { InlineMath } from '@/components/DeferredInlineMath';
import { usePanelPresence } from '@/utils/motion';
import { onStageMenuAction } from '@/components/contextmenu/stageMenuBus';
import { useRunningIndicatorKeys } from '@/hooks/useRunningIndicatorKeys';
import { getViewportProfile } from '@/hooks/useViewportProfile';
import { canPreviewNotebookZip, isNotebookZip } from '@/utils/notebookDrop';
import { useFileDropTarget } from './useFileDropTarget';
import { FileDropOverlay } from './FileDropOverlay';

/**
 * Clean Gemini-style collapsible sidebar for 鲸鲸大学堂:
 * - Desktop: persistent 260px left rail.
 * - Mobile (< md): modal slide-over drawer with dimmed backdrop.
 * - Notebooks list (+ nested sessions under the active notebook) + "+ 新建笔记本" opening NewNotebookView.
 */
export const Sidebar: React.FC = () => {
  const transfer = useAcademyStore(s => s.notebookTransfer);
  const openLab = useAcademyStore(s => s.openLab);
  const library = React.useMemo(createSidebarLibrarySelector, []);
  const runningKeys = useRunningIndicatorKeys();
  const { sidebarOpen,
    setSidebarOpen,
    viewMode,
    activeSessionId,
    openNewNotebookWizard,
    openSession,
    openExamBank,
    openWrongBook,
    renameSession,
    openCreateModal,
    notebooks,
    docId,
    docTitle,
    sessions,
    examPapers,
    selectNotebook,
    deleteNotebook,
    importNotebookFromFile,
    setSettingsOpen,
    auth,
    customProviders, } = useAcademyStore(
    useShallow((s) => ({ sidebarOpen: s.sidebarOpen, setSidebarOpen: s.setSidebarOpen, viewMode: s.viewMode, activeSessionId: s.activeSessionId, openNewNotebookWizard: s.openNewNotebookWizard, openSession: s.openSession, openExamBank: s.openExamBank, openWrongBook: s.openWrongBook, renameSession: s.renameSession, openCreateModal: s.openCreateModal, notebooks: s.notebooks, docTitle: s.doc.title, ...library({ docId: s.doc.id, allSessions: s.doc.sessions, examPapers: s.doc.examPapers }), selectNotebook: s.selectNotebook, deleteNotebook: s.deleteNotebook, importNotebookFromFile: s.importNotebookFromFile, setSettingsOpen: s.setSettingsOpen, auth: s.auth, customProviders: s.customProviders })),
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [confirmDeleteNbId, setConfirmDeleteNbId] = useState<string | null>(null);
  const [renamingSessId, setRenamingSessId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  React.useLayoutEffect(() => {
    setRenamingSessId(null);
    setRenameDraft('');
  }, [docId]);
  const sidebarPresence = usePanelPresence(sidebarOpen);
  const search = usePanelPresence(searchOpen);
  const panelRef = React.useRef<HTMLElement>(null);
  const wasOpen = React.useRef(sidebarOpen);

  React.useLayoutEffect(() => {
    if (sidebarOpen && !wasOpen.current && !panelRef.current?.contains(document.activeElement)) {
      panelRef.current?.querySelector('button')?.focus({ preventScroll: true });
    } else if (!sidebarOpen && wasOpen.current && (document.activeElement === document.body || panelRef.current?.contains(document.activeElement))) {
      document.querySelector<HTMLButtonElement>('[data-testid="sidebar-toggle"]')?.focus({ preventScroll: true });
    }
    wasOpen.current = sidebarOpen;
  }, [sidebarOpen]);

  useEffect(() => {
    return onStageMenuAction((action) => {
      if (action.type === 'sidebar:toggle-search') {
        setSearchOpen((prev) => !prev);
      }
    });
  }, []);

  const closeIfMobile = () => {
    if (getViewportProfile().isPhoneLike) {
      setSidebarOpen(false);
    }
  };

  const { dragActive, dropProps } = useFileDropTarget({
    disabled: !sidebarOpen || Boolean(transfer),
    canPreview: canPreviewNotebookZip,
    onFiles: (files) => {
      if (!isNotebookZip(files)) {
        useAcademyStore.getState().showToast('请拖入一个笔记本 ZIP 文件');
        return;
      }
      void importNotebookFromFile(files[0]);
      closeIfMobile();
    },
  });

  if (!sidebarPresence.mounted) return null;

  const activity = Array.from(runningKeys);
  const resolveNotebookTitle = (nb: { id: string; title: string }) =>
    nb.id === docId && docTitle.trim() ? docTitle : nb.title;
  const filteredNotebooks = notebooks.filter((n) =>
    resolveNotebookTitle(n).toLowerCase().includes(searchQuery.trim().toLowerCase()),
  );

  const deepSeekConnected = Boolean(
    auth?.deepseekAccountSignedIn ||
      auth?.deepseekApiKeyConfigured ||
      auth?.opencodeGoConfigured ||
      customProviders.some((cp) => cp.models.length > 0),
  );
  const examCount = (examPapers ?? []).length;
  const wrongCount = countWrongQuestions(examPapers);

  return (
    <>
      {/* Mobile dimmed scrim backdrop */}
      <div
        onClick={() => setSidebarOpen(false)}
        data-state={sidebarPresence.props['data-state']}
        className="jj-scrim no-print fixed inset-0 z-40 bg-[var(--md-sys-color-scrim)]/55 md:hidden"
        aria-hidden="true"
      />
      <aside
        ref={panelRef}
        {...sidebarPresence.props}
        {...dropProps}
        data-panel="left"
        data-ctx-zone="sidebar"
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing || renamingSessId) return;
          event.preventDefault();
          event.stopPropagation();
          setSidebarOpen(false);
        }}
        className="jj-sidebar no-print fixed inset-y-0 left-0 md:relative shrink-0 h-full flex flex-col bg-[var(--md-sys-color-surface-container-low)] border-r border-[var(--md-sys-color-outline-variant)] z-50 md:z-30 shadow-2xl md:shadow-none"
      >
        {dragActive && <FileDropOverlay title="放手导入笔记本" hint="将 ZIP 导入为新笔记本" />}
        {/* Top Header */}
        <div className="h-14 px-4 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/sprites/idle.webp"
              alt="鲸鲸大学堂"
              className="jj-icon-spring w-7 h-7 rounded-full object-contain bg-[var(--md-sys-color-primary-container)] p-0.5 shrink-0"
            />
            <span className="font-semibold text-jj-15-5 tracking-tight truncate">
              鲸鲸大学堂
            </span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-expanded={searchOpen}
              onClick={() => setSearchOpen((v) => !v)}
              className="p-2 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)] transition-colors"
              title="搜索笔记本"
            >
              <Search className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              className="p-2 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)] transition-colors"
              title="收起侧边栏"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          </div>
        </div>

        {search.mounted && (
          <div {...search.props} data-panel="top" className="px-3 pb-2 shrink-0">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="筛选笔记本..."
              autoFocus
              className="w-full px-3 py-1.5 rounded-full text-xs bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface)] placeholder:text-[var(--md-sys-color-on-surface-variant)] outline-none border border-[var(--md-sys-color-outline-variant)] focus:border-[var(--md-sys-color-primary)]"
            />
          </div>
        )}

        {/* Notebooks + Nested Sessions List */}
        <div className="mt-2 px-4 pb-1.5 text-jj-12 font-medium text-[var(--md-sys-color-on-surface-variant)] shrink-0">
          笔记本
        </div>

        <div className="flex-1 overflow-y-auto px-2.5 space-y-0.5">
          <button
            type="button"
            onClick={() => {
              openNewNotebookWizard();
              closeIfMobile();
            }}
            className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-full text-jj-13-5 transition-colors ${
              viewMode === 'new-notebook'
                ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-medium'
                : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)]'
            }`}
          >
            <Plus className="w-4 h-4" />
            <span>新建笔记本</span>
          </button>
          <button disabled={Boolean(transfer)} aria-busy={transfer === 'import'}
            type="button"
            onClick={() => {
              void importNotebookFromFile();
              closeIfMobile();
            }}
            className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-full text-jj-13-5 text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)] transition-colors"
      title="从新版 .jingjing-notebook.zip（v4）导入为一本新笔记本"
          >
            <Download className="w-4 h-4" />
            <span>{transfer === 'import' ? '导入笔记本中…' : '导入笔记本'}</span>
          </button>

          {filteredNotebooks.map((nb) => {
            const active = nb.id === docId && viewMode !== 'new-notebook';
            const displayTitle = resolveNotebookTitle(nb);
            const confirmingDel = confirmDeleteNbId === nb.id;
            const nbHasBgRunning = activity.some(
              key => key.startsWith(`session:${nb.id}:`) || key.startsWith(`concierge:${nb.id}:`),
            );
            return (
              <div key={nb.id} className="space-y-0.5">
                <div
                  data-ctx-notebook-id={nb.id}
                  className={`group w-full flex items-center gap-1 pr-1.5 rounded-full transition-colors ${
                    active && viewMode === 'hub'
                      ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-medium'
                      : active
                        ? 'bg-[var(--md-sys-color-surface-container-high)]/70 text-[var(--md-sys-color-on-surface)] font-medium'
                        : 'text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container-high)]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDeleteNbId(null);
                      void selectNotebook(nb.id);
                      closeIfMobile();
                    }}
                    className="flex-1 min-w-0 flex items-center gap-3 pl-3.5 pr-1 py-2.5 text-jj-13-5 text-left select-none"
                  >
                    <BookOpen className="w-4 h-4 shrink-0 opacity-80" />
                    <span className="jj-sidebar-title truncate flex-1 select-none" title={displayTitle} data-sidebar-notebook-title={nb.id}>
                      <InlineMath text={displayTitle} />
                    </span>
                    {nbHasBgRunning && !confirmingDel ? (
                      <span
                        data-testid="sidebar-notebook-running-dot"
                        className="w-2 h-2 rounded-full bg-[var(--md-sys-color-mastery)] jj-live-pulse shrink-0"
                        title="此笔记本有对话或分支正在后台运行"
                        aria-label="此笔记本有任务在后台运行"
                      />
                    ) : active && !confirmingDel ? (
                      <span className="w-1.5 h-1.5 rounded-full bg-[var(--md-sys-color-primary)] shrink-0" />
                    ) : null}
                  </button>

                  {confirmingDel ? (
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmDeleteNbId(null);
                          void deleteNotebook(nb.id);
                        }}
                        className="p-1.5 rounded-full bg-[var(--md-sys-color-error-container)] text-[var(--md-sys-color-error)] hover:bg-[var(--md-sys-color-error-container)] transition-colors"
                        title="确认删除此笔记本"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmDeleteNbId(null);
                        }}
                        className="p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-highest)] transition-colors"
                        title="取消"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setConfirmDeleteNbId(nb.id);
                      }}
                      className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-error)] hover:bg-[var(--md-sys-color-error-container)] transition shrink-0"
                      title={`删除笔记本「${displayTitle}」`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Active Notebook Sessions Sub-list + Quick New Canvas */}
                {active && (
                  <div className="pl-5 pr-1 py-0.5 space-y-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        openCreateModal('menu');
                        closeIfMobile();
                      }}
                      className="w-full flex items-center gap-2 px-3 py-1.5 rounded-full text-jj-11-5 text-[var(--md-sys-color-primary)] hover:bg-[var(--md-sys-color-primary-container)]/40 transition-colors"
                      title="新建空画布、思维导图、导入学习资料或拍照转笔记"
                    >
                      <Plus className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">新建画布 / 导图 / 资料</span>
                    </button>
                    <button
                      type="button" data-testid="open-lab-library"
                      onClick={() => { openLab(); closeIfMobile(); }}
                      aria-current={viewMode === 'lab' ? 'page' : undefined}
                      className={`w-full flex items-center gap-2 px-3 py-1.5 rounded-full text-jj-11-5 transition-colors ${
                        viewMode === 'lab'
                          ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-medium'
                          : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)]'
                      }`}
                    >
                      <FlaskConical aria-hidden className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate flex-1 text-left">交互实验室</span>
                    </button>
                    {examCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          openExamBank();
                          closeIfMobile();
                        }}
                        className={`w-full flex items-center gap-2 px-3 py-1.5 rounded-full text-jj-11-5 transition-colors ${
                          viewMode === 'exam-bank'
                            ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-medium'
                            : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)]'
                        }`}
                        title="本笔记本的试题集（出卷统一收录在这里）"
                      >
                        <ClipboardList className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate flex-1 text-left">试题集</span>
                        <span className="px-1.5 rounded-full text-jj-9-5 bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)]">
                          {examCount}
                        </span>
                      </button>
                    )}
                    {wrongCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          openWrongBook();
                          closeIfMobile();
                        }}
                        className={`w-full flex items-center gap-2 px-3 py-1.5 rounded-full text-jj-11-5 transition-colors ${
                          viewMode === 'wrong-book'
                            ? 'bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-tertiary)] font-medium'
                            : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)]'
                        }`}
                        title="本笔记本的错题本"
                      >
                        <BookX className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate flex-1 text-left">错题本</span>
                        <span className="px-1.5 rounded-full text-jj-9-5 bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)]">
                          {wrongCount}
                        </span>
                      </button>
                    )}
                    {sessions.map((sess) => {
                      const sessActive = viewMode === 'session' && activeSessionId === sess.id;
                      const sessBgRunning = runningKeys.has(`session:${docId}:${sess.id}`);
                      const isRenaming = renamingSessId === sess.id;
                      if (isRenaming) {
                        return (
                          <form
                            key={sess.id}
                            onSubmit={(e) => {
                              e.preventDefault();
                              if (renameDraft.trim()) renameSession(sess.id, renameDraft);
                              setRenamingSessId(null);
                            }}
                            className="flex items-center gap-1 px-2 py-1 rounded-full bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-primary)]"
                          >
                            <input
                              type="text"
                              value={renameDraft}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') setRenamingSessId(null);
                              }}
                              autoFocus
                              className="flex-1 min-w-0 bg-transparent text-jj-12 outline-none px-1"
                            />
                            <button
                              type="submit"
                              className="p-0.5 rounded-full text-[var(--md-sys-color-mastery)] hover:bg-[var(--md-sys-color-mastery-container)]"
                              title="保存"
                            >
                              <Check className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setRenamingSessId(null)}
                              className="p-0.5 rounded-full text-[var(--md-sys-color-on-surface-variant)]"
                              title="取消"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </form>
                        );
                      }
                      return (
                        <div
                          key={sess.id}
                          data-ctx-session-id={sess.id}
                          className={`group/sess w-full flex items-center gap-1 pr-1 rounded-full transition-colors ${
                            sessActive
                              ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-medium'
                              : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              void openSession(sess.id);
                              closeIfMobile();
                            }}
                            className="flex-1 min-w-0 flex items-center gap-2 pl-3 pr-1 py-1.5 text-jj-12 text-left"
                          >
                            <MessageSquare className="w-3 h-3 shrink-0 opacity-75" />
                            <span className="jj-sidebar-title truncate flex-1" title={sess.title}>
                              <InlineMath text={sess.title} />
                            </span>
                            {sessBgRunning && (
                              <span
                                className="w-1.5 h-1.5 rounded-full bg-[var(--md-sys-color-mastery)] jj-live-pulse shrink-0"
                                title="正在后台运行中"
                                aria-label="会话或支线正在后台运行"
                              />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setRenameDraft(sess.title);
                              setRenamingSessId(sess.id);
                            }}
                            className={`p-1 rounded-full hover:bg-[var(--md-sys-color-scrim)]/15 transition-opacity shrink-0 ${
                              sessActive ? 'opacity-80' : 'opacity-0 group-hover/sess:opacity-80'
                            }`}
                            title="修改会话名称"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Single Unified Settings & Model Connection Indicator Row */}
        <div className="p-2 border-t border-[var(--md-sys-color-outline-variant)] shrink-0">
          <button
            type="button"
            onClick={() => {
              setSettingsOpen(true);
              closeIfMobile();
            }}
            title={
              deepSeekConnected
                ? '模型服务已连接 · 点击打开设置'
                : '尚未连接模型服务 · 点击前往登录或配置 API Key'
            }
            className="w-full flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-full text-jj-12 text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container-high)] transition-colors"
          >
            <span className="flex items-center gap-2 min-w-0">
              <Settings className="w-4 h-4 text-[var(--md-sys-color-on-surface-variant)] shrink-0" />
              <span className="truncate">设置与模型服务</span>
            </span>
            <span
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-jj-10-5 font-medium shrink-0 ${
                deepSeekConnected
                  ? 'bg-[var(--md-sys-color-mastery-container)] text-[var(--md-sys-color-mastery)]'
                  : 'bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-tertiary)]'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  deepSeekConnected ? 'bg-[var(--md-sys-color-mastery)]' : 'bg-[var(--md-sys-color-tertiary)]'
                }`}
              />
              <span>{deepSeekConnected ? '已连接' : '未连接'}</span>
            </span>
          </button>
        </div>
      </aside>
    </>
  );
};
