import { flushNoteDraft } from '@/utils/noteDraft';
import { sessionTelemetry } from '../sessionTelemetry';
/** 数学画板动作：新建画板会话、更新画板规格、把 ```mathboard 片段插入画布/笔记/Slide。 */
import type {
  CanvasCard,
  CanvasDocument,
  SessionStageData,
  SlideFrame,
  StudySession,
} from '@/types/models';
import type { MathBoardSpec } from '@/types/mathboard';
import * as api from '@/api/kernel';
import {
  createEmptyMathBoard,
  normalizeMathBoard,
  normalizeMathBoardViewport,
  reconcileAlgebraCircles,
  serializeMathBoardFence,
} from '@/utils/mathboard/spec';
import { sanitizeFileBaseName } from '@/utils/fileName';
import { collectSessionMathFiles } from '@/utils/sessionMathFiles';
import { markdownMathBoardReference } from '@/utils/markdownLink';
import { MAINLINE_THREE_TIER_LOCK_MESSAGE, mainlineHasThreeTierBranches } from '@/utils/mainlineBranchPolicy';
import { createEmptySessionStageData, syncWorkingStageIntoSession } from '../documentHelpers';
import { stepContentTarget } from '@/utils/stepContentSync';
import type { AcademyStore } from '../types';
import type { StoreActionContext, StoreSet } from '../actionContext';

/** Keep camera updates out of revision/undo. Archive only after updating the
 * addressed Step, so the session and per-file history see the same picture. */
function persistMathBoardCamera(set: StoreSet, state: AcademyStore, mathBoard: MathBoardSpec) {
  const { doc, activeSessionId, stepMode, activeStepIndex } = state;
  const target = stepMode ? stepContentTarget(doc.steps, { stepMode, activeStepIndex }) : null;
  const steps = target === null ? doc.steps : doc.steps.map((step) =>
    step.stepIndex === target ? { ...step, mathBoard } : step,
  );
  const synced = syncWorkingStageIntoSession({ ...doc, mathBoard, steps }, activeSessionId);
  set({ doc: synced });
  void api.saveDocument(synced);
}

export const createMathBoardActions = ({ set, get }: StoreActionContext): Pick<
  AcademyStore,
  | 'createMathBoardSession'
  | 'updateMathBoard'
  | 'updateMathBoardViewport'
  | 'updateMathBoard3DView'
  | 'insertMathBoardIntoCurrentSession'
  | 'insertMathBoardReferenceIntoCurrentSession'
> => ({
  createMathBoardSession: async (customTitle) => {
    flushNoteDraft();
    const requestedTitle = customTitle?.trim().replace(/\.mathboard$/i, '').trim();
    if (get().notebooks.length === 0 || get().doc.id === '__empty__') {
      await get().createNewNotebook(requestedTitle || '数学画板');
    }
    const prevSid = get().activeSessionId;
    const baseDoc = prevSid ? syncWorkingStageIntoSession(get().doc, prevSid) : get().doc;
    const id = `sess-math-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const now = new Date().toISOString();
    const count = (baseDoc.sessions ?? []).length + 1;
    const title = requestedTitle || `数学画板 ${count}`;
    const stageData: SessionStageData = {
      ...createEmptySessionStageData(id, title),
      mathBoard: createEmptyMathBoard(title),
    };
    const welcomeText = `已为你新建数学画板「**${title}**」。可以拖动自由点、拖动滑动条改变函数，或从工具栏添加点、线段、直线、圆、多边形、函数与构造对象；所有操作都可在 Step 讲解中逐步记录。`;
    const newSession: StudySession = {
      id,
      title,
      teachingMode: 'math-step',
      activeStage: 'math',
      messages: [
        {
          id: `m-${Date.now().toString(36)}`,
          role: 'assistant',
          text: welcomeText,
          launchedStage: 'math',
          createdAt: now,
        },
      ],
      stageData,
      updatedAt: now,
    };
    const nextDoc: CanvasDocument = {
      ...baseDoc,
      revision: baseDoc.revision + 1,
      activeSessionId: id,
      ...stageData,
      inkStrokes: [],
      sessions: [newSession, ...(baseDoc.sessions ?? [])],
    };
    set({
      doc: nextDoc,
      viewMode: 'session',
      activeSessionId: id,
      telemetry: sessionTelemetry(get(), nextDoc.id, id),
      activeTab: 'math',
      mobileSessionPane: 'stage',
      stepMode: false,
      chatDrawerOpen: false,
      createModalOpen: false,
      selectedCardId: null,
      selectedMindmapNodeId: null,
      selectedSlideBlockId: null,
      editingCardId: null,
      pendingTextAsk: null,
      focusManualOffset: { dx: 0, dy: 0 },
      handoverActive: false,
      handoverTitle: null,
      handoverQuestions: [],
      socraticModalOpen: false,
      activeBranchStep: null,
      pendingQuestion: null,
      pendingApproval: null,
      activeSwarm: null,
      docUndoStack: [],
      docRedoStack: [],
      isRunning: false,
      isThinking: false,
      streamingAssistantId: null,
      focusTargetCardId: null,
      focusPose: 'idle',
      focusBubble: null,
      lessonCompleted: false,
      lessonNextSuggestions: [],
      activeStepIndex: 0,
      autoCompleteSteps: false,
      chatItems: newSession.messages.map((m) => ({
        id: m.id,
        role: m.role,
        text: m.text,
        launchedStage: m.launchedStage,
        createdAt: m.createdAt,
      })),
    });
    await api.saveDocument(nextDoc);
    await get().updateConfigPartial({ teachingMode: 'math-step' });
    get().showToast(`已新建数学画板「${title}」`);
  },

  updateMathBoard: (spec: MathBoardSpec) => {
    const normalized = normalizeMathBoard(spec, get().doc.title);
    const previous = get().doc.mathBoard;
    if (previous?.complexPlane && normalized.complexPlane && previous.complexPlane.objects !== spec.complexPlane?.objects) {
      normalized.complexPlane.objects = reconcileAlgebraCircles(previous.complexPlane.objects, normalized.complexPlane.objects);
    }
    if (previous && previous.objects !== spec.objects) {
      normalized.objects = reconcileAlgebraCircles(previous.objects, normalized.objects);
    }
    get().mutateDocument((d) => ({ ...d, mathBoard: normalized }));
  },

  updateMathBoardViewport: (viewport) => {
    const state = get();
    // Camera/view updates are still part of the protected working document.
    // Never bypass mutateDocument's three-tier lock with a direct save.
    if (mainlineHasThreeTierBranches(state.doc, state.activeSessionId)) return;
    const board = state.doc.mathBoard;
    if (!board) return;
    if (board.mode === 'complex') {
      const plane = board.complexPlane ?? createEmptyMathBoard();
      persistMathBoardCamera(set, state, { ...board, complexPlane: { ...plane, viewport: normalizeMathBoardViewport(viewport, plane.viewport) } });
      return;
    }
    persistMathBoardCamera(set, state, { ...board, viewport: normalizeMathBoardViewport(viewport, board.viewport) });
  },

  updateMathBoard3DView: (view) => {
    const state = get();
    if (mainlineHasThreeTierBranches(state.doc, state.activeSessionId)) return;
    const board = state.doc.mathBoard;
    if (!board?.scene3d) return;
    // A debounced wheel commit may finish after switching back to 2D.
    // Update only the camera, preserving both the chosen mode and geometry.
    persistMathBoardCamera(set, state, {
      ...board,
      scene3d: { ...board.scene3d, view },
    });
  },

  insertMathBoardIntoCurrentSession: (target, spec) => {
    {
      const state = get();
      if (mainlineHasThreeTierBranches(state.doc, state.activeSessionId)) {
        state.showToast(MAINLINE_THREE_TIER_LOCK_MESSAGE);
        return;
      }
    }
    if (target === 'canvas') {
      const state = get();
      const session = (state.doc.sessions ?? []).find((item) => item.id === state.activeSessionId);
      const files = collectSessionMathFiles(state.doc, state.activeSessionId);
      const activeName =
        state.doc.stageFileActiveNames?.math ??
        session?.stageData?.stageFileActiveNames?.math;
      const fileName =
        files.find((file) => file.active)?.fileName ??
        (activeName && /\.mathboard$/i.test(activeName) ? activeName : null);
      if (!fileName) {
        state.showToast('当前会话还没有可引用的数学画板文件');
        return;
      }
      get().insertMathBoardReferenceIntoCurrentSession(fileName);
      return;
    }
    const board = normalizeMathBoard(spec ?? get().doc.mathBoard ?? createEmptyMathBoard(get().doc.title), get().doc.title);
    const fence = serializeMathBoardFence(board);
    const boardTitle = board.title?.trim() || '数学画板';
    const safeTitle = sanitizeFileBaseName(boardTitle, { fallback: '数学画板', maxLength: 80 });
    const now = new Date().toISOString();
    const stamp = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    let message = '';

    if (target === 'note') {
      get().mutateDocument((d) => {
        const notes = d.notes ?? [];
        const current = notes.find((n) => n.id === d.activeNoteId) ?? notes[0];
        if (!current) {
          const id = `note-${stamp}`;
          const note = {
            id,
            fileName: `${safeTitle}.md`,
            markdown: `# ${boardTitle}\n\n${fence}\n`,
            updatedAt: now,
          };
          return { ...d, notes: [...notes, note], activeNoteId: id };
        }
        const base = (current.markdown ?? '').replace(/\s*$/, '');
        const nextMarkdown = `${base ? `${base}\n\n` : ''}${fence}\n`;
        return {
          ...d,
          notes: notes.map((n) => (n.id === current.id ? { ...n, markdown: nextMarkdown, updatedAt: now } : n)),
          activeNoteId: current.id,
        };
      });
      message = `已插入到 Markdown 笔记（${boardTitle} 的 mathboard 片段）`;
    } else {
      get().mutateDocument((d) => {
        const frames = d.slideDeck?.frames ?? [];
        const frame: SlideFrame = {
          id: `frame-math-${stamp}`,
          title: `数学画板 · ${boardTitle}`,
          blocks: [
            {
              id: `blk-math-${stamp}`,
              x: 60,
              y: 60,
              width: 1800,
              height: 960,
              revealOrder: 0,
              content: { kind: 'text', markdown: `## ${boardTitle}\n\n${fence}` },
            },
          ],
        };
        return {
          ...d,
          slideDeck: { ...(d.slideDeck ?? { id: `sl-${d.id}`, title: `${d.title} · 分镜卡`, frames: [] }), frames: [...frames, frame] },
        };
      });
      message = `已插入到 Slide（新增 1 页：数学画板 · ${boardTitle}）`;
    }
    get().showToast(message);
  },

  insertMathBoardReferenceIntoCurrentSession: (fileName) => {
    const state = get();
    if (mainlineHasThreeTierBranches(state.doc, state.activeSessionId)) {
      state.showToast(MAINLINE_THREE_TIER_LOCK_MESSAGE);
      return;
    }
    const file = collectSessionMathFiles(state.doc, state.activeSessionId).find(
      (item) => item.fileName === fileName,
    );
    if (!file) {
      state.showToast(`未找到当前会话的数学画板文件：${fileName}`);
      return;
    }
    const stamp = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const card: CanvasCard = {
      id: `card-math-${stamp}`,
      kind: 'note',
      title: `数学画板 · ${file.title}`,
      x: 80,
      y: 80,
      width: 520,
      height: 420,
      manualHeight: true,
      markdown: markdownMathBoardReference(file.title, file.fileName),
      digestion: 'internalized',
      revealed: true,
      lockedPreview: false,
      refDocId: file.fileName,
    };
    state.mutateDocument((d) => {
      const cards = d.cards ?? [];
      const y = cards.length > 0 ? Math.max(...cards.map((c) => c.y + c.height)) + 40 : 80;
      return { ...d, cards: [...cards, { ...card, y }] };
    });
    state.showToast(`已引用数学画板「${file.fileName}」`);
  },
});
