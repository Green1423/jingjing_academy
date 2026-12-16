import type {
  ExamPaper,
  MarkdownNote,
  SessionStageData,
  StageKind,
  StudySession,
} from '@/types/models';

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

function hasSlideContent(stageData: SessionStageData): boolean {
  return stageData.slideDeck.frames.some(
    (frame) =>
      frame.blocks.some((block) => {
        if (block.content.kind !== 'text') return true;
        return !block.content.markdown.includes('等待 AI 分步生成本页内容');
      }),
  );
}

function hasMindmapContent(stageData: SessionStageData): boolean {
  const root = stageData.mindmap?.root;
  if (!root) return false;
  return (
    root.children.length > 0 ||
    Boolean(root.note && root.note !== '核心主题根节点') ||
    Boolean(root.imageUrl)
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
    if ((stageData.cards?.length ?? 0) > 0 || (stageData.inkStrokes?.length ?? 0) > 0) {
      seen.add('canvas');
    }
    if ((stageData.mathBoard?.objects?.length ?? 0) > 0) seen.add('math');
    if (hasMindmapContent(stageData)) seen.add('mindmap');
    if (hasSlideContent(stageData)) seen.add('slide');
    if (stageData.flashcardDeck) seen.add('flashcard');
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
    files.push({
      key: `stage:${stage}`,
      kind: stage,
      stage,
      fileName: `${cleanBase(base.replace(/\.(canvas|mindmap|slides|flashcards)$/i, ''), ARTIFACT_LABELS[stage])}${ext}`,
      label: ARTIFACT_LABELS[stage],
    });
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
