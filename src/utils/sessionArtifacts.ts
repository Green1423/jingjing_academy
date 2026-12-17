import type {
  ExamPaper,
  MarkdownNote,
  StageKind,
  StudySession,
} from '@/types/models';
import { isStageFileKind, stageKindPresent } from '@/utils/stageFiles';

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

const ARTIFACT_ORDER: ArtifactStage[] = ['canvas', 'math', 'mindmap', 'slide', 'flashcard'];
const ARTIFACT_LABELS: Record<SessionArtifactKind, string> = {
  canvas: '画布',
  math: '数学画板',
  mindmap: '思维导图',
  slide: '幻灯片',
  flashcard: '知识小卡',
  note: 'Markdown 笔记',
  exam: '试卷',
};

export function isArtifactStage(stage: StageKind | null | undefined): stage is ArtifactStage {
  return (
    stage === 'canvas' ||
    stage === 'math' ||
    stage === 'mindmap' ||
    stage === 'slide' ||
    stage === 'flashcard' ||
    stage === 'note'
  );
}

function cleanBase(raw: string, fallback: string): string {
  const trimmed = (raw ?? '').trim() || fallback;
  return trimmed.replace(/[\\/:*?"<>|\r\n]+/g, '_').slice(0, 120);
}

function ensureMdName(note: MarkdownNote, index: number): string {
  const raw = cleanBase(note.fileName, `笔记 ${index + 1}.md`);
  return /\.md$/i.test(raw) ? raw : `${raw}.md`;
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
  const seen = new Set<ArtifactStage>();
  for (const message of session.messages ?? []) {
    if (isArtifactStage(message.launchedStage) && message.launchedStage !== 'note') {
      seen.add(message.launchedStage);
    }
  }
  if (isArtifactStage(session.activeStage) && session.activeStage !== 'note') {
    seen.add(session.activeStage);
  }

  const stageData = session.stageData;
  if (stageData) {
    for (const kind of ['canvas', 'math', 'mindmap', 'slide', 'flashcard'] as const) {
      if (stageKindPresent(session, kind)) seen.add(kind);
    }
  }

  const files: SessionArtifactDescriptor[] = [];
  for (const stage of ARTIFACT_ORDER) {
    if (!seen.has(stage)) continue;
    let base = session.title;
    let ext = '.canvas';
    if (stage === 'math') {
      base = stageData?.mathBoard?.title || session.title;
      ext = '.mathboard';
    } else if (stage === 'mindmap') {
      base = stageData?.mindmap?.title || session.title;
      ext = '.mindmap';
    } else if (stage === 'slide') {
      base = stageData?.slideDeck?.title || session.title;
      ext = '.slides';
    } else if (stage === 'flashcard') {
      base = stageData?.flashcardDeck?.title || session.title;
      ext = '.flashcards';
    }
    const stageFileField = isStageFileKind(stage) ? stage : null;
    const activeFileId = stageFileField ? stageData?.stageFileActiveIds?.[stageFileField] ?? null : null;
    const activeFileName = stageFileField
      ? stageData?.stageFileActiveNames?.[stageFileField] ?? null
      : null;
    files.push({
      key: `stage:${stage}`,
      kind: stage,
      stage,
      fileId: activeFileId,
      fileName:
        activeFileName ??
        `${cleanBase(base.replace(/\.(canvas|mindmap|slides|flashcards)$/i, ''), ARTIFACT_LABELS[stage])}${ext}`,
      label: ARTIFACT_LABELS[stage],
    });
    for (const archived of stageData?.stageFiles ?? []) {
      if (archived.kind !== stage) continue;
      files.push({
        key: `stage-file:${archived.id}`,
        kind: archived.kind,
        stage: archived.kind,
        fileId: archived.id,
        fileName: archived.fileName || `${ARTIFACT_LABELS[stage]}${ext}`,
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
