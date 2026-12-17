import React, { useMemo, useRef, useState } from 'react';
import { ArrowDown } from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import type { ComposerAttachment, StudySession } from '@/types/models';
import { isStepBranchSession } from '@/utils/sessionBranches';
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

/**
 * Gemini-inspired Notebook Entry Hub:
 * - Main column: Notebook header + "添加来源", "你的进度" donut & topic bars,
 *   direct "要求 AI 讲什么内容" composer, and "重点课程" cards.
 * - Side/Bottom column: Per-notebook "学习会话" list (each session starts clean and
 *   lets AI launch only the needed single teaching stage during conversation).
 */
export const NotebookHubView: React.FC = () => {
  const {
    doc,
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
    runningTurns,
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
  } = useAcademyStore();

  const promptInput = composerDraft;
  const [renamingSessionId, setRenamingSessionId] = useState<string | null>(null);
  const [sessionTitleDraft, setSessionTitleDraft] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDeleteCurrent, setConfirmDeleteCurrent] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const dragDepthRef = useRef(0);
  const startOrOpenSession = async (title: string, prompt: string) => {
    const normalize = (value: string) => value.toLowerCase().replace(/\s+/g, '');
    const wanted = normalize(title);
    const existing =
      wanted.length >= 2
        ? (doc.sessions ?? []).filter((session) => !isStepBranchSession(session)).find((session) => {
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
  const scheduleForm = useStudyScheduleForm(doc.title, addStudySchedule);

  const activeConcierge = useMemo(() => {
    const list = doc.conciergeSessions ?? [];
    if (!doc.activeConciergeSessionId) return null;
    return list.find((c) => c.id === doc.activeConciergeSessionId) ?? null;
  }, [doc.conciergeSessions, doc.activeConciergeSessionId]);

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
      `【初始化笔记本首页】笔记本：《${doc.title}》。请调用 notebook_update_overview 为首页规划并写入结构清晰的「学习进度模块」与「重点课程」。`,
      {
        openInHub: true,
        userDisplayText: `【初始化笔记本】为《${doc.title}》规划首页进度模块与重点课程`,
        toastOnDone: '系统学习管家已完成首页内容初始化 ✓',
      },
    );
  };

  const handleBackHome = () => {
    startNewConciergeSession();
    if (hubScrollRef.current) hubScrollRef.current.scrollTop = 0;
  };

  const handleCopyConciergeMessage = (messageId: string, text: string) => {
    void navigator.clipboard?.writeText(text);
    setCopiedId(messageId);
    window.setTimeout(() => setCopiedId((c) => (c === messageId ? null : c)), 1500);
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
    void deleteNotebook(doc.id);
  };

  // Step follow-up forks are private alternatives, not entries in the lesson list.
  const sessions = (doc.sessions ?? []).filter((session) => !isStepBranchSession(session));
  const sources = doc.sources ?? [];
  const schedules = doc.schedules ?? [];
  const isFileDrag = (event: React.DragEvent) =>
    Array.from(event.dataTransfer.types ?? []).includes('Files');
  const handleDragEnter = (event: React.DragEvent) => {
    if (!isFileDrag(event) || hubImport.importing) return;
    event.preventDefault();
    dragDepthRef.current += 1;
    setDragActive(true);
  };
  const handleDragOver = (event: React.DragEvent) => {
    if (!isFileDrag(event) || hubImport.importing) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  };
  const handleDragLeave = (event: React.DragEvent) => {
    if (!isFileDrag(event) || hubImport.importing) return;
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDragActive(false);
  };
  const handleFileDrop = (event: React.DragEvent) => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    dragDepthRef.current = 0;
    setDragActive(false);
    if (hubImport.importing) return;
    const files = Array.from(event.dataTransfer.files ?? []);
    if (files.length > 0) void hubImport.handleHubFilesSelected(files);
  };

  return (
    <div
      className="w-full h-full flex flex-col overflow-hidden bg-[var(--md-sys-color-surface)] relative"
      data-testid="notebook-hub-view"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleFileDrop}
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
          className="h-full overflow-y-auto scroll-smooth"
        >
        <div className="max-w-6xl mx-auto px-4 pt-5 pb-8 md:px-8 md:pt-7 md:pb-10 space-y-6 animate-fade-in-up">
        {!activeConcierge && (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_330px] gap-6 md:gap-8">
          {/* Main Column: Header + Progress Card + Focus Lessons */}
          <div className="min-w-0 space-y-6">
          {/* Notebook Header (matches screenshot) */}
          <HubHeader
            title={doc.title}
            sourceCount={sources.length}
            importing={hubImport.importing}
            confirmDelete={confirmDeleteCurrent}
            onCreateNew={() => openCreateModal('menu')}
            onTriggerUpload={hubImport.triggerHubFileUpload}
            onOpenPaste={hubImport.openPasteModal}
            onExport={() => void exportNotebook(doc.id)}
            onRequestDelete={() => setConfirmDeleteCurrent(true)}
            onConfirmDelete={handleConfirmDelete}
            onCancelDelete={() => setConfirmDeleteCurrent(false)}
          />

          {/* "你的进度" Section */}
          <ProgressSection
            topics={doc.topics}
            conciergeRunning={conciergeRunning}
            onInitialize={handleInitializeHub}
            onStartTopic={(title) =>
              void startOrOpenSession(
                title,
                `请带我学习「${title}」，先了解我的掌握情况，再按需拉起最合适的讲解板块一步步讲清楚。`,
              )
            }
          />

          {/* "重点课程" Section */}
          <FocusLessonsSection
            lessons={doc.focusLessons}
            onStartLesson={(lesson) => void startOrOpenSession(lesson.title, lesson.prompt)}
          />

          {/* "学习任务" Section right in the red-circled area (below Focus Lessons, above blue-line Divider!) */}
          <ScheduleSection
            notebookTitle={doc.title}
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
            notebookId={doc.id}
            sessions={sessions}
            runningTurns={runningTurns}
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
              className="pointer-events-auto inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--md-sys-color-surface-container-high)]/95 hover:bg-[var(--md-sys-color-surface-container-highest)] border border-[var(--md-sys-color-outline-variant)] text-xs font-medium text-[var(--md-sys-color-on-surface)] shadow-xl backdrop-blur-md transition-all animate-fade-in-up"
            >
              <ArrowDown className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />
              <span>{conciergeRunning ? '回到底部继续跟随' : '回到底部'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Bottom composer is a real flex item — talks directly to Study Concierge! */}
      <div className="shrink-0 px-3.5 md:px-8 pb-3 pt-1 z-20 bg-[var(--md-sys-color-surface)]">
        <div className="max-w-3xl mx-auto">
          <UnifiedComposer
            value={promptInput}
            onChange={setComposerDraft}
            onSubmit={handleHubPromptSubmit}
            isRunning={conciergeRunning}
            onStop={() => void stopGeneration()}
            placeholder={`联系教务处学习管家：规划《${doc.title}》课程、安排抽查，或布置讲解 / 拍照与文件转笔记任务...`}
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
