/** Step-mode follow-up forks: hidden sibling sessions with isolated history and editable document snapshots. */
import * as api from '@/api/kernel';
import type { SessionStageData, StudySession } from '@/types/models';
import {
  createEmptySessionStageData,
  sessionTurnKey,
  syncWorkingStageIntoSession,
} from '../documentHelpers';
import { captureSessionViewState } from '../sessionViewState';
import { isMainlineWithBranches } from '@/utils/mainlineHall';
import { isStageFileKind } from '@/utils/stageFiles';
import {
  buildResetStepBranch,
  buildResetTeachingBranch,
  setTeachingBranchProduction,
  teachingBranchInitialPrompt,
} from '@/utils/teachingBranches';
import {
  isBranchSession,
  isBranchProducing,
  isStepBranchSession,
  isTeachingBranchSession,
  classroomSessionIdOf,
  sessionBranchKind,
  stepChatIndex,
  stepBranchesFor,
} from '@/utils/sessionBranches';
import type { AcademyStore } from '../types';
import type { StoreActionContext } from '../actionContext';

function canUseStepChat(state: AcademyStore) {
  return state.viewMode === 'session' && stepChatIndex(state) > 0 &&
    !state.isRunning && !state.isThinking &&
    !(state.mainlineHallOpen && isMainlineWithBranches(state.doc, state.activeSessionId));
}

export const createBranchActions = ({ set, get }: StoreActionContext): Pick<
  AcademyStore,
  | 'createStepBranch'
  | 'switchStepBranch'
  | 'sendStepFollowup'
  | 'enterTeachingBranch'
  | 'startTeachingBranchInBackground'
  | 'startAllQueuedTeachingBranches'
  | 'resetBranch'
> => {
  // Guard per-branch in-flight production (`notebookId:sessionId`) so the same
  // branch cannot double-start while distinct teaching branches run concurrently
  // in the background without blocking each other.
  const producingBranches = new Set<string>();
  let activeSkillOverrides = 0;

  const beginTeachingBranchProduction = (sessionId: string): boolean => {
    const snapshot = get();
    const notebookId = snapshot.doc.id;
    const branch = (snapshot.doc.sessions ?? []).find((session) => session.id === sessionId);
    if (!branch || !isTeachingBranchSession(branch) || branch.viewState?.branchProduction !== 'queued') {
      return false;
    }
    const turnKey = sessionTurnKey(notebookId, sessionId);
    const branchKey = `${notebookId}:${sessionId}`;
    if (producingBranches.has(branchKey) || snapshot.runningTurns[turnKey]) {
      return false;
    }
    producingBranches.add(branchKey);
    set((state) =>
      state.doc.id === notebookId
        ? {
            doc: {
              ...setTeachingBranchProduction(state.doc, sessionId, 'running'),
              revision: state.doc.revision + 1,
            },
          }
        : {},
    );
    void (async () => {
      let originalMode = get().config.teachingMode;
      let originalSkills = [...(get().config.selectiveSkills ?? [])];
      let startedOnSessionId = get().activeSessionId;
      let branchMode = originalMode;
      let branchSkills: string[] = [];
      let didMutateConfig = false;
      let branchSucceeded = false;
      const sameSkills = (a: readonly string[], b: readonly string[]) =>
        a.length === b.length && a.every((item, idx) => item === b[idx]);
      try {
        const live = get();
        if (live.doc.id !== notebookId) return;
        const target = (live.doc.sessions ?? []).find((session) => session.id === sessionId);
        if (!target || target.viewState?.branchProduction !== 'running') return;
        const prompt = teachingBranchInitialPrompt(target);
        if (!prompt) throw new Error('支线缺少课程安排或教学任务');
        originalMode = get().config.teachingMode;
        originalSkills = [...(get().config.selectiveSkills ?? [])];
        startedOnSessionId = get().activeSessionId;
        branchMode = target.teachingMode;
        branchSkills = [...(target.viewState?.branchSkills ?? [])];
        // Rust `run_turn` already resolves each session's own `teaching_mode`.
        // Only apply legacy explicit `branchSkills` overrides so parallel branches
        // never clobber each other's global teachingMode.
        if (branchSkills.length > 0 && !sameSkills(branchSkills, originalSkills)) {
          didMutateConfig = true;
          activeSkillOverrides += 1;
          await get().updateConfigPartial({
            teachingMode: branchMode,
            selectiveSkills: branchSkills,
          });
        }
        await get().sendPrompt(prompt, false, null, undefined, undefined, target.activeStage === 'slide', sessionId);
        if (get().doc.id !== notebookId) return;
        const finished = (get().doc.sessions ?? []).find((session) => session.id === sessionId);
        const reply = [...(finished?.messages ?? [])]
          .reverse()
          .find((message) => message.role === 'assistant' && !message.id.startsWith('prefill-'));
        const failed = Boolean(reply?.isError) || Boolean(reply?.text?.startsWith('⚠️')) || !reply;
        branchSucceeded = !failed;
        set((state) =>
          state.doc.id === notebookId
            ? {
                doc: {
                  ...setTeachingBranchProduction(
                    state.doc,
                    sessionId,
                    failed ? 'error' : 'done',
                  ),
                  revision: state.doc.revision + 1,
                },
              }
            : {},
        );
        await api.saveDocument(get().doc);
      } catch (error) {
        console.warn('[teaching-branch] production failed:', error);
        set((state) =>
          state.doc.id === notebookId
            ? {
                doc: {
                  ...setTeachingBranchProduction(state.doc, sessionId, 'error'),
                  revision: state.doc.revision + 1,
                },
              }
            : {},
        );
        const after = get();
        if (after.doc.id === notebookId) {
          await api.saveDocument(after.doc);
          after.showToast(`支线制作未能完成：${String(error)}`);
        }
      } finally {
        producingBranches.delete(branchKey);
        if (didMutateConfig) {
          activeSkillOverrides = Math.max(0, activeSkillOverrides - 1);
          const after = get();
          const currentSkills = after.config.selectiveSkills ?? [];
          const stillBranchConfig =
            after.config.teachingMode === branchMode && sameSkills(currentSkills, branchSkills);
          const leftBranch = after.doc.id !== notebookId || after.activeSessionId !== sessionId;
          if (activeSkillOverrides === 0 && stillBranchConfig && (!branchSucceeded || leftBranch)) {
            const viewing =
              after.doc.id === notebookId && after.activeSessionId !== sessionId
                ? (after.doc.sessions ?? []).find((session) => session.id === after.activeSessionId)
                : undefined;
            const viewingMode = viewing
              ? viewing.activeStage === 'none'
                ? 'general-chat'
                : viewing.teachingMode || 'canvas-step'
              : originalMode;
            await get().updateConfigPartial({
              teachingMode: viewingMode,
              selectiveSkills:
                !branchSucceeded ||
                after.doc.id !== notebookId ||
                (startedOnSessionId !== sessionId &&
                  after.activeSessionId === startedOnSessionId &&
                  originalMode === viewingMode)
                  ? originalSkills
                  : [],
            });
          }
        }
      }
    })();
    return true;
  };

  return {
    createStepBranch: async () => {
      const before = get();
      if (!before.activeSessionId || !canUseStepChat(before)) return null;
      const activeSession = (before.doc.sessions ?? []).find(
        (session) => session.id === before.activeSessionId,
      );
      if (!activeSession) return null;
      // A teaching-task is a real Step classroom too: its follow-ups fork that
      // lesson (not the top-level mainline) and stay isolated from the lesson.
      const parentId = classroomSessionIdOf(activeSession);
      if (!parentId) return null;
      const stepIndex =
        isStepBranchSession(activeSession)
          ? activeSession.viewState?.branchParentStepIndex ?? before.activeStepIndex
          : before.activeStepIndex;
      const previousView = captureSessionViewState(before);
      const flushed = syncWorkingStageIntoSession(before.doc, before.activeSessionId);
      const parent = (flushed.sessions ?? []).find((session) => session.id === parentId);
      if (!parent) return null;
      const branchCount = stepBranchesFor(flushed, parentId, stepIndex).length;
      const branchId = `br-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const parentStage =
        parent.stageData ?? createEmptySessionStageData(parent.id, parent.title);
      // A fork starts at the mainline Step the learner is currently reading. Keep
      // only snapshots up to that Step so opening the fork cannot auto-jump into a
      // newer mainline Step that predates this fork.
      const branchStage = structuredClone(parentStage) as SessionStageData;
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
          branchOriginStage: parent.activeStage,
          branchOriginTeachingMode: parent.teachingMode,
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
      // A slow fork must not reopen the drawer after exit or overwrite edits made
      // while the private history was being copied. openSession flushes the live view.
      const live = get();
      const stage = activeSession.activeStage;
      if (!canUseStepChat(live) || live.doc.id !== before.doc.id ||
          live.activeSessionId !== before.activeSessionId || live.activeStepIndex !== before.activeStepIndex ||
          live.stepExitVersion !== before.stepExitVersion ||
          live.doc.sessions?.find(session => session.id === live.activeSessionId)?.activeStage !== stage ||
          (isStageFileKind(stage) && live.doc.stageFileActiveIds?.[stage] !== before.doc.stageFileActiveIds?.[stage]) ||
          !live.doc.sessions?.some(session => session.id === parentId)) {
        await api.clearSessionState(before.doc.id, branchId).catch(error =>
          console.warn('[step] discarded fork cleanup failed:', error));
        return null;
      }
      set({ doc: { ...live.doc, sessions: [...live.doc.sessions, newBranch] } });
      await live.openSession(branchId, { preserveChrome: true });
      return branchId;
    },

    switchStepBranch: async (branchId) => {
      const before = get();
      if (!canUseStepChat(before) || branchId === before.activeSessionId) return;
      const target = (before.doc.sessions ?? []).find((session) => session.id === branchId);
      if (!target || !isStepBranchSession(target)) return;
      get().stopSpeaking();
      await get().openSession(branchId, { preserveChrome: true });
    },

    sendStepFollowup: async (prompt, attachments = []) => {
      const before = get();
      if (!canUseStepChat(before)) return;
      const activeSession = (before.doc.sessions ?? []).find(
        (session) => session.id === before.activeSessionId,
      );
      const branchId = isStepBranchSession(activeSession)
        ? before.activeSessionId : await before.createStepBranch();
      const current = get();
      if (!branchId || current.doc.id !== before.doc.id || current.activeSessionId !== branchId ||
          current.stepExitVersion !== before.stepExitVersion || !canUseStepChat(current)) return;
      if (get().autoCompleteSteps) get().setAutoCompleteSteps(false);
      if (get().autoAdvanceStep) get().setAutoAdvanceStep(false);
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

    startTeachingBranchInBackground: (sessionId) => {
      if (!sessionId) return;
      const before = get();
      const target = (before.doc.sessions ?? []).find((session) => session.id === sessionId);
      if (!target || !isTeachingBranchSession(target)) return;
      if (beginTeachingBranchProduction(sessionId)) {
        const title = target.viewState?.branchTitle?.trim() || target.title;
        get().showToast(`已开始后台制作支线「${title}」`);
      }
    },

    startAllQueuedTeachingBranches: (mainlineSessionId) => {
      if (!mainlineSessionId) return;
      const before = get();
      const queued = (before.doc.sessions ?? []).filter(
        (session) =>
          isTeachingBranchSession(session) &&
          session.viewState?.branchParentSessionId === mainlineSessionId &&
          session.viewState?.branchProduction === 'queued',
      );
      let started = 0;
      for (const branch of queued) {
        if (beginTeachingBranchProduction(branch.id)) started += 1;
      }
      if (started > 0) {
        get().showToast(
          started === 1
            ? `已开始后台制作支线「${queued[0]?.viewState?.branchTitle?.trim() || queued[0]?.title || '教学支线'}」`
            : `已并行启动 ${started} 条支线在后台制作`,
        );
      }
    },

    resetBranch: async (sessionId) => {
      const before = get();
      const nbId = before.doc.id;
      const branch = (before.doc.sessions ?? []).find((session) => session.id === sessionId);
      if (!branch || !isBranchSession(branch)) return false;
      const liveKey = sessionTurnKey(nbId, sessionId);
      if (isBranchProducing(branch, liveKey, before.runningTurns, before.prefillChat?.job.turnKey)) {
        before.showToast('这条支线正在运行，请等它完成后再重置');
        return false;
      }
      const kind = sessionBranchKind(branch);
      const parentId = branch.viewState?.branchParentSessionId ?? null;
      if (kind === 'step-followup' && !parentId) return false;
      const wasActive = before.activeSessionId === sessionId;
      if (wasActive && parentId) {
        // Flush/navigate away before replacing the snapshot, otherwise opening
        // another session would write the old branch view back over the reset.
        before.stopSpeaking();
        await before.openSession(parentId, { preserveChrome: true });
      }
      const current = get();
      if (current.doc.id !== nbId) {
        current.showToast('已切换笔记本，未重置支线');
        return false;
      }
      const parent = parentId
        ? (current.doc.sessions ?? []).find((session) => session.id === parentId)
        : undefined;
      const now = new Date().toISOString();
      const replacement =
        kind === 'teaching-task'
          ? buildResetTeachingBranch(branch, parent, now)
          : buildResetStepBranch(branch, parent, now);
      if (!replacement) {
        current.showToast('找不到这条支线所属的主线或原始 Step，无法重置');
        return false;
      }
      try {
        await api.clearSessionState(nbId, sessionId);
        if (kind === 'step-followup' && parentId) {
          // A fresh fork inherits the mainline model context again; old branch
          // reasoning/tool state must not leak into the reset conversation.
          await api.forkSessionState(nbId, parentId, sessionId);
        }
      } catch (error) {
        current.showToast(`重置支线失败：${String(error)}`);
        return false;
      }
      const latest = get();
      if (latest.doc.id !== nbId || !(latest.doc.sessions ?? []).some((s) => s.id === sessionId)) {
        return false;
      }
      get().mutateDocument((doc) => ({
        ...doc,
        sessions: (doc.sessions ?? []).map((session) =>
          session.id === sessionId ? replacement : session,
        ),
        examPapers: (doc.examPapers ?? []).filter((paper) => paper.sourceSessionId !== sessionId),
        ...(doc.examPaper?.sourceSessionId === sessionId ? { examPaper: null } : {}),
        schedules: (doc.schedules ?? []).filter((task) => task.sourceSessionId !== sessionId),
      }));
      set({ docUndoStack: [], docRedoStack: [] });
      const shownTitle = replacement.viewState?.branchTitle?.trim() || replacement.title;
      get().showToast(
        kind === 'teaching-task'
          ? `已重置教学支线「${shownTitle}」，重新进入即可开始制作`
          : `已重置追问支线「${shownTitle}」，将从原 Step 重新开始`,
      );
      return true;
    },
  };
};
