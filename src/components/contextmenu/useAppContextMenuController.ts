import { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { FormEvent } from 'react';
import { useAcademyStore } from '@/store/useAcademyStore';
import type { StageKind } from '@/types/models';
import { confirmAction } from '@/utils/confirmAction';
import { isStepBranchSession, sessionBranchParentId } from '@/utils/sessionBranches';
import { createEmptyMathBoard } from '@/utils/mathboard/spec';
import { clampMenuPosition } from './clampMenuPosition';
import { readContextTargetData, resolveContextTarget } from './resolveContextTarget';
import type {
  ContextMenuState,
  MindmapNodeTarget,
  MovingMindmapNodeState,
  RenamingSessionState,
  SessionFileTarget,
  SessionTarget,
  StageMenuSnapshot,
} from './types';

/**
 * Owns the context-menu lifecycle, target resolution, text-ask form state, and
 * document mutations triggered from the menu. Presentational menu items receive
 * the callbacks they need from the returned controller.
 */
export function useAppContextMenuController() {
  const store = useAcademyStore(
    useShallow((s) => ({
      viewMode: s.viewMode,
      renameSession: s.renameSession,
      activeStage: (s.viewMode === 'session'
        ? (s.doc.sessions ?? []).find((session) => session.id === s.activeSessionId)?.activeStage
        : undefined) ?? 'none',
      totalSteps: s.doc.steps.length,
      slideFrameCount: s.doc.slideDeck.frames.length,
      notebooks: s.notebooks,
      pendingTextAsk: s.pendingTextAsk,
      setSelectedCardId: s.setSelectedCardId,
      setSelectedMindmapNodeId: s.setSelectedMindmapNodeId,
      setSelectedSlideBlockId: s.setSelectedSlideBlockId,
      openTextAsk: s.openTextAsk,
      closeTextAsk: s.closeTextAsk,
      mutateDocument: s.mutateDocument,
      showToast: s.showToast,
      composerDraft: s.composerDraft,
      setComposerDraft: s.setComposerDraft,
      addMindmapChild: s.addMindmapChild,
      addQuickNoteCard: s.addQuickNoteCard,
      autoLayoutCanvas: s.autoLayoutCanvas,
      chatDrawerOpen: s.chatDrawerOpen,
      compactNow: s.compactNow,
      deleteCanvasCard: s.deleteCanvasCard,
      deleteMindmapNode: s.deleteMindmapNode,
      deleteNotebook: s.deleteNotebook,
      deleteNotebookSource: s.deleteNotebookSource,
      deleteSession: s.deleteSession,
      deleteStep: s.deleteStep,
      deleteStudySchedule: s.deleteStudySchedule,
      redoDisabled: s.docRedoStack.length === 0,
      undoDisabled: s.docUndoStack.length === 0,
      exportNotebook: s.exportNotebook,
      moveStep: s.moveStep,
      openConciergeSession: s.openConciergeSession,
      openCreateModal: s.openCreateModal,
      openExamBank: s.openExamBank,
      openMaterialViewer: s.openMaterialViewer,
      openNewNotebookWizard: s.openNewNotebookWizard,
      openNotebookHub: s.openNotebookHub,
      openSession: s.openSession,
      openWrongBook: s.openWrongBook,
      importNotebookFromFile: s.importNotebookFromFile,
      redoDocument: s.redoDocument,
      selectNotebook: s.selectNotebook,
      sendConciergePrompt: s.sendConciergePrompt,
      sendExamFollowUp: s.sendExamFollowUp,
      setChatDrawerOpen: s.setChatDrawerOpen,
      setEditingCardId: s.setEditingCardId,
      setMarqueeMode: s.setMarqueeMode,
      setSettingsOpen: s.setSettingsOpen,
      setSidebarOpen: s.setSidebarOpen,
      speakText: s.speakText,
      startNewSession: s.startNewSession,
      toggleCardDigestion: s.toggleCardDigestion,
      toggleStudySchedule: s.toggleStudySchedule,
      undoDocument: s.undoDocument,
      updateMathBoard: s.updateMathBoard,
    })),
  );
  const {
    viewMode,
    activeStage,
    notebooks,
    pendingTextAsk,
    setSelectedCardId,
    setSelectedMindmapNodeId,
    setSelectedSlideBlockId,
    openTextAsk,
    closeTextAsk,
    mutateDocument,
    showToast,
    composerDraft,
    setComposerDraft,
  } = store;

  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [renamingSession, setRenamingSession] = useState<RenamingSessionState | null>(null);
  const [movingMindmapNode, setMovingMindmapNode] = useState<MovingMindmapNodeState | null>(null);
  const [textQuestion, setTextQuestion] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const closeMenu = () => setMenu(null);

  useEffect(() => {
    const onContextMenu = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      // Preserve native OS copy/paste menu inside editable inputs
      if (target.closest('input, textarea, [contenteditable="true"]')) {
        return;
      }
      // Graph slider tracks cancel synthetic long-press context menus in
      // CompactRangeSlider; keep this window-level safety net for WebViews
      // that deliver contextmenu straight to the document. The numeric text
      // input inside the dock keeps its native copy/paste menu above.
      if (target.closest('[data-mb-graph-sliders]')) {
        e.preventDefault();
        return;
      }

      e.preventDefault();
      const data = readContextTargetData(target);

      // Auto-select whichever stage object sits directly under the mouse pointer
      if (data.cardId) setSelectedCardId(data.cardId);
      if (data.mindmapNodeId) setSelectedMindmapNodeId(data.mindmapNodeId);
      if (data.slideBlockId) setSelectedSlideBlockId(data.slideBlockId);

      // Read live document/stage at event time. Keeping a whole-doc render
      // subscription here made the closed menu rerender for every streamed
      // token even though it is only needed when the learner actually opens it.
      const fresh = useAcademyStore.getState();
      const contextDoc = fresh.doc;
      const contextStage: StageKind = fresh.viewMode === 'session'
        ? (contextDoc.sessions ?? []).find((session) => session.id === fresh.activeSessionId)?.activeStage ?? 'none'
        : 'none';
      const resolved = resolveContextTarget({
        data,
        doc: contextDoc,
        notebooks,
        viewMode,
        activeStage: contextStage,
      });
      const position = clampMenuPosition(e.clientX, e.clientY);
      const scene3d = contextDoc.mathBoard?.scene3d;
      const noteList = contextDoc.notes ?? [];
      const activeNote =
        noteList.find((n) => n.id === contextDoc.activeNoteId) ?? noteList[0] ?? null;
      const flashcards = contextDoc.flashcardDeck?.cards ?? [];
      const meta: StageMenuSnapshot = {
        math3dShowGrid: scene3d?.view.showGrid ?? true,
        math3dShowAxes: scene3d?.view.showAxes ?? true,
        math3dShowLabels: scene3d?.view.showLabels ?? true,
        math3dObjectCount: scene3d?.objects.length ?? 0,
        flashcardCount: flashcards.length,
        hasActiveFlashcard: flashcards.length > 0,
        activeFlashcardTerm: flashcards[0]?.term ?? '',
        activeNoteTitle: activeNote?.fileName ?? 'Markdown 笔记',
        rootMindmapId: contextDoc.mindmap.root.id,
      };

      setConfirmDeleteId(null);
      setMenu({ ...position, rawX: e.clientX, rawY: e.clientY, target: resolved, meta });
    };

    const onClose = (e: Event) => {
      if (e instanceof KeyboardEvent && (e.key !== 'Escape' || e.isComposing || e.keyCode === 229)) return;
      if (e.target instanceof Node && menuRef.current?.contains(e.target)) return;
      setMenu(null);
    };

    window.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('mousedown', onClose);
    window.addEventListener('keydown', onClose);
    window.addEventListener('resize', onClose);
    window.addEventListener('scroll', onClose, true);
    return () => {
      window.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('mousedown', onClose);
      window.removeEventListener('keydown', onClose);
      window.removeEventListener('resize', onClose);
      window.removeEventListener('scroll', onClose, true);
    };
  }, [
    notebooks,
    viewMode,
    setSelectedCardId,
    setSelectedMindmapNodeId,
    setSelectedSlideBlockId,
  ]);

  const handleOpenTextAskFromMenu = (text: string, cardId: string | null) => {
    if (!menu || !text) return;
    let flowX: number | undefined;
    let flowY: number | undefined;
    if (cardId) {
      const card = useAcademyStore.getState().doc.cards.find((c) => c.id === cardId);
      if (card) {
        flowX = card.x + card.width - 40;
        flowY = card.y + 18;
      }
    }
    openTextAsk({
      screenX: Math.max(12, Math.min(menu.x, window.innerWidth - 360)),
      screenY: Math.max(56, Math.min(menu.y, window.innerHeight - 280)),
      selectedText: text,
      stageKind: activeStage,
      flowX,
      flowY,
    });
    setTextQuestion('');
    closeMenu();
  };

  const addFocusLessonPromptToComposer = (target: { title: string; prompt: string }) => {
    if (!target.prompt.trim()) {
      showToast('这门重点课程还没有提示词');
      return;
    }
    const current = composerDraft.trim();
    setComposerDraft(current ? `${current}\n\n${target.prompt}` : target.prompt);
    showToast(`已将「${target.title}」的提示词添加进对话框，可继续修改后发送`);
  };

  const prefillComposer = (prompt: string) => {
    const trimmed = prompt.trim();
    if (!trimmed) return;
    if (useAcademyStore.getState().viewMode === 'session') {
      useAcademyStore.getState().setChatDrawerOpen(true);
    }
    const cur = useAcademyStore.getState().composerDraft.trim();
    setComposerDraft(cur ? `${cur}\n\n${trimmed}` : trimmed);
    showToast('已填入对话框，可补充细节后发送');
  };

  const quoteToComposer = (text: string) => {
    const clean = text.trim();
    if (!clean) return;
    const quoted = clean
      .split(/\r?\n/)
      .slice(0, 12)
      .map((line) => `> ${line}`)
      .join('\n');
    const cur = useAcademyStore.getState().composerDraft.trim();
    setComposerDraft(cur ? `${cur}\n\n${quoted}\n\n` : `${quoted}\n\n`);
    if (useAcademyStore.getState().viewMode === 'session') {
      useAcademyStore.getState().setChatDrawerOpen(true);
    }
    showToast('已引用到对话框');
  };

  const saveToCanvasCard = (title: string, markdown: string) => {
    const body = markdown.trim();
    if (!body) return;
    mutateDocument((d) => {
      const n = d.cards.length;
      return {
        ...d,
        cards: [
          ...d.cards,
          {
            id: `card-${Date.now().toString(36)}`,
            kind: 'note',
            title: title.slice(0, 48) || `摘录 #${n + 1}`,
            x: 140 + (n % 3) * 420,
            y: 120 + Math.floor(n / 3) * 240,
            width: 380,
            height: 200,
            markdown: body,
            digestion: 'internalized',
            revealed: true,
            lockedPreview: false,
          },
        ],
      };
    });
    showToast('已保存为画布笔记卡');
  };

  const switchMathMode = (mode: '2d' | '3d') => {
    const latest = useAcademyStore.getState();
    const current = latest.doc.mathBoard ?? createEmptyMathBoard(latest.doc.title);
    store.updateMathBoard({ ...current, mode });
    showToast(`已切换到 ${mode.toUpperCase()} 数学画板`);
  };

  const startLessonNow = (target: { title: string; prompt: string }) => {
    const prompt = target.prompt.trim() || `请带我学习「${target.title}」，帮我掌握核心内容并检验理解。`;
    void store.startNewSession(prompt, target.title);
  };

  /**
   * Route a question about selected text to the conversation the learner is
   * currently looking at (never to a newly invented thread or canvas pin):
   * Hub dashboard -> its default Academic Affairs Office thread; a normal
   * session -> its mainline chat; Step mode -> the current Step follow-up
   * branch (creating one when still on the mainline).
   */
  const routeQuestionToCurrentConversation = async (prompt: string) => {
    const current = useAcademyStore.getState();
    if (current.viewMode !== 'session') {
      await current.sendConciergePrompt(prompt);
      return;
    }
    if (current.stepMode && current.activeStepIndex > 0) {
      current.setChatDrawerOpen(true);
      await current.sendStepFollowup(prompt);
      return;
    }
    current.setChatDrawerOpen(true);
    await current.sendPrompt(prompt, false, null);
  };

  const handleSubmitTextAsk = async (e: FormEvent) => {
    e.preventDefault();
    if (!pendingTextAsk || !textQuestion.trim() || submitting) return;
    setSubmitting(true);
    try {
      const q = textQuestion.trim();
      const sel = pendingTextAsk.selectedText;
      await routeQuestionToCurrentConversation(`针对以下选中内容：\n> ${sel}\n\n${q}`);
      closeTextAsk();
      setTextQuestion('');
    } finally {
      setSubmitting(false);
    }
  };

  const askTutor = (prompt: string) => {
    // Every right-click question is an input in the current conversation. In
    // Step mode sendStepFollowup creates/uses the hidden follow-up branch; it
    // must never call sendPrompt directly and overwrite the mainline turn.
    void routeQuestionToCurrentConversation(prompt);
  };

  const openSessionFile = (target: SessionFileTarget) => {
    const current = useAcademyStore.getState();
    if (target.fileKind === 'exam') {
      if (target.paperId) current.openExamBank(target.paperId);
      return;
    }
    if (target.fileKind === 'note') {
      if (target.noteId) current.selectSessionNote(target.noteId);
      current.switchSessionArtifact('note');
      return;
    }
    if (target.fileId) current.switchSessionFile(target.fileId);
    else current.switchSessionArtifact(target.fileKind);
  };

  const deleteSessionFileFromMenu = (target: SessionFileTarget) => {
    void confirmAction({
      title: `删除${target.label || '文件'}「${target.fileName}」？`,
      description: '只清除这个文件的内容，其他文件与聊天记录保留；此操作不可撤销。',
      confirmLabel: '删除文件',
    }).then((accepted) => {
      if (!accepted) return;
      useAcademyStore.getState().deleteSessionFile({
        kind: target.fileKind,
        noteId: target.noteId,
        paperId: target.paperId,
        fileId: target.fileId,
        fileName: target.fileName,
      });
    });
  };

  const jumpToStepFromMenu = async (stepIndex: number) => {
    const current = useAcademyStore.getState();
    const active = (current.doc.sessions ?? []).find(
      (session) => session.id === current.activeSessionId,
    );
    const parentId = isStepBranchSession(active) ? sessionBranchParentId(active) : null;
    if (parentId) await current.openSession(parentId, { preserveChrome: true });
    useAcademyStore.getState().jumpToStep(stepIndex);
  };

  const toggleCanvasEdgeHighlight = (edgeId: string) => {
    mutateDocument((doc) => ({
      ...doc,
      edges: doc.edges.map((edge) =>
        edge.id === edgeId ? { ...edge, highlighted: !edge.highlighted } : edge,
      ),
    }));
  };

  const deleteCanvasEdge = (edgeId: string) => {
    mutateDocument((doc) => ({
      ...doc,
      edges: doc.edges.filter((edge) => edge.id !== edgeId),
    }));
    showToast('已删除画布连线');
  };

  const startRenamingSession = (target: SessionTarget) => {
    setRenamingSession({
      id: target.sessionId,
      draft: target.title,
      x: Math.max(12, Math.min(menu?.x ?? 100, window.innerWidth - 300)),
      y: Math.max(56, Math.min(menu?.y ?? 100, window.innerHeight - 160)),
    });
    closeMenu();
  };

  const startMovingMindmapNode = (target: MindmapNodeTarget) => {
    if (target.isRoot) return;
    setMovingMindmapNode({
      nodeId: target.nodeId,
      text: target.text,
      x: Math.max(8, Math.min(menu?.x ?? 100, window.innerWidth - 340)),
      y: Math.max(8, Math.min(menu?.y ?? 100, window.innerHeight - 380)),
    });
    closeMenu();
  };

  const adjustSlideBlockFont = (blockId: string, delta: number) => {
    mutateDocument((d) => ({
      ...d,
      slideDeck: {
        ...d.slideDeck,
        frames: d.slideDeck.frames.map((f) => ({
          ...f,
          blocks: f.blocks.map((b) =>
            b.id === blockId
              ? {
                  ...b,
                  fontScale: Math.max(
                    0.65,
                    Math.min(1.8, Number(((b.fontScale ?? 1) + delta).toFixed(2))),
                  ),
                }
              : b,
          ),
        })),
      },
    }));
  };

  const deleteSlideBlock = (blockId: string) => {
    mutateDocument((d) => ({
      ...d,
      slideDeck: {
        ...d.slideDeck,
        frames: d.slideDeck.frames.map((f) => ({
          ...f,
          blocks: f.blocks.filter((b) => b.id !== blockId),
        })),
      },
    }));
    setSelectedSlideBlockId(null);
    showToast('已删除此 Slide 内容块');
  };

  const addBlankSlideAfter = (idx: number) => {
    const newId = `frame-${Date.now().toString(36)}`;
    mutateDocument((d) => {
      const next = [...d.slideDeck.frames];
      next.splice(idx + 1, 0, {
        id: newId,
        title: `新页面 ${next.length + 1}`,
        blocks: [
          {
            id: `blk-${Date.now().toString(36)}`,
            x: 96,
            y: 96,
            width: 1728,
            height: 160,
            revealOrder: 0,
            content: { kind: 'text', markdown: `# 新页面 ${next.length + 1}` },
          },
        ],
      });
      return { ...d, slideDeck: { ...d.slideDeck, frames: next } };
    });
    showToast('已插入新幻灯片页');
  };

  const duplicateSlideAt = (idx: number) => {
    mutateDocument((d) => {
      const src = d.slideDeck.frames[idx];
      if (!src) return d;
      const copy = {
        ...src,
        id: `frame-${Date.now().toString(36)}`,
        title: `${src.title} (副本)`,
        blocks: src.blocks.map((b, bi) => ({
          ...b,
          id: `blk-${Date.now().toString(36)}-${bi}`,
        })),
      };
      const next = [...d.slideDeck.frames];
      next.splice(idx + 1, 0, copy);
      return { ...d, slideDeck: { ...d.slideDeck, frames: next } };
    });
    showToast('已复制该幻灯片页');
  };

  const deleteSlideAt = (idx: number) => {
    if (useAcademyStore.getState().doc.slideDeck.frames.length <= 1) return;
    mutateDocument((d) => ({
      ...d,
      slideDeck: {
        ...d.slideDeck,
        frames: d.slideDeck.frames.filter((_, i) => i !== idx),
      },
    }));
    showToast('已删除该幻灯片页');
  };

  return {
    store,
    menu,
    menuRef,
    confirmDeleteId,
    setConfirmDeleteId,
    renamingSession,
    setRenamingSession,
    movingMindmapNode,
    setMovingMindmapNode,
    textQuestion,
    setTextQuestion,
    submitting,
    closeMenu,
    handleOpenTextAskFromMenu,
    addFocusLessonPromptToComposer,
    prefillComposer,
    quoteToComposer,
    saveToCanvasCard,
    switchMathMode,
    startLessonNow,
    handleSubmitTextAsk,
    askTutor,
    startRenamingSession,
    adjustSlideBlockFont,
    deleteSlideBlock,
    addBlankSlideAfter,
    duplicateSlideAt,
    deleteSlideAt,
    openSessionFile,
    deleteSessionFileFromMenu,
    jumpToStepFromMenu,
    toggleCanvasEdgeHighlight,
    deleteCanvasEdge,
    startMovingMindmapNode,
  };
}

export type AppContextMenuController = ReturnType<typeof useAppContextMenuController>;
