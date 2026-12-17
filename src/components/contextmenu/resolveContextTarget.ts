import type { CanvasDocument, MindmapNode, NotebookMeta, StageKind } from '@/types/models';
import type { ContextTarget, ContextViewMode, SessionFileKind } from './types';

export interface ContextTargetData {
  selectedText: string;
  cardId: string | null;
  canvasEdgeId: string | null;
  mindmapNodeId: string | null;
  slideBlockId: string | null;
  slideFrameIdxRaw: string | undefined;
  sourceId: string | null;
  sessionId: string | null;
  notebookId: string | null;
  focusLessonId: string | null;
  topicTitle: string | null;
  msgId: string | null;
  msgText: string;
  flashcardId: string | null;
  stepIndexRaw: string | undefined;
  noteHeadingId: string | null;
  noteHeadingText: string;
  noteHeadingNoteId: string | null;
  examPaperId: string | null;
  examQuestionId: string | null;
  examQuestionPaperId: string | null;
  scheduleId: string | null;
  sessionFileKey: string | null;
  sessionFileKind: string | null;
  sessionFileLabel: string;
  sessionFileName: string;
  sessionFileStage: string | null;
  sessionFileNoteId: string | null;
  sessionFilePaperId: string | null;
  sessionFileId: string | null;
}

export function readContextTargetData(target: HTMLElement): ContextTargetData {
  const selectedText = window.getSelection()?.toString().trim() ?? '';
  const cardEl = target.closest<HTMLElement>('[data-ctx-card-id]');
  const edgeEl = target.closest('[data-ctx-edge-id]');
  const mmEl = target.closest<HTMLElement>('[data-ctx-mm-node-id]');
  const slideBlockEl = target.closest<HTMLElement>('[data-ctx-slide-block-id]');
  const slideFrameEl = target.closest<HTMLElement>('[data-ctx-slide-frame-idx]');
  const sourceEl = target.closest<HTMLElement>('[data-ctx-source-id]');
  const sessEl = target.closest<HTMLElement>('[data-ctx-session-id]');
  const nbEl = target.closest<HTMLElement>('[data-ctx-notebook-id]');
  const focusLessonEl = target.closest<HTMLElement>('[data-ctx-focus-lesson-id]');
  const topicEl = target.closest<HTMLElement>('[data-ctx-topic-title]');
  const msgEl = target.closest<HTMLElement>('[data-ctx-msg-id]');
  const flashcardEl = target.closest<HTMLElement>('[data-ctx-flashcard-id]');
  const stepEl = target.closest<HTMLElement>('[data-ctx-step-index]');
  const noteHeadingEl = target.closest<HTMLElement>('[data-ctx-note-heading-id]');
  const examPaperEl = target.closest<HTMLElement>('[data-ctx-exam-paper-id]');
  const examQuestionEl = target.closest<HTMLElement>('[data-ctx-exam-question-id]');
  const scheduleEl = target.closest<HTMLElement>('[data-ctx-schedule-id]');
  const sessionFileEl = target.closest<HTMLElement>('[data-ctx-session-file-kind]');

  return {
    selectedText,
    cardId: cardEl?.dataset.ctxCardId ?? null,
    canvasEdgeId: edgeEl?.getAttribute('data-ctx-edge-id') ?? null,
    mindmapNodeId: mmEl?.dataset.ctxMmNodeId ?? null,
    slideBlockId: slideBlockEl?.dataset.ctxSlideBlockId ?? null,
    slideFrameIdxRaw: slideFrameEl?.dataset.ctxSlideFrameIdx,
    sourceId: sourceEl?.dataset.ctxSourceId ?? null,
    sessionId: sessEl?.dataset.ctxSessionId ?? null,
    notebookId: nbEl?.dataset.ctxNotebookId ?? null,
    focusLessonId: focusLessonEl?.dataset.ctxFocusLessonId ?? null,
    topicTitle: topicEl?.dataset.ctxTopicTitle ?? null,
    msgId: msgEl?.dataset.ctxMsgId ?? null,
    msgText: msgEl?.dataset.ctxMsgText ?? '',
    flashcardId: flashcardEl?.dataset.ctxFlashcardId ?? null,
    stepIndexRaw: stepEl?.dataset.ctxStepIndex,
    noteHeadingId: noteHeadingEl?.dataset.ctxNoteHeadingId ?? null,
    noteHeadingText: noteHeadingEl?.dataset.ctxNoteHeadingText ?? '',
    noteHeadingNoteId: noteHeadingEl?.dataset.ctxNoteHeadingNoteId ?? null,
    examPaperId: examPaperEl?.dataset.ctxExamPaperId ?? null,
    examQuestionId: examQuestionEl?.dataset.ctxExamQuestionId ?? null,
    examQuestionPaperId: examQuestionEl?.dataset.ctxExamQuestionPaperId ?? null,
    scheduleId: scheduleEl?.dataset.ctxScheduleId ?? null,
    sessionFileKey: sessionFileEl?.dataset.ctxSessionFileKey ?? null,
    sessionFileKind: sessionFileEl?.dataset.ctxSessionFileKind ?? null,
    sessionFileLabel: sessionFileEl?.dataset.ctxSessionFileLabel ?? '',
    sessionFileName: sessionFileEl?.dataset.ctxSessionFileName ?? '',
    sessionFileStage: sessionFileEl?.dataset.ctxSessionFileStage ?? null,
    sessionFileNoteId: sessionFileEl?.dataset.ctxSessionFileNoteId ?? null,
    sessionFilePaperId: sessionFileEl?.dataset.ctxSessionFilePaperId ?? null,
    sessionFileId: sessionFileEl?.dataset.ctxSessionFileId || null,
  };
}

export function findMindmapNodeText(node: MindmapNode, targetId: string): string | null {
  if (node.id === targetId) return node.text;
  for (const child of node.children) {
    const found = findMindmapNodeText(child, targetId);
    if (found !== null) return found;
  }
  return null;
}

interface ResolveContextTargetOptions {
  data: ContextTargetData;
  doc: CanvasDocument;
  notebooks: NotebookMeta[];
  viewMode: ContextViewMode;
  activeStage: StageKind;
}

export function resolveContextTarget({
  data,
  doc,
  notebooks,
  viewMode,
  activeStage,
}: ResolveContextTargetOptions): ContextTarget {
  const {
    selectedText,
    cardId,
    mindmapNodeId,
    slideBlockId,
    slideFrameIdxRaw,
    sourceId,
    sessionId,
    notebookId,
    focusLessonId,
    topicTitle,
    msgId,
    msgText,
  } = data;

  // Resolve ONE primary target object (strict object-specific menu).
  let resolved: ContextTarget = { kind: 'general' };
  if (selectedText) {
    resolved = { kind: 'selection', text: selectedText, cardId };
  } else if (cardId) {
    const card = doc.cards.find((c) => c.id === cardId);
    resolved = {
      kind: 'canvas-card',
      cardId,
      title: card?.title || '画布卡片',
      cardKind: card?.kind || 'note',
      markdown: card?.markdown || '',
    };
  } else if (data.canvasEdgeId) {
    const edge = doc.edges.find((item) => item.id === data.canvasEdgeId);
    if (edge) {
      resolved = {
        kind: 'canvas-edge',
        edgeId: edge.id,
        label: edge.label || '推导关系',
        sourceTitle: doc.cards.find((card) => card.id === edge.source)?.title || '卡片',
        targetTitle: doc.cards.find((card) => card.id === edge.target)?.title || '卡片',
        highlighted: Boolean(edge.highlighted),
      };
    }
  } else if (mindmapNodeId) {
    const text = findMindmapNodeText(doc.mindmap.root, mindmapNodeId) || '思维导图节点';
    resolved = {
      kind: 'mindmap-node',
      nodeId: mindmapNodeId,
      text,
      isRoot: mindmapNodeId === doc.mindmap.root.id,
    };
  } else if (slideBlockId) {
    resolved = { kind: 'slide-block', blockId: slideBlockId };
  } else if (slideFrameIdxRaw !== undefined) {
    const idx = Number(slideFrameIdxRaw);
    const frame = doc.slideDeck.frames[idx];
    resolved = {
      kind: 'slide-frame',
      frameIdx: Number.isFinite(idx) ? idx : 0,
      title: frame?.title || `第 ${idx + 1} 页`,
      totalFrames: doc.slideDeck.frames.length,
    };
  } else if (sourceId) {
    const src = (doc.sources ?? []).find((s) => s.id === sourceId);
    resolved = {
      kind: 'source',
      sourceId,
      title: src?.title || '学习资料',
      sourceKind: src?.kind || 'note',
    };
  } else if (focusLessonId) {
    const lesson = (doc.focusLessons ?? []).find((item) => item.id === focusLessonId);
    resolved = {
      kind: 'focus-lesson',
      lessonId: focusLessonId,
      title: lesson?.title || '重点课程',
      category: lesson?.category || '',
      prompt: lesson?.prompt || '',
    };
  } else if (topicTitle) {
    resolved = {
      kind: 'topic',
      title: topicTitle,
      prompt: `请带我学习「${topicTitle}」，先了解我的掌握情况，再按需拉起最合适的讲解板块一步步讲清楚。`,
    };
  } else if (sessionId) {
    const sess = (doc.sessions ?? []).find((s) => s.id === sessionId);
    resolved = {
      kind: 'session',
      sessionId,
      title: sess?.title || '学习会话',
    };
  } else if (notebookId) {
    const nb = notebooks.find((n) => n.id === notebookId);
    resolved = {
      kind: 'notebook',
      notebookId,
      title: nb?.title || '笔记本',
    };
  } else if (msgId) {
    resolved = { kind: 'chat-message', msgId, text: msgText };
  } else if (data.flashcardId) {
    const card = (doc.flashcardDeck?.cards ?? []).find((item) => item.id === data.flashcardId);
    if (card) {
      resolved = {
        kind: 'flashcard',
        cardId: card.id,
        term: card.term,
        meaning: card.meaning,
        explanation: card.explanation,
        example: card.example ?? null,
        exampleTranslation: card.exampleTranslation ?? null,
      };
    }
  } else if (data.stepIndexRaw !== undefined) {
    const stepIndex = Number(data.stepIndexRaw);
    const step = doc.steps.find((item) => item.stepIndex === stepIndex);
    if (step) {
      resolved = {
        kind: 'step',
        stepIndex: step.stepIndex,
        summary: step.summary,
        bubble: step.focus.bubble ?? '',
        isFinal: Boolean(step.isFinal),
      };
    }
  } else if (data.noteHeadingId) {
    const note = (doc.notes ?? []).find((item) => item.id === data.noteHeadingNoteId);
    resolved = {
      kind: 'note-heading',
      headingId: data.noteHeadingId,
      text: data.noteHeadingText || '笔记标题',
      noteId: note?.id ?? data.noteHeadingNoteId ?? '',
      noteFileName: note?.fileName ?? 'Markdown 笔记',
    };
  } else if (data.examPaperId) {
    const paper = (doc.examPapers ?? []).find((item) => item.id === data.examPaperId);
    if (paper) {
      resolved = {
        kind: 'exam-paper',
        paperId: paper.id,
        title: paper.title,
        submitted: Boolean(paper.submitted),
      };
    }
  } else if (data.examQuestionId && data.examQuestionPaperId) {
    const paper = (doc.examPapers ?? []).find((item) => item.id === data.examQuestionPaperId);
    const questionIndex = paper?.questions.findIndex((item) => item.id === data.examQuestionId) ?? -1;
    const question = questionIndex >= 0 ? paper?.questions[questionIndex] : undefined;
    if (paper && question) {
      resolved = {
        kind: 'exam-question',
        paperId: paper.id,
        questionId: question.id,
        number: questionIndex + 1,
        stem: question.stem,
        correctAnswers: question.correctAnswers ?? [],
        explanation: question.explanation ?? '',
      };
    }
  } else if (data.scheduleId) {
    const schedule = (doc.schedules ?? []).find((item) => item.id === data.scheduleId);
    if (schedule) {
      resolved = {
        kind: 'schedule',
        scheduleId: schedule.id,
        title: schedule.title,
        topic: schedule.topic,
        prompt: schedule.prompt,
        enabled: schedule.enabled,
      };
    }
  } else if (data.sessionFileKind) {
    const fileKind = data.sessionFileKind as SessionFileKind;
    resolved = {
      kind: 'session-file',
      fileKey: data.sessionFileKey ?? fileKind,
      fileKind,
      label: data.sessionFileLabel,
      fileName: data.sessionFileName || data.sessionFileLabel,
      stage: fileKind === 'exam' ? null : fileKind,
      noteId: data.sessionFileNoteId || null,
      paperId: data.sessionFilePaperId || null,
      fileId: data.sessionFileId || null,
    };
  } else if (viewMode === 'session' && activeStage !== 'none') {
    resolved = { kind: 'stage-empty', stage: activeStage };
  }

  return resolved;
}
