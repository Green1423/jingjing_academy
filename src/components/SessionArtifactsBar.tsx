import React from 'react';
import {
  FileCheck2,
  GitFork,
  Layers,
  LayoutGrid,
  Plus,
  Presentation,
} from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import {
  collectSessionArtifacts,
  type ArtifactStage,
} from '@/utils/sessionArtifacts';

const STAGE_ICON: Record<ArtifactStage, React.ReactNode> = {
  canvas: <LayoutGrid className="w-3.5 h-3.5" />,
  mindmap: <GitFork className="w-3.5 h-3.5" />,
  slide: <Presentation className="w-3.5 h-3.5" />,
  flashcard: <Layers className="w-3.5 h-3.5" />,
};

interface SessionArtifactsBarProps {
  compact?: boolean;
  className?: string;
}

/**
 * Sits directly under a session composer and lists every presentation file
 * that belongs to the current session: canvas, mind map, slide deck, cards.
 * Selecting one switches the stage; the trailing buttons create a new blank
 * canvas or mind map session (the old duplicate "sketch" entry was removed).
 */
export const SessionArtifactsBar: React.FC<SessionArtifactsBarProps> = ({
  compact = false,
  className = '',
}) => {
  const {
    doc,
    activeSessionId,
    switchSessionArtifact,
    openCreateModal,
    openExamBank,
  } = useAcademyStore();

  const session = (doc.sessions ?? []).find((item) => item.id === activeSessionId) ?? null;
  if (!session) return null;
  const artifacts = collectSessionArtifacts(session);
  const papers = (doc.examPapers ?? []).filter((paper) => paper.sourceSessionId === session.id);

  return (
    <div
      className={`flex flex-wrap items-center gap-1.5 ${
        compact ? 'px-1 pt-1.5' : 'px-1.5 pt-2'
      } ${className}`}
      aria-label="本会话的展示文件"
    >
      <span className={`text-[var(--md-sys-color-on-surface-variant)] shrink-0 ${compact ? 'text-jj-9-5' : 'text-jj-10-5'}`}>
        本会话
      </span>
      {artifacts.map((artifact) => {
        const active = session.activeStage === artifact.stage;
        return (
          <button
            key={artifact.stage}
            type="button"
            onClick={() => switchSessionArtifact(artifact.stage)}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-full border text-jj-10-5 transition-colors ${
              active
                ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] border-[var(--md-sys-color-primary)]/45 font-medium'
                : 'bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)] border-[var(--md-sys-color-outline-variant)] hover:text-[var(--md-sys-color-on-surface)]'
            }`}
            title={`切换到本会话的${artifact.label}`}
          >
            {STAGE_ICON[artifact.stage]}
            <span>{artifact.label}</span>
          </button>
        );
      })}
      {papers.length > 0 && (
        <button
          type="button"
          onClick={() => openExamBank(papers[0].id)}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-full border text-jj-10-5 bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)] border-[var(--md-sys-color-outline-variant)] hover:text-[var(--md-sys-color-on-surface)] transition-colors"
          title="打开本会话生成的试卷（试题集）"
        >
          <FileCheck2 className="w-3.5 h-3.5" />
          <span>试卷 {papers.length}</span>
        </button>
      )}
      <span className="flex-1" />
      <button
        type="button"
        onClick={() => openCreateModal('canvas')}
        className="inline-flex items-center gap-0.5 px-2 py-1 rounded-full text-jj-10-5 text-[var(--md-sys-color-primary)] hover:bg-[var(--md-sys-color-primary-container)]/40 transition-colors"
        title="新建空白画布会话"
      >
        <Plus className="w-3 h-3" />
        <span>画布</span>
      </button>
      <button
        type="button"
        onClick={() => openCreateModal('mindmap')}
        className="inline-flex items-center gap-0.5 px-2 py-1 rounded-full text-jj-10-5 text-[var(--md-sys-color-primary)] hover:bg-[var(--md-sys-color-primary-container)]/40 transition-colors"
        title="新建空白思维导图会话"
      >
        <Plus className="w-3 h-3" />
        <span>导图</span>
      </button>
    </div>
  );
};
