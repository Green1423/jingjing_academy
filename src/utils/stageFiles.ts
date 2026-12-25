import type {
  CanvasDocument,
  SessionStageData,
  StageFileActiveIds,
  StageFileKind,
  StageFileSnapshot,
  StepHistories,
  StepSnapshot,
  StudySession,
} from '@/types/models';
import { createEmptyMathBoard } from '@/utils/mathboard/spec';
import { sanitizeFileBaseName } from '@/utils/fileName';

export const STAGE_FILE_KINDS: readonly StageFileKind[] = [
  'canvas',
  'mindmap',
  'math',
  'slide',
  'flashcard',
];

export const STAGE_FILE_META: Record<StageFileKind, { label: string; ext: string }> = {
  canvas: { label: '画布', ext: '.canvas' },
  mindmap: { label: '思维导图', ext: '.mindmap' },
  math: { label: '数学画板', ext: '.mathboard' },
  slide: { label: '幻灯片', ext: '.slides' },
  flashcard: { label: '知识小卡', ext: '.flashcards' },
};

export function isStageFileKind(value: unknown): value is StageFileKind {
  return typeof value === 'string' && (STAGE_FILE_KINDS as readonly string[]).includes(value);
}

function hasSlideContent(stageData: SessionStageData): boolean {
  return stageData.slideDeck.frames.some((frame) =>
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

/** Keep this identical to the artifact derivation rules in sessionArtifacts.ts. */
export function stageKindPresent(
  session: Pick<StudySession, 'activeStage' | 'messages' | 'stageData'>,
  kind: StageFileKind,
): boolean {
  if (session.activeStage === kind) return true;
  if ((session.messages ?? []).some((message) => message.launchedStage === kind)) return true;
  const stageData = session.stageData;
  if (!stageData) return false;
  switch (kind) {
    case 'canvas':
      return (stageData.cards?.length ?? 0) > 0 || (stageData.inkStrokes?.length ?? 0) > 0;
    case 'math':
      return Boolean(stageData.mathBoard?.objects?.length ||
        stageData.mathBoard?.scene3d?.objects?.length ||
        stageData.mathBoard?.complexPlane?.objects?.length);
    case 'mindmap':
      return hasMindmapContent(stageData);
    case 'slide':
      return hasSlideContent(stageData);
    case 'flashcard':
      return Boolean(stageData.flashcardDeck);
  }
}

function cleanStageFileName(raw: string, fallback: string): string {
  return sanitizeFileBaseName(raw, { fallback, maxLength: 120 });
}

export function stageFileDefaultName(
  sessionTitle: string,
  data: Pick<SessionStageData, 'mindmap' | 'mathBoard' | 'slideDeck' | 'flashcardDeck'>,
  kind: StageFileKind,
): string {
  const meta = STAGE_FILE_META[kind];
  let base = sessionTitle || meta.label;
  if (kind === 'math') base = data.mathBoard?.title || sessionTitle || meta.label;
  else if (kind === 'mindmap') base = data.mindmap?.title || sessionTitle || meta.label;
  else if (kind === 'slide') base = data.slideDeck?.title || sessionTitle || meta.label;
  else if (kind === 'flashcard') base = data.flashcardDeck?.title || sessionTitle || meta.label;
  const stripped = base.replace(/(\.canvas|\.mindmap|\.slides|\.flashcards|\.mathboard)$/i, '');
  return `${cleanStageFileName(stripped, meta.label)}${meta.ext}`;
}

/** Turn a filename explicitly entered by the learner into a safe stage filename. */
export function stageFileNameFromInput(raw: string, kind: StageFileKind): string {
  const meta = STAGE_FILE_META[kind];
  const stripped = raw.trim().replace(/(\.canvas|\.mindmap|\.slides|\.flashcards|\.mathboard)$/i, '');
  return `${cleanStageFileName(stripped, meta.label)}${meta.ext}`;
}

export function uniqueStageFileName(preferred: string, existing: Iterable<string>): string {
  const taken = new Set(existing);
  if (!taken.has(preferred)) return preferred;
  const ext = preferred.match(/(\.[^.]+)$/)?.[1] ?? '';
  const stem = ext ? preferred.slice(0, -ext.length) : preferred;
  for (let index = 2; index < 10000; index += 1) {
    const candidate = `${stem} (${index})${ext}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${stem} (${Date.now().toString(36)})${ext}`;
}

/**
 * One-time migration for docs made before same-type multi-file support. The
 * legacy active file of every present kind gets a stable id/name; archived
 * sibling files are validated and de-duplicated. This is idempotent.
 */
export function ensureStageFileRegistry(session: StudySession): StudySession {
  const stageData = session.stageData;
  if (!stageData) return session;
  const ids: StageFileActiveIds = { ...(stageData.stageFileActiveIds ?? {}) };
  const names: Partial<Record<StageFileKind, string>> = { ...(stageData.stageFileActiveNames ?? {}) };
  let changed = false;
  for (const kind of STAGE_FILE_KINDS) {
    if (stageKindPresent(session, kind)) {
      if (!ids[kind]) {
        ids[kind] = `sf-${session.id}-${kind}-primary`;
        changed = true;
      }
      if (!names[kind]) {
        names[kind] = stageFileDefaultName(session.title, stageData, kind);
        changed = true;
      }
    } else {
      if (ids[kind]) {
        delete ids[kind];
        changed = true;
      }
      if (names[kind]) {
        delete names[kind];
        changed = true;
      }
    }
  }
  const fileIds = new Set(Object.values(ids).filter((value): value is string => Boolean(value)));
  const seenArchiveIds = new Set<string>();
  const archive: StageFileSnapshot[] = [];
  for (const raw of stageData.stageFiles ?? []) {
    if (!raw || !isStageFileKind(raw.kind) || !raw.id) continue;
    if (seenArchiveIds.has(raw.id) || fileIds.has(raw.id)) continue;
    seenArchiveIds.add(raw.id);
    archive.push(raw);
  }
  if (archive.length !== (stageData.stageFiles ?? []).length) changed = true;
  if (!changed) return session;
  return {
    ...session,
    stageData: {
      ...stageData,
      stageFiles: archive,
      stageFileActiveIds: ids,
      stageFileActiveNames: names,
    },
  };
}

/** Snapshot the current per-kind active file (top-level fields) into a portable archive record. */
export function buildStageFileSnapshot(
  doc: CanvasDocument,
  sessionTitle: string,
  kind: StageFileKind,
  id: string,
  steps: StepSnapshot[],
  fileName?: string,
): StageFileSnapshot {
  const now = new Date().toISOString();
  const snapshot: StageFileSnapshot = {
    id,
    kind,
    fileName:
      fileName ||
      doc.stageFileActiveNames?.[kind] ||
      stageFileDefaultName(sessionTitle, doc, kind),
    updatedAt: now,
    steps: [...steps],
  };
  if (kind === 'canvas') {
    snapshot.cards = [...(doc.cards ?? [])];
    snapshot.edges = [...(doc.edges ?? [])];
    snapshot.pinTags = [...(doc.pinTags ?? [])];
    snapshot.inkStrokes = [...(doc.inkStrokes ?? [])];
  } else if (kind === 'mindmap') {
    snapshot.mindmap = doc.mindmap;
    snapshot.pinTags = [...(doc.pinTags ?? [])];
  } else if (kind === 'math') {
    snapshot.mathBoard = doc.mathBoard ?? null;
  } else if (kind === 'slide') {
    snapshot.slideDeck = doc.slideDeck;
    snapshot.pinTags = [...(doc.pinTags ?? [])];
  } else {
    snapshot.flashcardDeck = doc.flashcardDeck ?? null;
  }
  return snapshot;
}

/** Restore an archived file's payload + its own Step list into top-level stage fields. */
export function loadStageFileIntoDoc(
  doc: CanvasDocument,
  snapshot: StageFileSnapshot,
): CanvasDocument {
  const next: CanvasDocument = { ...doc, steps: [...(snapshot.steps ?? [])] };
  if (snapshot.kind === 'canvas') {
    next.cards = [...(snapshot.cards ?? [])];
    next.edges = [...(snapshot.edges ?? [])];
    next.pinTags = [...(snapshot.pinTags ?? [])];
    next.inkStrokes = [...(snapshot.inkStrokes ?? [])];
  } else if (snapshot.kind === 'mindmap') {
    if (snapshot.mindmap) next.mindmap = snapshot.mindmap;
    next.pinTags = [...(snapshot.pinTags ?? [])];
  } else if (snapshot.kind === 'math') {
    if (snapshot.mathBoard) next.mathBoard = snapshot.mathBoard;
  } else if (snapshot.kind === 'slide') {
    if (snapshot.slideDeck) next.slideDeck = snapshot.slideDeck;
    next.pinTags = [...(snapshot.pinTags ?? [])];
  } else if (snapshot.flashcardDeck !== undefined) {
    next.flashcardDeck = snapshot.flashcardDeck;
  }
  return next;
}

export function blankSlideDeck(id: string, title: string): SessionStageData['slideDeck'] {
  return { id: 'sl-' + id, title, frames: [{ id: 'frame-' + id, title, blocks: [] }] };
}

export function buildBlankStageFileSnapshot(
  sessionId: string,
  title: string,
  kind: StageFileKind,
  id: string,
  fileName: string,
): StageFileSnapshot | null {
  const now = new Date().toISOString();
  const snapshot: StageFileSnapshot = {
    id,
    kind,
    fileName,
    updatedAt: now,
    steps: [],
  };
  if (kind === 'canvas') {
    snapshot.cards = [
      {
        id: `card-${id}`,
        kind: 'note',
        title,
        x: 120,
        y: 100,
        width: 400,
        height: 200,
        markdown:
          '双击编辑 **Markdown** 与 $LaTeX$ 公式，或使用顶部工具栏添加**文本 / 图片**，以及**圆珠笔 / 荧光笔 / 直尺 / 形状**自由书写与批注。',
        digestion: 'internalized',
        revealed: true,
        lockedPreview: false,
      },
    ];
    snapshot.edges = [];
    snapshot.pinTags = [];
    snapshot.inkStrokes = [];
  } else if (kind === 'mindmap') {
    snapshot.pinTags = [];
    snapshot.mindmap = {
      id: `mm-${sessionId}-${id}`,
      title,
      root: {
        id: 'mm-root',
        text: title,
        note: '核心主题根节点',
        mastery: 'ai-draft',
        collapsed: false,
        children: [],
      },
    };
  } else if (kind === 'math') {
    snapshot.mathBoard = createEmptyMathBoard(title);
  } else if (kind === 'slide') {
    snapshot.slideDeck = blankSlideDeck(id, title);
  } else {
    return null;
  }
  return snapshot;
}

/** Drop all Step archives for one kind (used when a brand-new file is chosen). */
export function withoutStageSteps(histories: StepHistories | null | undefined, kind: StageFileKind): StepHistories {
  const next: StepHistories = { ...(histories ?? {}) };
  delete next[kind];
  return next;
}
