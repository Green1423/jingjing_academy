/** Step 模式与回合控制动作：进入/退出/跳转、自动推进与停止生成。（自 useAcademyStore.ts 原样拆分，动作体保持原逻辑） */
import * as api from '@/api/kernel';
import { conciergeTurnKey, sessionTurnKey, syncWorkingStageIntoSession } from '../documentHelpers';
import { normalizeMathBoard } from '@/utils/mathboard/spec';
import { narrationBeatsFromFocus } from '@/utils/narration';
import { patchSessionViewState } from '../sessionViewState';
import { getActiveStage, isGraphStepStage, isStepCompletedNow } from '@/utils/stepFlow';
import { isStepBranchSession, sessionBranchParentId } from '@/utils/sessionBranches';
import { autoCompleteBlock, automaticStepBlockMessage } from '@/utils/stepGenerationGate';
import { MAINLINE_THREE_TIER_LOCK_MESSAGE, mainlineHasThreeTierBranches } from '@/utils/mainlineBranchPolicy';
import {
  deleteStepSnapshot,
  moveStepSnapshot,
  reconcileStepEditView,
} from '@/utils/stepEdit';
import type { AcademyStore } from '../types';
import type { StoreActionContext } from '../actionContext';

export const createStepActions = ({ set, get }: StoreActionContext): Pick<
  AcademyStore,
  | 'setAutoAdvanceStep'
  | 'applyStepCandidate'
  | 'setAutoAdvanceCountdownSec'
  | 'setAutoAdvanceNarrationPage'
  | 'setAutoCompleteSteps'
  | 'enterStepMode'
  | 'exitStepMode'
  | 'jumpToStep'
  | 'moveStep'
  | 'deleteStep'
  | 'stopGeneration'
> => ({
  applyStepCandidate: (update) => {
    set((s) => {
      const current = s.stepCandidate;
      const pending = s.pendingStepPrefetch;
      const sameScope = (entry: { notebookId: string; sessionId: string | null } | null) =>
        Boolean(entry && entry.notebookId === update.notebookId && entry.sessionId === update.sessionId);
      const isCurrentView =
        update.notebookId === s.doc.id && update.sessionId === s.activeSessionId;
      if (update.state === 'queued') {
        if (!isCurrentView) return {};
        if (
          (sameScope(current) && current && update.jobId < current.jobId) ||
          (sameScope(pending) && pending && update.jobId < pending.jobId)
        ) {
          return {};
        }
        // A queued replacement owns the one placeholder; any previous ready
        // candidate is stale and must no longer look clickable.
        return { stepCandidate: null, pendingStepPrefetch: update };
      }
      if (
        (sameScope(current) && current && update.jobId < current.jobId) ||
        (sameScope(pending) && pending && update.jobId < pending.jobId)
      ) {
        return {};
      }
      if (!isCurrentView) {
        // Terminal events may still retire our own stale candidate after switching
        // away from the session that started it.
        if (update.state === 'discarded' || update.state === 'consumed') {
          return {
            stepCandidate: current && sameScope(current) && current.jobId === update.jobId ? null : current,
            pendingStepPrefetch: pending && pending.jobId === update.jobId ? null : pending,
          };
        }
        return {};
      }
      if (update.state === 'discarded' || update.state === 'consumed') {
        // Never let a late terminal event for an older job clear a newer preview.
        const clearCandidate = !current || current.jobId <= update.jobId;
        return {
          stepCandidate: clearCandidate ? null : current,
          pendingStepPrefetch: pending?.jobId === update.jobId ? null : pending,
        };
      }
      // Only a fully committed next Step becomes visible, and only as metadata.
      if (update.state !== 'ready') return {};
      return {
        stepCandidate: { ...update, receivedAt: Date.now() },
        pendingStepPrefetch: pending?.jobId === update.jobId ? null : pending,
      };
    });
  },
  setAutoAdvanceStep: (enabled) => {
    const current = get();
    if (enabled && mainlineHasThreeTierBranches(current.doc, current.activeSessionId)) {
      current.showToast(MAINLINE_THREE_TIER_LOCK_MESSAGE);
      return;
    }
    const active = (current.doc.sessions ?? []).find(
      (session) => session.id === current.activeSessionId,
    );
    const branchAdvanceBlock = enabled ? automaticStepBlockMessage(active, 'advance') : null;
    if (branchAdvanceBlock) {
      current.showToast(branchAdvanceBlock);
      return;
    }
    try {
      window.localStorage.setItem('jj_auto_advance_step', enabled ? '1' : '0');
    } catch {
      // ignore storage failure
    }
    set({
      autoAdvanceStep: enabled,
      ...(enabled ? {} : { autoAdvanceCountdownSec: null, autoAdvanceNarrationPage: null }),
    });
    get().showToast(
      enabled
        ? '已开启 Step 自动推进（按语音播完或文本阅读时长自动下一步）'
        : '已关闭 Step 自动推进',
    );
  },

  setAutoAdvanceCountdownSec: (autoAdvanceCountdownSec) => set({ autoAdvanceCountdownSec }),
  setAutoAdvanceNarrationPage: (autoAdvanceNarrationPage) => {
    if (get().autoAdvanceNarrationPage === autoAdvanceNarrationPage) return;
    set({ autoAdvanceNarrationPage });
  },

  /**
   * 「一键完成全图」开关：仅画布 / 导图 Step 模式可用。
   * 真正的推进由 StepAutoController 复用现有单步 sendPrompt 循环完成，
   * 不绕过单卡 / 单节点节奏护栏，也不调用任何批量生成后端开关。
   */
  setAutoCompleteSteps: (enabled, options) => {
    const state = get();
    if (enabled && mainlineHasThreeTierBranches(state.doc, state.activeSessionId)) {
      if (!options?.silent) state.showToast(MAINLINE_THREE_TIER_LOCK_MESSAGE);
      return;
    }
    if (enabled) {
      const active = (state.doc.sessions ?? []).find(
        (session) => session.id === state.activeSessionId,
      );
      const stage = getActiveStage(state.doc, state.activeSessionId);
      const block = autoCompleteBlock({
        session: active,
        stepMode: state.stepMode,
        isGraphStage: isGraphStepStage(stage),
        isCompleted: isStepCompletedNow(state.doc, state.activeStepIndex, state.lessonCompleted),
        isBusy: state.isRunning || state.isThinking,
        isWaiting: Boolean(state.handoverActive || state.pendingQuestion || state.pendingApproval),
      });
      if (block) {
        if (!options?.silent) state.showToast(block.message);
        return;
      }
    }
    if (enabled) {
      // 「一键完成全图」只先产出逐 Step 的讲稿与图表，不在生成期间朗读。
      get().stopSpeaking();
    }
    set({
      autoCompleteSteps: enabled,
      ...(enabled ? { autoAdvanceCountdownSec: null } : {}),
    });
    if (!options?.silent) {
      get().showToast(
        enabled
          ? '已开启「一键完成全图」：仍按单卡 / 单节点节奏自动推进，可随时停止'
          : '已停止「一键完成全图」',
      );
    }
  },

  enterStepMode: () => {
    const { doc } = get();
    if (mainlineHasThreeTierBranches(doc, get().activeSessionId)) {
      get().showToast(MAINLINE_THREE_TIER_LOCK_MESSAGE);
      return;
    }
    get().stopSpeaking();
    const lastSnap = doc.steps.length > 0 ? doc.steps[doc.steps.length - 1] : null;
    const focusPose = lastSnap?.focus.pose ?? 'explaining';
    const focusTargetCardId = lastSnap?.focus.targetCardId ?? doc.cards[0]?.id ?? null;
    const focusBubble = lastSnap
      ? lastSnap.focus.bubble ?? '点击「下一步」继续实时单步推演。'
      : '准备好了！点「下一步」我会一步步在画布上带你推导，不会一次性刷屏。';
    const lessonCompleted = Boolean(lastSnap?.isFinal);
    const lessonNextSuggestions = lastSnap?.nextSuggestions ?? [];
    const focusBeats = lastSnap
      ? narrationBeatsFromFocus(lastSnap.focus, {
          targetCardId: focusTargetCardId,
          pose: focusPose,
          bubble: focusBubble,
        })
      : [{ targetCardId: focusTargetCardId, pose: 'explaining' as const, bubble: focusBubble }];
    set((s) => ({
      stepMode: true,
      sidebarOpen: false, // 聚光灯入场自动折叠左侧栏
      activeTab: getActiveStage(s.doc, s.activeSessionId) === 'math' ? 'math' : 'canvas',
      focusPose,
      focusTargetCardId,
      focusBubble,
      focusBeats,
      activeStepIndex: doc.steps.length,
      lessonCompleted,
      lessonNextSuggestions,
      autoCompleteSteps: false,
      autoAdvanceStep: false,
      autoAdvanceCountdownSec: null,
      lessonNarrationPending: false,
      // Step mode changes the meaning of canvas edits; stale pre-Step history cannot be
      // replayed safely against the new step view.
      docUndoStack: [],
      docRedoStack: [],
      ...(s.activeSessionId
        ? {
            doc: patchSessionViewState(s.doc, s.activeSessionId, {
              stepMode: true,
              activeStepIndex: doc.steps.length,
              focusPose,
              focusTargetCardId,
              focusBubble,
              lessonCompleted,
              lessonNextSuggestions,
            }),
          }
        : {}),
    }));
  },

  exitStepMode: async () => {
    const before = get();
    const activeSession = (before.doc.sessions ?? []).find(
      (session) => session.id === before.activeSessionId,
    );
    const parentId = isStepBranchSession(activeSession)
      ? sessionBranchParentId(activeSession)
      : null;
    if (parentId) {
      // Exiting Step mode always returns to the full mainline conversation,
      // never to the hidden follow-up fork that happens to be active.
      await before.openSession(parentId, { preserveChrome: true });
    }
    get().stopSpeaking();
    set((s) => {
      let latestStep = s.doc.steps[0];
      for (const step of s.doc.steps) {
        if (!latestStep || step.stepIndex > latestStep.stepIndex) latestStep = step;
      }
      // jumpToStep replaces the working graph with an earlier snapshot. If
      // the user then leaves Step mode, keep that snapshot as the working
      // document only if it is already the latest one. Otherwise the later
      // nodes/cards (and the full graph they form) stay swallowed forever.
      let doc = s.doc;
      if (latestStep && s.activeStepIndex < latestStep.stepIndex) {
        const restoredBoard = latestStep.mathBoard
          ? normalizeMathBoard(latestStep.mathBoard, s.doc.title)
          : undefined;
        const restored = {
          ...s.doc,
          cards: latestStep.cards,
          edges: latestStep.edges,
          ...(latestStep.mindmap ? { mindmap: latestStep.mindmap } : {}),
          ...(restoredBoard ? { mathBoard: restoredBoard } : {}),
        };
        doc = s.activeSessionId
          ? syncWorkingStageIntoSession(restored, s.activeSessionId)
          : restored;
      }
      const activeStepIndex = latestStep ? latestStep.stepIndex : s.activeStepIndex;
      if (s.activeSessionId) {
        doc = patchSessionViewState(doc, s.activeSessionId, {
          stepMode: false,
          activeStepIndex,
          focusPose: 'idle',
          focusBubble: null,
          handoverActive: false,
          handoverTitle: null,
          handoverQuestions: [],
          socraticModalOpen: false,
          lessonCompleted: false,
          lessonNextSuggestions: [],
        });
      }
      return {
        stepMode: false,
        sidebarOpen: typeof window !== 'undefined' ? window.innerWidth >= 768 : true,
        activeBranchStep: null,
        focusPose: 'idle',
        focusBubble: null,
        focusBeats: [],
        handoverActive: false,
        handoverTitle: null,
        handoverQuestions: [],
        socraticModalOpen: false,
        lessonCompleted: false,
        lessonNextSuggestions: [],
        autoCompleteSteps: false,
        autoAdvanceStep: false,
        autoAdvanceCountdownSec: null,
        lessonNarrationPending: false,
        docUndoStack: [],
        docRedoStack: [],
        activeStepIndex,
        doc,
      };
    });
    // Restoring the latest snapshot above is a document mutation too: keep it
    // durable in case the user closes the app before making another edit.
    void api.saveDocument(get().doc);
  },

  jumpToStep: (stepIndex) => {
    const snap = get().doc.steps.find((s) => s.stepIndex === stepIndex);
    if (!snap) return;
    const focusBeats = narrationBeatsFromFocus(snap.focus, {
      targetCardId: snap.focus.targetCardId ?? null,
      pose: snap.focus.pose,
      bubble: snap.focus.bubble ?? snap.summary,
    });
    // Time travel replaces the working stage with a snapshot; any prior undo entry
    // belongs to another step and would silently desync activeStepIndex/view.
    get().stopSpeaking();
    set((s) => ({
      activeStepIndex: stepIndex,
      lessonNarrationPending: false,
      docUndoStack: [],
      docRedoStack: [],
      focusTargetCardId: snap.focus.targetCardId ?? null,
      focusPose: snap.focus.pose,
      focusBubble: snap.focus.bubble ?? snap.summary,
      focusBeats,
      lessonCompleted: Boolean(snap.isFinal),
      lessonNextSuggestions: snap.nextSuggestions ?? [],
      doc: (() => {
        // Time travel: restore the math board stored in the snapshot (when present).
        const restoredBoard = snap.mathBoard ? normalizeMathBoard(snap.mathBoard, s.doc.title) : undefined;
        const base = {
          ...s.doc,
          cards: snap.cards,
          edges: snap.edges,
          ...(snap.mindmap ? { mindmap: snap.mindmap } : {}),
          ...(restoredBoard ? { mathBoard: restoredBoard } : {}),
        };
        const synced = s.activeSessionId ? syncWorkingStageIntoSession(base, s.activeSessionId) : base;
        return s.activeSessionId
          ? patchSessionViewState(synced, s.activeSessionId, {
              activeStepIndex: stepIndex,
              focusTargetCardId: snap.focus.targetCardId ?? null,
              focusPose: snap.focus.pose,
              focusBubble: snap.focus.bubble ?? snap.summary,
              lessonCompleted: Boolean(snap.isFinal),
              lessonNextSuggestions: snap.nextSuggestions ?? [],
            })
          : synced;
      })(),
    }));
  },

  moveStep: (stepIndex, newIndex) => {
    const state = get();
    if (mainlineHasThreeTierBranches(state.doc, state.activeSessionId)) {
      state.showToast(MAINLINE_THREE_TIER_LOCK_MESSAGE);
      return false;
    }
    if (state.isRunning || state.isThinking) {
      state.showToast('正在生成讲解，请稍候再移动 Step');
      return false;
    }
    if (stepIndex === newIndex || newIndex < 1 || newIndex > state.doc.steps.length) {
      return false;
    }
    const before = state.doc.steps;
    if (!before.some((step) => step.stepIndex === stepIndex)) {
      state.showToast('没有找到要移动的 Step');
      return false;
    }
    const after = moveStepSnapshot(before, stepIndex, newIndex);
    const patch = reconcileStepEditView(before, after, {
      stepMode: state.stepMode,
      activeStepIndex: state.activeStepIndex,
      focusTargetCardId: state.focusTargetCardId,
      focusPose: state.focusPose,
      focusBubble: state.focusBubble,
      lessonCompleted: state.lessonCompleted,
      lessonNextSuggestions: state.lessonNextSuggestions,
    });
    get().mutateDocument((doc) => {
      const next = { ...doc, steps: after };
      return state.activeSessionId
        ? patchSessionViewState(next, state.activeSessionId, patch)
        : next;
    });
    set({
      ...patch,
      stepCandidate: null,
      autoCompleteSteps: false,
      autoAdvanceCountdownSec: null,
      lessonNarrationPending: false,
    });
    get().showToast(`已把 Step ${stepIndex} 移到第 ${newIndex} 位，并重排 Step 编号`);
    return true;
  },

  deleteStep: (stepIndex) => {
    const state = get();
    if (mainlineHasThreeTierBranches(state.doc, state.activeSessionId)) {
      state.showToast(MAINLINE_THREE_TIER_LOCK_MESSAGE);
      return false;
    }
    if (state.isRunning || state.isThinking) {
      state.showToast('正在生成讲解，请稍候再删除 Step');
      return false;
    }
    const before = state.doc.steps;
    if (!before.some((step) => step.stepIndex === stepIndex)) {
      state.showToast('没有找到要删除的 Step');
      return false;
    }
    const after = deleteStepSnapshot(before, stepIndex);
    const patch = reconcileStepEditView(before, after, {
      stepMode: state.stepMode,
      activeStepIndex: state.activeStepIndex,
      focusTargetCardId: state.focusTargetCardId,
      focusPose: state.focusPose,
      focusBubble: state.focusBubble,
      lessonCompleted: state.lessonCompleted,
      lessonNextSuggestions: state.lessonNextSuggestions,
    });
    get().mutateDocument((doc) => {
      const next = { ...doc, steps: after };
      return state.activeSessionId
        ? patchSessionViewState(next, state.activeSessionId, patch)
        : next;
    });
    set({
      ...patch,
      stepCandidate: null,
      autoCompleteSteps: false,
      autoAdvanceCountdownSec: null,
      lessonNarrationPending: false,
    });
    get().showToast(`已删除 Step ${stepIndex}，并重排剩余 Step 编号`);
    return true;
  },

  stopGeneration: async (explicitTurnKey) => {
    const state = get();
    const wasAutoCompleting = state.autoCompleteSteps;
    const foregroundTurnKeyOf = (s: typeof state): string | null =>
      s.viewMode === 'session' && s.activeSessionId
        ? sessionTurnKey(s.doc.id, s.activeSessionId)
        : s.viewMode === 'hub'
          ? conciergeTurnKey(s.doc.id, s.doc.activeConciergeSessionId)
          : null;
    // 手动暂停必须立刻取消「一键完成全图」，避免回合结束后控制器再次自动触发下一步。
    const stopsCurrentAuto = !explicitTurnKey || explicitTurnKey === foregroundTurnKeyOf(state);
    if (wasAutoCompleting && stopsCurrentAuto) {
      set({ autoCompleteSteps: false, autoAdvanceCountdownSec: null });
    }
    const targetKey =
      explicitTurnKey ??
      (state.viewMode === 'session' && state.activeSessionId
        ? sessionTurnKey(state.doc.id, state.activeSessionId)
        : state.viewMode === 'hub'
          ? conciergeTurnKey(state.doc.id, state.doc.activeConciergeSessionId)
          : null);
    await api.cancelAgentTurn(targetKey);
    set((s) => {
      const nextRunning = { ...s.runningTurns };
      const nextThinking = { ...s.thinkingTurns };
      const nextStreaming = { ...s.streamingMsgByTurn };
      if (targetKey) {
        delete nextRunning[targetKey];
        delete nextThinking[targetKey];
        delete nextStreaming[targetKey];
      } else {
        for (const k of Object.keys(nextRunning)) delete nextRunning[k];
        for (const k of Object.keys(nextThinking)) delete nextThinking[k];
        for (const k of Object.keys(nextStreaming)) delete nextStreaming[k];
      }
      const foregroundKey = foregroundTurnKeyOf(s);
      const isStoppingSession = !targetKey || targetKey === foregroundKey && targetKey.startsWith('session:');
      const isStoppingConcierge = !targetKey || targetKey === foregroundKey && targetKey.startsWith('concierge:');
      return {
        runningTurns: nextRunning,
        thinkingTurns: nextThinking,
        streamingMsgByTurn: nextStreaming,
        ...(isStoppingSession
          ? {
              isRunning: false,
              runningSessionId: null,
              isThinking: false,
              streamingAssistantId: null,
              focusPose: 'idle' as const,
            }
          : {}),
        ...(isStoppingConcierge ? { conciergeRunning: false } : {}),
      };
    });
    if (wasAutoCompleting && stopsCurrentAuto) {
      get().showToast('已停止「一键完成全图」');
    }
  },
});
