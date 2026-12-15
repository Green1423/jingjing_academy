/** Step 模式与回合控制动作：进入/退出/跳转、自动推进与停止生成。（自 useAcademyStore.ts 原样拆分，动作体保持原逻辑） */
import * as api from '@/api/kernel';
import { conciergeTurnKey, sessionTurnKey } from '../documentHelpers';
import { patchSessionViewState } from '../sessionViewState';
import type { AcademyStore } from '../types';
import type { StoreActionContext } from '../actionContext';

export const createStepActions = ({ set, get }: StoreActionContext): Pick<
  AcademyStore,
  | 'setAutoAdvanceStep'
  | 'setAutoAdvanceCountdownSec'
  | 'enterStepMode'
  | 'exitStepMode'
  | 'jumpToStep'
  | 'stopGeneration'
> => ({
  setAutoAdvanceStep: (enabled) => {
    try {
      window.localStorage.setItem('jj_auto_advance_step', enabled ? '1' : '0');
    } catch {
      // ignore storage failure
    }
    set({
      autoAdvanceStep: enabled,
      ...(enabled ? {} : { autoAdvanceCountdownSec: null }),
    });
    get().showToast(
      enabled
        ? '已开启 Step 自动推进（按语音播完或文本阅读时长自动下一步）'
        : '已关闭 Step 自动推进',
    );
  },

  setAutoAdvanceCountdownSec: (autoAdvanceCountdownSec) => set({ autoAdvanceCountdownSec }),

  enterStepMode: () => {
    const { doc } = get();
    const lastSnap = doc.steps.length > 0 ? doc.steps[doc.steps.length - 1] : null;
    const focusPose = lastSnap?.focus.pose ?? 'explaining';
    const focusTargetCardId = lastSnap?.focus.targetCardId ?? doc.cards[0]?.id ?? null;
    const focusBubble = lastSnap
      ? lastSnap.focus.bubble ?? '点击「下一步」继续实时单步推演。'
      : '准备好了！点「下一步」我会一步步在画布上带你推导，不会一次性刷屏。';
    const lessonCompleted = Boolean(lastSnap?.isFinal);
    const lessonNextSuggestions = lastSnap?.nextSuggestions ?? [];
    set((s) => ({
      stepMode: true,
      sidebarOpen: false, // 聚光灯入场自动折叠左侧栏
      activeTab: 'canvas',
      focusPose,
      focusTargetCardId,
      focusBubble,
      activeStepIndex: doc.steps.length,
      lessonCompleted,
      lessonNextSuggestions,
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

  exitStepMode: () => {
    set((s) => ({
      stepMode: false,
      sidebarOpen: typeof window !== 'undefined' ? window.innerWidth >= 768 : true,
      activeBranchStep: null,
      focusPose: 'idle',
      focusBubble: null,
      handoverActive: false,
      handoverTitle: null,
      handoverQuestions: [],
      socraticModalOpen: false,
      lessonCompleted: false,
      lessonNextSuggestions: [],
      ...(s.activeSessionId
        ? {
            doc: patchSessionViewState(s.doc, s.activeSessionId, {
              stepMode: false,
              focusPose: 'idle',
              focusBubble: null,
              handoverActive: false,
              handoverTitle: null,
              handoverQuestions: [],
              socraticModalOpen: false,
              lessonCompleted: false,
              lessonNextSuggestions: [],
            }),
          }
        : {}),
    }));
  },

  jumpToStep: (stepIndex) => {
    const snap = get().doc.steps.find((s) => s.stepIndex === stepIndex);
    if (!snap) return;
    set((s) => ({
      activeStepIndex: stepIndex,
      focusTargetCardId: snap.focus.targetCardId ?? null,
      focusPose: snap.focus.pose,
      focusBubble: snap.focus.bubble ?? snap.summary,
      lessonCompleted: Boolean(snap.isFinal),
      lessonNextSuggestions: snap.nextSuggestions ?? [],
      doc: (() => {
        const next = { ...s.doc, cards: snap.cards, edges: snap.edges };
        return s.activeSessionId
          ? patchSessionViewState(next, s.activeSessionId, {
              activeStepIndex: stepIndex,
              focusTargetCardId: snap.focus.targetCardId ?? null,
              focusPose: snap.focus.pose,
              focusBubble: snap.focus.bubble ?? snap.summary,
              lessonCompleted: Boolean(snap.isFinal),
              lessonNextSuggestions: snap.nextSuggestions ?? [],
            })
          : next;
      })(),
    }));
  },

  stopGeneration: async (explicitTurnKey) => {
    const state = get();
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
      const isStoppingSession = !targetKey || targetKey.startsWith('session:');
      const isStoppingConcierge = !targetKey || targetKey.startsWith('concierge:');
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
  },
});
