import { MathText } from '@/components/DeferredInlineMath';
import React from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  ChevronDown,
  DraftingCompass,
  FileCheck2,
  FileText,
  FolderOpen,
  GitFork,
  Layers,
  LayoutGrid,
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
    session, examPapers, activeNoteId, stageFileActiveIds,
    switchSessionArtifact,
    switchSessionFile,
    selectSessionNote,
    openCreateModal,
    openExamBank,
  } = useAcademyStore(
    useShallow((state) => ({
      session: state.doc.sessions?.find((item) => item.id === state.activeSessionId),
      examPapers: state.doc.examPapers,
      activeNoteId: state.doc.activeNoteId,
      stageFileActiveIds: state.doc.stageFileActiveIds,
      switchSessionArtifact: state.switchSessionArtifact,
      switchSessionFile: state.switchSessionFile,
      selectSessionNote: state.selectSessionNote,
      openCreateModal: state.openCreateModal,
      openExamBank: state.openExamBank,
    })),
  );

  const files = React.useMemo(
    () => collectSessionArtifacts(session ?? null, examPapers),
    [session, examPapers],
  );
  const [expanded, setExpanded] = React.useState(false);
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
      return session.activeStage === 'note' && activeNoteId === file.noteId;
    }
    if (session.activeStage !== file.stage) return false;
    if (!isStageFileKind(file.stage)) return false;
    const activeFileId =
      stageFileActiveIds?.[file.stage] ?? session.stageData?.stageFileActiveIds?.[file.stage];
    return file.fileId && activeFileId ? file.fileId === activeFileId : true;
  };

  return (
    <div
      data-expanded={expanded}
      className={`jj-file-shelf rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)]/92 overflow-hidden ${
        compact ? 'mt-1.5' : 'mt-2'
      } ${className}`}
      aria-label="本会话文件列表"
    >
      <div className="jj-file-shelf-header flex flex-wrap items-center justify-between gap-1 px-2 py-1.5 border-b border-[var(--md-sys-color-outline-variant)]">
        <span className="inline-flex items-center gap-1.5 text-jj-10 text-[var(--md-sys-color-on-surface-variant)] shrink-0">
          <FolderOpen className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />
          本会话文件
          <span className="px-1.5 rounded-full bg-[var(--md-sys-color-surface-container-high)] text-jj-9-5 tabular-nums">
            {files.length}
          </span>
        </span>
        {files.length > 0 && (
          <button
            type="button"
            aria-label={expanded ? '收起文件列表' : '展开文件列表'}
            aria-expanded={expanded}
            className="jj-shelf-toggle rounded-full p-1 hover:bg-[var(--md-sys-color-surface-container-high)]"
            onClick={() => setExpanded(open => !open)}
          >
            <ChevronDown className={expanded ? 'size-4 rotate-180' : 'size-4'} />
          </button>
        )}
        <button
          type="button"
          data-testid="session-new-file"
          onClick={() => openCreateModal('menu', 'session')}
          className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-jj-10 font-medium text-[var(--md-sys-color-primary)] hover:bg-[var(--md-sys-color-primary-container)]/50 transition-colors"
          title="新建文件：选择类型并填写文件名"
        >
          <Plus className="w-3 h-3" aria-hidden="true" />
          <span>新建文件</span>
        </button>
      </div>

      {files.length > 0 && (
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
                  <MathText text={file.fileName} />
                </span>
                <span className="text-jj-9-5 text-[var(--md-sys-color-on-surface-variant)] shrink-0">
                  {file.label}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
