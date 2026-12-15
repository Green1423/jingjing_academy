import type { CanvasDocument, MindmapNode, NotebookMeta, StageKind } from '@/types/models';
import type { ContextTarget, ContextViewMode } from './types';

export interface ContextTargetData {
  selectedText: string;
  cardId: string | null;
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
}

export function readContextTargetData(target: HTMLElement): ContextTargetData {
  const selectedText = window.getSelection()?.toString().trim() ?? '';
  const cardEl = target.closest<HTMLElement>('[data-ctx-card-id]');
  const mmEl = target.closest<HTMLElement>('[data-ctx-mm-node-id]');
  const slideBlockEl = target.closest<HTMLElement>('[data-ctx-slide-block-id]');
  const slideFrameEl = target.closest<HTMLElement>('[data-ctx-slide-frame-idx]');
  const sourceEl = target.closest<HTMLElement>('[data-ctx-source-id]');
  const sessEl = target.closest<HTMLElement>('[data-ctx-session-id]');
  const nbEl = target.closest<HTMLElement>('[data-ctx-notebook-id]');
  const focusLessonEl = target.closest<HTMLElement>('[data-ctx-focus-lesson-id]');
  const topicEl = target.closest<HTMLElement>('[data-ctx-topic-title]');
  const msgEl = target.closest<HTMLElement>('[data-ctx-msg-id]');

  return {
    selectedText,
    cardId: cardEl?.dataset.ctxCardId ?? null,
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
  } else if (viewMode === 'session' && activeStage !== 'none') {
    resolved = { kind: 'stage-empty', stage: activeStage };
  }

  return resolved;
}
