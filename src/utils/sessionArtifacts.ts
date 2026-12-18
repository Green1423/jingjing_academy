import type {
  ExamPaper,
  MarkdownNote,
  StageFileKind,
  StudySession,
} from '@/types/models';
import {
  STAGE_FILE_KINDS,
  STAGE_FILE_META,
  stageFileDefaultName,
  stageKindPresent,
} from '@/utils/stageFiles';
import { ensureMarkdownExtension, sanitizeFileBaseName } from '@/utils/fileName';

export type ArtifactStage = 'canvas' | 'math' | 'mindmap' | 'slide' | 'flashcard' | 'note';
export type SessionArtifactKind = ArtifactStage | 'exam';

export interface SessionArtifactDescriptor {
  /** Stable React key (note/paper ids included so multiple files stay distinct). */
  key: string;
  kind: SessionArtifactKind;
  /** Only for stage-backed files (not for exam papers). */
  stage?: ArtifactStage;
  noteId?: string | null;
  paperId?: string | null;
  /** Stable id of a stage-backed file (active or archived sibling). */
  fileId?: string | null;
  fileName: string;
  label: string;
}

const ARTIFACT_ORDER: StageFileKind[] = ['canvas', 'math', 'mindmap', 'slide', 'flashcard'];
const ARTIFACT_LABELS: Record<SessionArtifactKind, string> = {
  canvas: STAGE_FILE_META.canvas.label,
  math: STAGE_FILE_META.math.label,
  mindmap: STAGE_FILE_META.mindmap.label,
  slide: STAGE_FILE_META.slide.label,
  flashcard: STAGE_FILE_META.flashcard.label,
  note: 'Markdown 笔记',
  exam: '试卷',
};

function cleanBase(raw: string, fallback: string): string {
  return sanitizeFileBaseName(raw, { fallback, maxLength: 120 });
}

function ensureMdName(note: MarkdownNote, index: number): string {
  const raw = cleanBase(note.fileName, `笔记 ${index + 1}.md`);
  return ensureMarkdownExtension(raw);
}

/**
 * Lists session files like a tiny file manager. Stage-shaped files come from
 * the existing stageData + launch/active history; Markdown notes are actual
 * per-session files. Imported papers also show up here.
 */
export function collectSessionArtifacts(
  session: Pick<StudySession, 'id' | 'messages' | 'activeStage' | 'stageData' | 'title'> | null | undefined,
  examPapers?: ExamPaper[] | null,
): SessionArtifactDescriptor[] {
  if (!session) return [];
  const seen = new Set<StageFileKind>();
  const stageData = session.stageData;
  if (stageData) {
    for (const kind of STAGE_FILE_KINDS) {
      if (stageKindPresent(session, kind)) seen.add(kind);
    }
  }

  const files: SessionArtifactDescriptor[] = [];
  for (const stage of ARTIFACT_ORDER) {
    if (!seen.has(stage)) continue;
    const activeFileId = stageData?.stageFileActiveIds?.[stage] ?? null;
    const defaultName = stageData
      ? stageFileDefaultName(session.title, stageData, stage)
      : `${ARTIFACT_LABELS[stage]}${STAGE_FILE_META[stage].ext}`;
    files.push({
      key: `stage:${stage}`,
      kind: stage,
      stage,
      fileId: activeFileId,
      fileName: stageData?.stageFileActiveNames?.[stage] ?? defaultName,
      label: ARTIFACT_LABELS[stage],
    });
    for (const archived of stageData?.stageFiles ?? []) {
      if (archived.kind !== stage) continue;
      files.push({
        key: `stage-file:${archived.id}`,
        kind: archived.kind,
        stage: archived.kind,
        fileId: archived.id,
        fileName: archived.fileName || `${ARTIFACT_LABELS[stage]}${STAGE_FILE_META[stage].ext}`,
        label: ARTIFACT_LABELS[stage],
      });
    }
  }

  const notes = (stageData?.notes ?? []).filter(Boolean);
  notes.forEach((note, idx) => {
    files.push({
      key: `note:${note.id}`,
      kind: 'note',
      stage: 'note',
      noteId: note.id,
      fileName: ensureMdName(note, idx),
      label: ARTIFACT_LABELS.note,
    });
  });

  for (const paper of examPapers ?? []) {
    if (paper.sourceSessionId !== session.id) continue;
    files.push({
      key: `exam:${paper.id}`,
      kind: 'exam',
      paperId: paper.id,
      fileName: `${cleanBase(paper.title, '试卷')}.exam.json`,
      label: ARTIFACT_LABELS.exam,
    });
  }
  return files;
}

export function stageToTeachingMode(
  stage: ArtifactStage,
): 'canvas-step' | 'math-step' | 'mindmap-step' | 'slide-step' | 'flashcard-mode' | 'general-chat' {
  switch (stage) {
    case 'mindmap':
      return 'mindmap-step';
    case 'math':
      return 'math-step';
    case 'slide':
      return 'slide-step';
    case 'flashcard':
      return 'flashcard-mode';
    case 'note':
      return 'general-chat';
    default:
      return 'canvas-step';
  }
}
