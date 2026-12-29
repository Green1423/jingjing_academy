import React, { useEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { ArrowDown } from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import type { ComposerAttachment, StudySession } from '@/types/models';
import { isBranchSession } from '@/utils/sessionBranches';
import { UnifiedComposer } from '@/components/UnifiedComposer';
import { StudyConciergeCard } from '@/components/StudyConciergeCard';
import { HubHeader } from './hub/HubHeader';
import { ProgressSection } from './hub/ProgressSection';
import { FocusLessonsSection } from './hub/FocusLessonsSection';
import { ScheduleSection } from './hub/ScheduleSection';
import { SessionsCard } from './hub/SessionsCard';
import { SourcesCard } from './hub/SourcesCard';
import { ConciergeThread } from './hub/ConciergeThread';
import { HubFileInput } from './hub/HubFileInput';
import { SourcePreviewDialog } from './hub/SourcePreviewDialog';
import { AddSourceDialog } from './hub/AddSourceDialog';
import { useHubScroll } from './hub/useHubScroll';
import { useHubSourceImport } from './hub/useHubSourceImport';
import { useStudyScheduleForm } from './hub/useStudyScheduleForm';
import { FileDropOverlay } from '@/components/FileDropOverlay';
import { useFileDropTarget } from '@/components/useFileDropTarget';
import { useRunningIndicatorKeys } from '@/hooks/useRunningIndicatorKeys';
import { useCopyFeedback } from '@/hooks/useCopyFeedback';
import { onStageMenuAction } from '@/components/contextmenu/stageMenuBus';
import { buildTopicLaunchPrompt } from '@/utils/progress';

/**
 * Gemini-inspired Notebook Entry Hub:
 * - Main column: Notebook header + "添加来源", "你的进度" donut & topic bars,
 *   direct "要求 AI 讲什么内容" composer, and "重点课程" cards.
 * - Side/Bottom column: Per-notebook "学习会话" list (each session starts clean and
 *   lets AI launch only the needed single teaching stage during conversation).
 */
export const NotebookHubView: React.FC = () => {
  const {
    docId,
    docTitle,
    docSessions,
    docSources,
    docSchedules,
    docTopics,
    docTeachingRequirements,
    docFocusLessons,
    conciergeSessions,
    activeConciergeSessionId,
    startNewSession,
    openCreateModal,
    openSession,
    renameSession,
    deleteSession,
    addNotebookSource,
    uploadStudyFiles,
    openMaterialViewer,
    deleteNotebookSource,
    conciergeRunning,
    sendConciergePrompt,
    startNewConciergeSession,
    triggerSystemConciergeSync,
    deleteNotebook,
    stopGeneration,
    addStudySchedule,
    toggleStudySchedule,
    deleteStudySchedule,
    triggerStudyScheduleNow,
    speakText,
    composerDraft,
    setComposerDraft,
    exportNotebook,
  } = useAcademyStore(
    useShallow((s) => ({
      docId: s.doc.id,
      docTitle: s.doc.title,
      docSessions: s.doc.sessions,
      docSources: s.doc.sources,
      docSchedules: s.doc.schedules,
      docTopics: s.doc.topics,
      docTeachingRequirements: s.doc.teachingRequirements,
      docFocusLessons: s.doc.focusLessons,
      conciergeSessions: s.doc.conciergeSessions,
      activeConciergeSessionId: s.doc.activeConciergeSessionId,
      startNewSession: s.startNewSession,
      openCreateModal: s.openCreateModal,
      openSession: s.openSession,
      renameSession: s.renameSession,
      deleteSession: s.deleteSession,
      addNotebookSource: s.addNotebookSource,
      uploadStudyFiles: s.uploadStudyFiles,
      openMaterialViewer: s.openMaterialViewer,
      deleteNotebookSource: s.deleteNotebookSource,
      conciergeRunning: s.conciergeRunning,
      sendConciergePrompt: s.sendConciergePrompt,
      startNewConciergeSession: s.startNewConciergeSession,
      triggerSystemConciergeSync: s.triggerSystemConciergeSync,
      deleteNotebook: s.deleteNotebook,
      stopGeneration: s.stopGeneration,
      addStudySchedule: s.addStudySchedule,
      toggleStudySchedule: s.toggleStudySchedule,
      deleteStudySchedule: s.deleteStudySchedule,
      triggerStudyScheduleNow: s.triggerStudyScheduleNow,
      speakText: s.speakText,
      composerDraft: s.composerDraft,
      setComposerDraft: s.setComposerDraft,
      exportNotebook: s.exportNotebook,
    })),
  );

  const runningKeys = useRunningIndicatorKeys();
  const promptInput = composerDraft;
  const [renamingSessionId, setRenamingSessionId] = useState<string | null>(null);
  const [sessionTitleDraft, setSessionTitleDraft] = useState('');
  const { copiedId, handleCopy: handleCopyConciergeMessage } = useCopyFeedback(activeConciergeSessionId);
  const [confirmDeleteCurrent, setConfirmDeleteCurrent] = useState(false);
  const startOrOpenSession = async (title: string, prompt: string) => {
    const normalize = (value: string) => value.toLowerCase().replace(/\s+/g, '');
    const wanted = normalize(title);
    const existing =
      wanted.length >= 2
        ? (docSessions ?? []).filter((session) => !isBranchSession(session)).find((session) => {
            const current = normalize(session.title);
            return (
              current.length >= 2 &&
              (current === wanted || current.includes(wanted) || wanted.includes(current))
            );
          })
        : undefined;
    if (existing) {
      await openSession(existing.id);
      return;
    }
    await startNewSession(prompt, title);
  };

  const hubImport = useHubSourceImport(addNotebookSource, uploadStudyFiles);
  const scheduleForm = useStudyScheduleForm(docTitle, addStudySchedule);

  useEffect(() => {
    return onStageMenuAction((action) => {
      if (action.type === 'hub:trigger-upload') {
        hubImport.triggerHubFileUpload();
      } else if (action.type === 'hub:open-paste') {
        hubImport.openPasteModal();
      }
    });
  }, [hubImport]);

  const activeConcierge = useMemo(() => {
    const list = conciergeSessions ?? [];
    if (!activeConciergeSessionId) return null;
    return list.find((c) => c.id === activeConciergeSessionId) ?? null;
  }, [conciergeSessions, activeConciergeSessionId]);

  const {
    hubScrollRef,
    dividerRef,
    autoFollowRef,
    showScrollDown,
    isAtTop,
    scrollToDivider,
    handleHubScroll,
    scrollHubToBottom,
  } = useHubScroll(activeConcierge, conciergeRunning);

  const handleHubPromptSubmit = async (attachments: ComposerAttachment[] = []) => {
    if ((!promptInput.trim() && attachments.length === 0) || conciergeRunning) return;
    const text = promptInput.trim();
    setComposerDraft('');
    autoFollowRef.current = true;
    const p = sendConciergePrompt(text, attachments);
    scrollToDivider();
    await p;
  };

  const handleInitializeHub = () => {
    autoFollowRef.current = true;
    scrollToDivider();
    void triggerSystemConciergeSync(
      `【初始化笔记本首页】笔记本：《${docTitle}》。请调用 notebook_update_overview 为首页规划并写入结构清晰的「学习进度模块」与「重点课程」。`,
      {
        openInHub: true,
        userDisplayText: `【初始化笔记本】为《${docTitle}》规划首页进度模块与重点课程`,
        toastOnDone: '系统学习管家已完成首页内容初始化 ✓',
      },
    );
  };

  const handleBackHome = () => {
    startNewConciergeSession();
    if (hubScrollRef.current) hubScrollRef.current.scrollTop = 0;
  };

  const handleStartRename = (session: StudySession) => {
    setSessionTitleDraft(session.title);
    setRenamingSessionId(session.id);
  };

  const handleCommitRename = (sessionId: string) => {
    if (sessionTitleDraft.trim()) renameSession(sessionId, sessionTitleDraft);
    setRenamingSessionId(null);
  };

  const handleConfirmDelete = () => {
    setConfirmDeleteCurrent(false);
    void deleteNotebook(docId);
  };

  // Step follow-up forks are private alternatives, not entries in the lesson list.
  const sessions = (docSessions ?? []).filter((session) => !isBranchSession(session));
  const sources = docSources ?? [];
  const schedules = docSchedules ?? [];
  const { dragActive, dropProps } = useFileDropTarget({
    disabled: hubImport.importing,
    onFiles: hubImport.handleHubFilesSelected,
  });

  return (
    <div
      className="w-full h-full flex flex-col overflow-hidden bg-[var(--md-sys-color-surface)] relative"
      data-testid="notebook-hub-view"
      data-ctx-zone="hub"
      {...dropProps}
    >
      {/* Persistent native/WebView file uploader mounted directly on Hub (100% reliable on Windows & Android) */}
      <HubFileInput
        inputRef={hubImport.fileInputRef}
        onFilesSelected={hubImport.handleHubFilesSelected}
      />
      <div className="relative flex-1 min-h-0">
        <div
          ref={hubScrollRef}
          onScroll={handleHubScroll}
          className="h-full overflow-y-auto"
        >
        <div className="max-w-6xl mx-auto px-3 pt-3 pb-6 sm:px-4 sm:pt-5 md:px-8 md:pt-7 md:pb-10 space-y-4 md:space-y-6">
        {!activeConcierge && (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_330px] gap-4 md:gap-6 lg:gap-8">
          {/* Main Column: Header + Progress Card + Focus Lessons */}
          <div className="min-w-0 space-y-6">
          {/* Notebook Header (matches screenshot) */}
          <HubHeader
            title={docTitle}
            sourceCount={sources.length}
            importing={hubImport.importing}
            confirmDelete={confirmDeleteCurrent}
            onCreateNew={() => openCreateModal('menu')}
            onTriggerUpload={hubImport.triggerHubFileUpload}
            onOpenPaste={hubImport.openPasteModal}
            onExport={() => void exportNotebook(docId)}
            onRequestDelete={() => setConfirmDeleteCurrent(true)}
            onConfirmDelete={handleConfirmDelete}
            onCancelDelete={() => setConfirmDeleteCurrent(false)}
          />

          {/* "你的进度" Section */}
          <ProgressSection
            topics={docTopics}
            teachingRequirements={docTeachingRequirements}
            conciergeRunning={conciergeRunning}
            onInitialize={handleInitializeHub}
            onStartTopic={(topic) =>
              void startOrOpenSession(
                topic.title,
                buildTopicLaunchPrompt(topic, docTeachingRequirements),
              )
            }
          />

          {/* "重点课程" Section */}
          <FocusLessonsSection
            lessons={docFocusLessons}
            onStartLesson={(lesson) => void startOrOpenSession(lesson.title, lesson.prompt)}
          />

          {/* "学习任务" Section right in the red-circled area (below Focus Lessons, above blue-line Divider!) */}
          <ScheduleSection
            notebookTitle={docTitle}
            schedules={schedules}
            form={scheduleForm}
            onTriggerNow={(id) => void triggerStudyScheduleNow(id)}
            onToggle={toggleStudySchedule}
            onDelete={deleteStudySchedule}
          />
        </div>

        {/* Side Column (Desktop Right / Mobile Below): Sessions List + Sources */}
        <aside className="space-y-5">
          {/* Sessions Card (No "+ 新会话" button — sessions are dispatched by 教务处学习管家 or started from topics/lessons!) */}
          <SessionsCard
            notebookId={docId}
            sessions={sessions}
            runningKeys={runningKeys}
            renamingSessionId={renamingSessionId}
            sessionTitleDraft={sessionTitleDraft}
            onDraftChange={setSessionTitleDraft}
            onStartRename={handleStartRename}
            onCancelRename={() => setRenamingSessionId(null)}
            onCommitRename={handleCommitRename}
            onOpenSession={(id) => void openSession(id)}
            onDeleteSession={deleteSession}
          />

          {/* Study Files & Sources Card */}
          <SourcesCard
            sources={sources}
            importing={hubImport.importing}
            onTriggerUpload={hubImport.triggerHubFileUpload}
            onOpenPaste={hubImport.openPasteModal}
            onOpenSource={openMaterialViewer}
            onDeleteSource={deleteNotebookSource}
          />

          {/* Study Concierge ("学习管家") folded sessions list right beneath Study Files */}
          <StudyConciergeCard onSelectSession={scrollToDivider} />
        </aside>
        </div>
        )}

        {/* Dedicated Full-Page Study Concierge View (lifts Hub dashboard out completely; returns to Hub when scrolled to top & clicking Back to Home) */}
        {activeConcierge && (
          <ConciergeThread
              key={activeConcierge.id}
            threadRef={dividerRef}
            concierge={activeConcierge}
            isAtTop={isAtTop}
            conciergeRunning={conciergeRunning}
            copiedId={copiedId}
            onBackHome={handleBackHome}
            onCopy={handleCopyConciergeMessage}
            onSpeak={(text) => void speakText(text)}
          />
        )}
        </div>
        </div>

        {/* The follow chip lives inside the scroll viewport, so it stays glued
            to the bottom of the chat area when the composer changes height. */}
        {showScrollDown && (
          <div className="pointer-events-none absolute bottom-3 left-0 right-0 flex justify-center z-30">
            <button
              type="button"
              onClick={scrollHubToBottom}
              className="pointer-events-auto inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--md-sys-color-surface-container-high)]/95 hover:bg-[var(--md-sys-color-surface-container-highest)] border border-[var(--md-sys-color-outline-variant)] text-xs font-medium text-[var(--md-sys-color-on-surface)] shadow-xl transition animate-fade-in-up"
            >
              <ArrowDown className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />
              <span>{conciergeRunning ? '回到底部继续跟随' : '回到底部'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Bottom composer is a real flex item — talks directly to Study Concierge! */}
      <div className="jj-chat-footer shrink-0 px-3.5 md:px-8 pb-3 pt-1 z-20 bg-[var(--md-sys-color-surface)]">
        <div className="max-w-3xl mx-auto">
          <UnifiedComposer
            key={JSON.stringify([docId, activeConciergeSessionId])}
            value={promptInput}
            onChange={setComposerDraft}
            onSubmit={handleHubPromptSubmit}
            isRunning={conciergeRunning}
            onStop={() => void stopGeneration()}
            placeholder={`联系教务处学习管家：规划《${docTitle}》课程、安排抽查，或布置讲解 / 拍照与文件转笔记任务...`}
          />
        </div>
      </div>

      {/* Source Content Preview Dialog */}
      <SourcePreviewDialog
        source={hubImport.previewSource}
        onClose={() => hubImport.setPreviewSource(null)}
      />

      {/* Add Source Modal (Native Files first + Optional Paste/URL) */}
      <AddSourceDialog sourceImport={hubImport} />
      {dragActive && (
        <FileDropOverlay
          title="松手导入到本笔记本"
          hint="松开鼠标即可把文件上传为本笔记本的学习资料与附件，可用于对话和讲解"
        />
      )}
    </div>
  );
};
