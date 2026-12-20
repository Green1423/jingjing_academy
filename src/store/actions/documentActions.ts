/** 文档与权限动作：文档整份变更/撤销重做、审批与提问响应、视图弹层开关。（自 useAcademyStore.ts 原样拆分，动作体保持原逻辑） */
import type { CanvasDocument, PermissionPreset } from '@/types/models';
import * as api from '@/api/kernel';
import { syncWorkingStageIntoSession } from '../documentHelpers';
import { syncUserPictureEditToSteps } from '@/utils/stepContentSync';
import { isTerminalApprovalError } from '@/utils/approvalExpiry';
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
    const updated = updater(prev);
    if (
      mainlineHasThreeTierBranches(prev, get().activeSessionId) &&
      mainlineFilePayloadChanged(prev, updated)
    ) {
      get().showToast(MAINLINE_THREE_TIER_LOCK_MESSAGE);
      return;
    }
    // Any manual picture edit (cards/edges, math objects, mindmap nodes) is
    // recorded in the Step the learner is viewing. Outside Step mode it belongs
    // to the latest Step. AI writes still arrive through their own runtime
    // effects and never pass through this manual-edit path.
    const withSyncedSteps = {
      ...updated,
      steps: syncUserPictureEditToSteps(prev, updated, updated.steps, {
        stepMode: get().stepMode,
        activeStepIndex: get().activeStepIndex,
      }),
    };
    const synced = syncWorkingStageIntoSession(withSyncedSteps, get().activeSessionId);
    const bumped: CanvasDocument = { ...synced, revision: prev.revision + 1 };
    if (options?.preserveHistory) {
      set({ doc: bumped });
    } else {
      const nextUndo = [...get().docUndoStack.slice(-29), prev];
      set({ doc: bumped, docUndoStack: nextUndo, docRedoStack: [] });
    }
    void api.saveDocument(bumped);
  },

  undoDocument: () => {
    const state = get();
    if (mainlineHasThreeTierBranches(state.doc, state.activeSessionId)) {
      state.showToast(MAINLINE_THREE_TIER_LOCK_MESSAGE);
      return;
    }
    const stack = state.docUndoStack;
    if (stack.length === 0) return;
    const prevDoc = stack[stack.length - 1];
    const current = state.doc;
    // A history entry only holds user-editable content (AI/Step/stage boundaries clear
    // the stacks). Re-sync it into the active session's stageData and preserve the
    // live per-session view state so Undo can never leave the view/canvas out of sync.
    const synced = syncWorkingStageIntoSession(prevDoc, state.activeSessionId);
    const nextDoc =
      state.activeSessionId && state.viewMode === 'session'
        ? withSessionViewState(synced, state.activeSessionId, captureSessionViewState(state))
        : synced;
    set({
      doc: nextDoc,
      docUndoStack: stack.slice(0, -1),
      docRedoStack: [...state.docRedoStack.slice(-29), current],
    });
    void api.saveDocument(nextDoc);
  },

  redoDocument: () => {
    const state = get();
    if (mainlineHasThreeTierBranches(state.doc, state.activeSessionId)) {
      state.showToast(MAINLINE_THREE_TIER_LOCK_MESSAGE);
      return;
    }
    const stack = state.docRedoStack;
    if (stack.length === 0) return;
    const prevDoc = stack[stack.length - 1];
    const current = state.doc;
    const synced = syncWorkingStageIntoSession(prevDoc, state.activeSessionId);
    const nextDoc =
      state.activeSessionId && state.viewMode === 'session'
        ? withSessionViewState(synced, state.activeSessionId, captureSessionViewState(state))
        : synced;
    set({
      doc: nextDoc,
      docUndoStack: [...state.docUndoStack.slice(-29), current],
      docRedoStack: stack.slice(0, -1),
    });
    void api.saveDocument(nextDoc);
  },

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
