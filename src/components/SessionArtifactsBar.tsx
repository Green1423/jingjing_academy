import React from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  DraftingCompass,
  FileCheck2,
  FileText,
  FolderOpen,
  GitFork,
  Layers,
  LayoutGrid,
  NotebookPen,
  Plus,
  Presentation,
} from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import {
  collectSessionArtifacts,
  type SessionArtifactDescriptor,
  type SessionArtifactKind,
} from '@/utils/sessionArtifacts';
import { isStageFileKind } from '@/utils/stageFiles';

const ARTIFACT_ICON: Record<SessionArtifactKind, React.ReactNode> = {
  canvas: <LayoutGrid className="w-3.5 h-3.5" />,
  math: <DraftingCompass className="w-3.5 h-3.5" />,
  mindmap: <GitFork className="w-3.5 h-3.5" />,
  slide: <Presentation className="w-3.5 h-3.5" />,
  flashcard: <Layers className="w-3.5 h-3.5" />,
  note: <FileText className="w-3.5 h-3.5" />,
  exam: <FileCheck2 className="w-3.5 h-3.5" />,
};

interface SessionArtifactsBarProps {
  compact?: boolean;
  className?: string;
}

/**
 * File-manager-style session shelf under the composer. Every row is a real
 * session file with its own filename (Markdown notes are multi-file, canvas /
 * mindmap / slide / flashcard use their live stage data, papers route to the
 * exam bank).
 */
export const SessionArtifactsBar: React.FC<SessionArtifactsBarProps> = ({
  compact = false,
  className = '',
}) => {
  const {
    doc,
    activeSessionId,
    switchSessionArtifact,
    switchSessionFile,
    selectSessionNote,
    openCreateModal,
    openExamBank,
  } = useAcademyStore(
    useShallow((state) => ({
      doc: state.doc,
      activeSessionId: state.activeSessionId,
      switchSessionArtifact: state.switchSessionArtifact,
      switchSessionFile: state.switchSessionFile,
      selectSessionNote: state.selectSessionNote,
      openCreateModal: state.openCreateModal,
      openExamBank: state.openExamBank,
    })),
  );

  const session = (doc.sessions ?? []).find((item) => item.id === activeSessionId) ?? null;
  const files = React.useMemo(
    () => collectSessionArtifacts(session, doc.examPapers),
    [session, doc.examPapers],
  );
  if (!session) return null;

  const openFile = (file: SessionArtifactDescriptor) => {
    if (file.kind === 'exam') {
      if (file.paperId) openExamBank(file.paperId);
      return;
    }
    if (file.kind === 'note') {
      if (file.noteId) selectSessionNote(file.noteId);
      switchSessionArtifact('note');
      return;
    }
    if (file.stage && file.fileId) switchSessionFile(file.fileId);
    else if (file.stage) switchSessionArtifact(file.stage);
  };

  const isActive = (file: SessionArtifactDescriptor) => {
    if (file.kind === 'exam') return false;
    if (file.kind === 'note') {
      return session.activeStage === 'note' && doc.activeNoteId === file.noteId;
    }
    if (session.activeStage !== file.stage) return false;
    if (!isStageFileKind(file.stage)) return false;
    const activeFileId =
      doc.stageFileActiveIds?.[file.stage] ?? session.stageData?.stageFileActiveIds?.[file.stage];
    return file.fileId && activeFileId ? file.fileId === activeFileId : true;
  };

  return (
    <div
      className={`rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)]/92 overflow-hidden ${
        compact ? 'mt-1.5' : 'mt-2'
      } ${className}`}
      aria-label="本会话文件列表"
    >
      <div className="flex flex-wrap items-center justify-between gap-1 px-2 py-1.5 border-b border-[var(--md-sys-color-outline-variant)]">
        <span className="inline-flex items-center gap-1.5 text-jj-10 text-[var(--md-sys-color-on-surface-variant)] shrink-0">
          <FolderOpen className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />
          本会话文件
          <span className="px-1.5 rounded-full bg-[var(--md-sys-color-surface-container-high)] text-jj-9-5 tabular-nums">
            {files.length}
          </span>
        </span>
        <span className="flex flex-wrap items-center justify-end gap-0.5">
          <button
            type="button"
            data-testid="session-new-note"
            onClick={() => openCreateModal('note', 'session')}
            className="inline-flex items-center gap-0.5 px-1.5 py-1 rounded-md text-jj-10 text-[var(--md-sys-color-primary)] hover:bg-[var(--md-sys-color-primary-container)]/50 transition-colors"
            title="在当前会话新建一个 Markdown 笔记文件"
          >
            <Plus className="w-3 h-3" />
            <NotebookPen className="w-3 h-3" />
            <span>笔记</span>
          </button>
          <button
            type="button"
            data-testid="session-new-canvas"
            onClick={() => openCreateModal('canvas', 'session')}
            className="inline-flex items-center gap-0.5 px-1.5 py-1 rounded-md text-jj-10 text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)] transition-colors"
            title="在本会话新建画布文件"
          >
            <Plus className="w-3 h-3" />
            <LayoutGrid className="w-3 h-3" />
            <span>画布</span>
          </button>
          <button
            type="button"
            data-testid="session-new-math"
            onClick={() => openCreateModal('math', 'session')}
            className="inline-flex items-center gap-0.5 px-1.5 py-1 rounded-md text-jj-10 text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)] transition-colors"
            title="在本会话新建数学画板文件"
          >
            <Plus className="w-3 h-3" />
            <DraftingCompass className="w-3 h-3" />
            <span>画板</span>
          </button>
          <button
            type="button"
            data-testid="session-new-mindmap"
            onClick={() => openCreateModal('mindmap', 'session')}
            className="inline-flex items-center gap-0.5 px-1.5 py-1 rounded-md text-jj-10 text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)] transition-colors"
            title="在本会话新建思维导图文件"
          >
            <Plus className="w-3 h-3" />
            <GitFork className="w-3 h-3" />
            <span>导图</span>
          </button>
        </span>
      </div>

      {files.length > 0 ? (
        <div
          className={`ui-stagger overflow-y-auto divide-y divide-[var(--md-sys-color-outline-variant)]/70 ${
            compact ? 'max-h-28' : 'max-h-44'
          }`}
        >
          {files.map((file) => {
            const active = isActive(file);
            return (
              <button
                key={file.key}
                type="button"
                data-ctx-session-file-key={file.key}
                data-ctx-session-file-kind={file.kind}
                data-ctx-session-file-label={file.label}
                data-ctx-session-file-name={file.fileName}
                data-ctx-session-file-stage={file.stage ?? ''}
                data-ctx-session-file-id={file.fileId ?? ''}
                data-ctx-session-file-note-id={file.noteId ?? ''}
                data-ctx-session-file-paper-id={file.paperId ?? ''}
                onClick={() => openFile(file)}
                title={`打开 ${file.fileName}`}
                aria-current={active ? 'true' : undefined}
                className={`ui-file-row w-full flex items-center gap-2 px-2 py-1.5 text-left ${
                  active
                    ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
                    : 'text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container-high)]'
                }`}
              >
                <span
                  className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${
                    active ? 'ui-motion-pop ' : ''
                  }${
                    active
                      ? 'bg-[var(--md-sys-color-primary)]/20 text-[var(--md-sys-color-primary)]'
                      : 'bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)]'
                  }`}
                >
                  {ARTIFACT_ICON[file.kind]}
                </span>
                <span className="flex-1 min-w-0 truncate text-jj-11 font-medium" title={file.fileName}>
                  {file.fileName}
                </span>
                <span className="text-jj-9-5 text-[var(--md-sys-color-on-surface-variant)] shrink-0">
                  {file.label}
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="px-2 py-2 text-jj-10 text-[var(--md-sys-color-on-surface-variant)]">
          暂无文件 · 可在上方新建 Markdown 笔记
        </div>
      )}
    </div>
  );
};
