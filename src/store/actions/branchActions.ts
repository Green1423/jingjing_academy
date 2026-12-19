/** Step-mode follow-up forks: hidden sibling sessions with isolated history and editable document snapshots. */
import * as api from '@/api/kernel';
import type { CanvasDocument, SessionStageData, StudySession } from '@/types/models';
import {
  createEmptySessionStageData,
  sessionTurnKey,
  syncWorkingStageIntoSession,
} from '../documentHelpers';
import { captureSessionViewState, withSessionViewState } from '../sessionViewState';
import {
  setTeachingBranchProduction,
  teachingBranchInitialPrompt,
} from '@/utils/teachingBranches';
import {
  isStepBranchSession,
  isTeachingBranchSession,
  mainlineSessionIdOf,
  sessionBranchParentId,
  stepBranchesFor,
} from '@/utils/sessionBranches';
import type { AcademyStore } from '../types';
import type { StoreActionContext } from '../actionContext';

export const createBranchActions = ({ set, get }: StoreActionContext): Pick<
  AcademyStore,
  'createStepBranch' | 'switchStepBranch' | 'sendStepFollowup' | 'enterTeachingBranch'
> => {
  // Production starts only from enterTeachingBranch (the explicit 进入此分支
  // click) and a single shared tail keeps simultaneously clicked branches
  // sequential, just like the old runner, without any pre-click work.
  let productionTail: Promise<void> = Promise.resolve();

  const beginTeachingBranchProduction = (sessionId: string) => {
    const snapshot = get();
    const branch = (snapshot.doc.sessions ?? []).find((session) => session.id === sessionId);
    if (!branch || !isTeachingBranchSession(branch) || branch.viewState?.branchProduction !== 'queued') {
      return;
    }
    const notebookId = snapshot.doc.id;
    set((state) =>
      state.doc.id === notebookId
        ? { doc: setTeachingBranchProduction(state.doc, sessionId, 'running') }
        : {},
    );
    productionTail = productionTail.catch(() => undefined).then(async () => {
      try {
        const live = get();
        if (live.doc.id !== notebookId) return;
        const target = (live.doc.sessions ?? []).find((session) => session.id === sessionId);
        if (!target || target.viewState?.branchProduction !== 'running') return;
        await api.saveDocument(live.doc);
        const prompt = teachingBranchInitialPrompt(target);
        if (!prompt) throw new Error('支线缺少课程安排或教学任务');
        const originalMode = get().config.teachingMode;
        const originalSkills = get().config.selectiveSkills ?? [];
        const startedOnSessionId = get().activeSessionId;
        const branchMode = target.teachingMode;
        const branchSkills = target.viewState?.branchSkills ?? [];
        if (
          branchSkills.length > 0 ||
          branchMode !== get().config.teachingMode ||
          (get().config.selectiveSkills ?? []).length > 0
        ) {
          await get().updateConfigPartial({
            teachingMode: branchMode,
            selectiveSkills: branchSkills,
          });
        }
        await get().sendPrompt(prompt, false, null, undefined, undefined, false, sessionId);
        if (get().doc.id !== notebookId) return;
        const finished = (get().doc.sessions ?? []).find((session) => session.id === sessionId);
        const reply = [...(finished?.messages ?? [])]
          .reverse()
          .find((message) => message.role === 'assistant');
        const failed = Boolean(reply?.isError) || Boolean(reply?.text?.startsWith('⚠️')) || !reply;
        set((state) =>
          state.doc.id === notebookId
            ? {
                doc: setTeachingBranchProduction(
                  state.doc,
                  sessionId,
                  failed ? 'error' : 'done',
                ),
              }
            : {},
        );
        await api.saveDocument(get().doc);
        // A branch that began in the background must not leave its teaching
        // mode behind if the learner is still viewing another session.
        const after = get();
        if (after.doc.id === notebookId && after.activeSessionId !== sessionId) {
          const viewing = (after.doc.sessions ?? []).find(
            (session) => session.id === after.activeSessionId,
          );
          if (viewing) {
            const viewingMode =
              viewing.activeStage === 'none'
                ? 'general-chat'
                : viewing.teachingMode || 'canvas-step';
            await get().updateConfigPartial({
              teachingMode: viewingMode,
              selectiveSkills:
                startedOnSessionId !== sessionId &&
                after.activeSessionId === startedOnSessionId &&
                originalMode === viewingMode
                  ? originalSkills
                  : [],
            });
          }
        }
      } catch (error) {
        console.warn('[teaching-branch] production failed:', error);
        set((state) =>
          state.doc.id === notebookId
            ? { doc: setTeachingBranchProduction(state.doc, sessionId, 'error') }
            : {},
        );
        const after = get();
        if (after.doc.id === notebookId) {
          await api.saveDocument(after.doc);
          after.showToast(`支线制作未能完成：${String(error)}`);
        }
      }
    });
  };

  return {
    createStepBranch: async () => {
      const before = get();
      if (
        !before.activeSessionId ||
        before.activeStepIndex <= 0 ||
        before.isRunning ||
        before.isThinking
      ) {
        return null;
      }
      const activeSession = (before.doc.sessions ?? []).find(
        (session) => session.id === before.activeSessionId,
      );
      if (!activeSession || isTeachingBranchSession(activeSession)) return null;
      const parentId = mainlineSessionIdOf(activeSession);
      if (!parentId) return null;
      const stepIndex =
        sessionBranchParentId(activeSession) !== null
          ? activeSession.viewState?.branchParentStepIndex ?? before.activeStepIndex
          : before.activeStepIndex;
      const previousView = captureSessionViewState(before);
      let flushed = syncWorkingStageIntoSession(before.doc, before.activeSessionId);
      flushed = withSessionViewState(flushed, before.activeSessionId, previousView);
      const parent = (flushed.sessions ?? []).find((session) => session.id === parentId);
      if (!parent) return null;
      const branchCount = stepBranchesFor(flushed, parentId, stepIndex).length;
      const branchId = `br-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const parentStage =
        parent.stageData ?? createEmptySessionStageData(parent.id, parent.title);
      // A fork starts at the mainline Step the learner is currently reading. Keep
      // only snapshots up to that Step so opening the fork cannot auto-jump into a
      // newer mainline Step that predates this fork.
      const branchStage = JSON.parse(JSON.stringify(parentStage)) as SessionStageData;
      branchStage.steps = (branchStage.steps ?? []).filter((step) => step.stepIndex <= stepIndex);
      const newBranch: StudySession = {
        id: branchId,
        title: `追问 ${branchCount + 1}`,
        teachingMode: parent.teachingMode,
        activeStage: parent.activeStage,
        messages: [],
        stageData: branchStage,
        viewState: {
          ...previousView,
          stepMode: true,
          activeStepIndex: stepIndex,
          handoverActive: false,
          handoverTitle: null,
          handoverQuestions: [],
          socraticModalOpen: false,
          pendingApproval: null,
          pendingQuestion: null,
          branchKind: 'step-followup',
          branchParentSessionId: parentId,
          branchParentStepIndex: stepIndex,
        },
        updatedAt: new Date().toISOString(),
      };
      try {
        // Snapshot the parent's internal model history now, at fork time. The child
        // session itself stores only its own follow-up messages for the drawer.
        await api.forkSessionState(before.doc.id, parentId, branchId);
      } catch (error) {
        before.showToast(`创建追问分支失败：${String(error)}`);
        return null;
      }
      const nextDoc: CanvasDocument = {
        ...flushed,
        sessions: [...(flushed.sessions ?? []), newBranch],
      };
      if (before.autoCompleteSteps) before.setAutoCompleteSteps(false, { silent: true });
      if (before.autoAdvanceStep) before.setAutoAdvanceStep(false);
      set({ doc: nextDoc });
      await get().openSession(branchId, { preserveChrome: true });
      return branchId;
    },

    switchStepBranch: async (branchId) => {
      const before = get();
      if (branchId === before.activeSessionId || before.isRunning || before.isThinking) return;
      const target = (before.doc.sessions ?? []).find((session) => session.id === branchId);
      if (!target || !isStepBranchSession(target)) return;
      get().stopSpeaking();
      await get().openSession(branchId, { preserveChrome: true });
    },

    sendStepFollowup: async (prompt, attachments = []) => {
      const before = get();
      if (
        !before.stepMode ||
        before.activeStepIndex <= 0 ||
        before.isRunning ||
        before.isThinking
      ) {
        return;
      }
      const activeSession = (before.doc.sessions ?? []).find(
        (session) => session.id === before.activeSessionId,
      );
      const inBranch = sessionBranchParentId(activeSession) !== null;
      if (isTeachingBranchSession(activeSession)) return;
      if (!inBranch) {
        const branchId = await before.createStepBranch();
        if (!branchId) return;
      }
      const live = get();
      await live.sendPrompt(
        prompt,
        false,
        Math.max(1, live.activeStepIndex),
        undefined,
        attachments,
      );
    },

    enterTeachingBranch: async (sessionId) => {
      const before = get();
      if (!sessionId || sessionId === before.activeSessionId) return;
      const target = (before.doc.sessions ?? []).find((session) => session.id === sessionId);
      if (!target || !isTeachingBranchSession(target)) return;
      before.stopSpeaking();
      await before.openSession(sessionId, { preserveChrome: true });
      const entered = get();
      const targetNow = (entered.doc.sessions ?? []).find((session) => session.id === sessionId);
      if (
        entered.doc.id === before.doc.id &&
        entered.activeSessionId === sessionId &&
        targetNow?.viewState?.branchProduction === 'queued' &&
        !entered.runningTurns[sessionTurnKey(entered.doc.id, sessionId)]
      ) {
        beginTeachingBranchProduction(sessionId);
      }
    },
  };
};
