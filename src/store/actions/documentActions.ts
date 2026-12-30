/** 文档与权限动作：文档整份变更/撤销重做、审批与提问响应、视图弹层开关。（自 useAcademyStore.ts 原样拆分，动作体保持原逻辑） */
import type { CanvasDocument, PermissionPreset } from '@/types/models';
import * as api from '@/api/kernel';
import { syncWorkingStageIntoSession } from '../documentHelpers';
import { syncSlideEdits } from '@/utils/slideSteps';
import { getActiveStage } from '@/utils/stepFlow';
import { reconcileStepEditView } from '@/utils/stepEdit';
import { narrationBeatsFromFocus } from '@/utils/narration';
import { syncUserPictureEditToSteps } from '@/utils/stepContentSync';
import { isTerminalApprovalError } from '@/utils/approvalExpiry';
import { syncNotebookTitleInList } from '@/utils/overviewMerge';
import {
  MAINLINE_THREE_TIER_LOCK_MESSAGE,
  mainlineFilePayloadChanged,
  mainlineHasThreeTierBranches,
} from '@/utils/mainlineBranchPolicy';
import {
  captureSessionViewState,
  patchSessionViewState,
  withSessionViewState,
} from '../sessionViewState';
import type { AcademyStore } from '../types';
import type { StoreActionContext } from '../actionContext';

function pushHistory(stack: CanvasDocument[], doc: CanvasDocument): CanvasDocument[] {
  return [...stack.slice(-29), doc];
}

/** Keep the live focus and persisted session together on reorder, edit, undo and redo. */
function slideViewChange(state: AcademyStore, next: CanvasDocument): Partial<AcademyStore> {
  if (state.doc.steps === next.steps || state.doc.slideDeck === next.slideDeck ||
      getActiveStage(state.doc, state.activeSessionId) !== 'slide') return {};
  const view = captureSessionViewState(state);
  const patch = reconcileStepEditView(state.doc.steps, next.steps, view);
  const active = next.steps.find(s => s.stepIndex === patch.activeStepIndex);
  const invalidated = { stepCandidate: null, pendingStepPrefetch: null, autoAdvanceCountdownSec: null };
  if (!view.stepMode) return { ...invalidated, activeStepIndex: patch.activeStepIndex };
  return { ...invalidated, ...patch, focusBeats: narrationBeatsFromFocus(active?.focus) };
}

function moveDocumentHistory({ set, get }: StoreActionContext, direction: 'undo' | 'redo'): void {
  const state = get();
  const { doc: current, activeSessionId, docUndoStack, docRedoStack } = state;
  if (mainlineHasThreeTierBranches(current, activeSessionId)) {
    state.showToast(MAINLINE_THREE_TIER_LOCK_MESSAGE);
    return;
  }
  const undo = direction === 'undo';
  const stack = undo ? docUndoStack : docRedoStack;
  const entry = stack[stack.length - 1];
  if (!entry || entry.id !== current.id || entry.activeSessionId !== current.activeSessionId) return;
  // Reapply content as a new revision while keeping the live session view.
  const synced = syncWorkingStageIntoSession({ ...entry, revision: current.revision + 1 }, activeSessionId);
  const changes = slideViewChange(state, synced);
  const doc = activeSessionId && state.viewMode === 'session'
    ? withSessionViewState(synced, activeSessionId, captureSessionViewState({ ...state, ...changes }))
    : synced;
  const nextNotebooks =
    doc.title !== current.title
      ? syncNotebookTitleInList(state.notebooks, doc.id, doc.title)
      : undefined;
  set({
    ...(nextNotebooks ? { notebooks: nextNotebooks } : {}),
    doc,
    ...changes,
    docUndoStack: undo ? stack.slice(0, -1) : pushHistory(docUndoStack, current),
    docRedoStack: undo ? pushHistory(docRedoStack, current) : stack.slice(0, -1),
  });
  void api.saveDocument(doc);
}

export const createDocumentActions = ({ set, get }: StoreActionContext): Pick<
  AcademyStore,
  | 'openTextAsk'
  | 'closeTextAsk'
  | 'mutateDocument'
  | 'undoDocument'
  | 'redoDocument'
  | 'setFocusManualOffset'
  | 'resetFocusManualOffset'
  | 'setPermissionPreset'
  | 'openMaterialViewer'
  | 'closeMaterialViewer'
  | 'openCreateModal'
  | 'closeCreateModal'
  | 'setComposerDraft'
  | 'setSocraticModalOpen'
  | 'respondCommandApproval'
  | 'expireCommandApproval'
  | 'respondAskUser'
> => ({
  openTextAsk: (pendingTextAsk) => set({ pendingTextAsk }),

  closeTextAsk: () => set({ pendingTextAsk: null }),

  mutateDocument: (updater, options) => {
    const prev = get().doc;
    const result = updater(prev);
    const updated = result.slideDeck !== prev.slideDeck && getActiveStage(prev, get().activeSessionId) === 'slide'
      ? syncSlideEdits(prev, result) : result;
    if (
      mainlineHasThreeTierBranches(prev, get().activeSessionId) &&
      mainlineFilePayloadChanged(prev, updated)
    ) {
      get().showToast(MAINLINE_THREE_TIER_LOCK_MESSAGE);
      return false;
    }
    // Any manual picture edit (cards/edges, math objects, mindmap nodes) is
    // recorded in the Step the learner is viewing. Outside Step mode it belongs
    // to the latest Step. AI writes still arrive through their own runtime
    // effects and never pass through this manual-edit path.
    // Replacing an inactive file is not an edit of the visible Step.
    const withSyncedSteps = options?.backgroundFileChange ? updated : {
      ...updated,
      steps: syncUserPictureEditToSteps(prev, updated, updated.steps, {
        stepMode: get().stepMode,
        activeStepIndex: get().activeStepIndex,
      }),
    };
    const synced = syncWorkingStageIntoSession(withSyncedSteps, get().activeSessionId);
    const state = get();
    const changes = options?.preserveHistory ? {} : slideViewChange(state, synced);
    const saved = changes.activeStepIndex !== undefined && state.activeSessionId
      ? withSessionViewState(synced, state.activeSessionId, captureSessionViewState({ ...state, ...changes }))
      : synced;
    const bumped: CanvasDocument = { ...saved, revision: prev.revision + 1 };
    const nextNotebooks =
      bumped.title !== prev.title
        ? syncNotebookTitleInList(state.notebooks, bumped.id, bumped.title)
        : undefined;
    if (options?.preserveHistory) {
      set({ doc: bumped });
      if (nextNotebooks) set({ notebooks: nextNotebooks });
    } else {
      set({
        ...(nextNotebooks ? { notebooks: nextNotebooks } : {}),
        doc: bumped,
        ...changes,
        docUndoStack: pushHistory(get().docUndoStack, prev),
        docRedoStack: [],
      });
    }
    void api.saveDocument(bumped);
    return true;
  },

  undoDocument: () => moveDocumentHistory({ set, get }, 'undo'),

  redoDocument: () => moveDocumentHistory({ set, get }, 'redo'),

  setFocusManualOffset: (focusManualOffset) => set({ focusManualOffset }),

  resetFocusManualOffset: () => set({ focusManualOffset: { dx: 0, dy: 0 } }),

  setPermissionPreset: async (permissionPreset) => {
    set((s) => ({ config: { ...s.config, permissionPreset } }));
    await api.setPermissionPreset(permissionPreset);
    const labels: Record<PermissionPreset, string> = {
      'read-only-safe': '只读自动放行',
      'workspace-write': '工作区命令确认',
      'full-access': '宽松放行',
      'strict-silent': '静默拒绝',
    };
    get().showToast(`本地命令权限已切换为「${labels[permissionPreset]}」`);
  },

  openMaterialViewer: (sourceId) => set({ viewingMaterialId: sourceId }),

  closeMaterialViewer: () => set({ viewingMaterialId: null }),

  openCreateModal: (tab = 'menu', scope = 'notebook') =>
    set({ createModalOpen: true, createModalTab: tab, createModalScope: scope }),

  closeCreateModal: () => set({ createModalOpen: false }),

  setComposerDraft: (composerDraft) => set({ composerDraft }),

  setSocraticModalOpen: (open) =>
    set((s) => ({
      socraticModalOpen: open,
      ...(s.activeSessionId
        ? { doc: patchSessionViewState(s.doc, s.activeSessionId, { socraticModalOpen: open }) }
        : {}),
    })),

  expireCommandApproval: (requestId) => {
    const req = get().pendingApproval;
    if (!req || req.requestId !== requestId) return;
    set((s) => ({
      pendingApproval: null,
      ...(s.activeSessionId
        ? { doc: patchSessionViewState(s.doc, s.activeSessionId, { pendingApproval: null }) }
        : {}),
    }));
    get().showToast('审批请求已超时，窗口已自动收起；该命令未执行。');
  },

  respondCommandApproval: async (decision) => {
    const req = get().pendingApproval;
    if (!req) return;
    try {
      await api.resolveCommandApproval(req.requestId, decision);
      // Only dismiss the card after the backend accepted the decision; on a failed
      // invoke the user can retry instead of silently cancelling the request.
      if (get().pendingApproval?.requestId === req.requestId) {
        set((s) => ({
          pendingApproval: null,
          ...(s.activeSessionId
            ? { doc: patchSessionViewState(s.doc, s.activeSessionId, { pendingApproval: null }) }
            : {}),
        }));
      }
    } catch (e) {
      if (isTerminalApprovalError(e)) {
        get().expireCommandApproval(req.requestId);
        return;
      }
      get().showToast(`审批回传失败：${String(e)}`);
    }
  },

  respondAskUser: async (answer) => {
    const req = get().pendingQuestion;
    if (!req) return;
    try {
      await api.resolveAskUser(req.requestId, answer);
      if (get().pendingQuestion?.requestId === req.requestId) {
        set((s) => ({
          pendingQuestion: null,
          socraticModalOpen: false,
          ...(s.activeSessionId
            ? {
                doc: patchSessionViewState(s.doc, s.activeSessionId, {
                  pendingQuestion: null,
                  socraticModalOpen: false,
                }),
              }
            : {}),
        }));
      }
    } catch (e) {
      if (isTerminalApprovalError(e) && get().pendingQuestion?.requestId === req.requestId) {
        set((s) => ({
          pendingQuestion: null,
          socraticModalOpen: false,
          ...(s.activeSessionId
            ? {
                doc: patchSessionViewState(s.doc, s.activeSessionId, {
                  pendingQuestion: null,
                  socraticModalOpen: false,
                }),
              }
            : {}),
        }));
        get().showToast('提问请求已超时或失效，窗口已自动收起。');
        return;
      }
      get().showToast(`回答回传失败：${String(e)}`);
    }
  },
});
