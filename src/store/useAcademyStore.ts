import { create } from 'zustand';
import type { AcademyStore } from './types';
import { createInitialState } from './initialState';
import { createAppActions } from './actions/appActions';
import { createNotebookActions } from './actions/notebookActions';
import { createSessionActions } from './actions/sessionActions';
import { createDocumentActions } from './actions/documentActions';
import { createCanvasActions } from './actions/canvasActions';
import { createConfigActions } from './actions/configActions';
import { createSpeechActions } from './actions/speechActions';
import { createStepActions } from './actions/stepActions';
import { createSendPromptAction } from './actions/sendPromptAction';
import { createConciergeActions } from './actions/conciergeActions';
import { createScheduleActions } from './actions/scheduleActions';
import { createExamCollectionActions } from './actions/examCollectionActions';
import { createNotebookTransferActions } from './actions/notebookTransferActions';
import { createRetryActions } from './actions/retryActions';
import { createMathBoardActions } from './actions/mathboardActions';
import { createBranchActions } from './actions/branchActions';
import { createLabActions } from './interactiveLab';
import * as api from '@/api/kernel';
import { flushTurnProgress } from './turnRecovery';
import { getCurrentWindow } from '@tauri-apps/api/window';

export type { AcademyStore };

/**
 * 学院 Store 入口：状态初值在 initialState.ts，动作按领域拆到 actions/ 下，
 * 在这里统一组合；各动作仍通过同一个 set/get 读写完整 AcademyStore。
 */
export const useAcademyStore = create<AcademyStore>((set, get) => {
  const ctx = { set, get };
  return {
    ...createInitialState(),
    ...createAppActions(ctx),
    ...createNotebookActions(ctx),
    ...createSessionActions(ctx),
    ...createDocumentActions(ctx),
    ...createCanvasActions(ctx),
    ...createConfigActions(ctx),
    ...createSpeechActions(ctx),
    ...createStepActions(ctx),
    ...createSendPromptAction(ctx),
    ...createConciergeActions(ctx),
  ...createScheduleActions(ctx),
  ...createExamCollectionActions(ctx),
  ...createNotebookTransferActions(ctx),
    ...createRetryActions(ctx),
    ...createMathBoardActions(ctx),
    ...createBranchActions(ctx),
    ...createLabActions(ctx),
  };
});

// Sidebar and keyboard navigation can leave a preview without using its back button.
useAcademyStore.subscribe((state, previous) => {
  if (previous.viewMode === 'lab' && state.viewMode !== 'lab' && state.labSelection) {
    useAcademyStore.setState({ labSelection: null, labReport: null });
  }
});

let lastSaveFailureNoticeAt = 0;
api.setSaveErrorListener((message) => {
  const now = Date.now();
  if (now - lastSaveFailureNoticeAt < 5000) return;
  lastSaveFailureNoticeAt = now;
  useAcademyStore.getState().showToast(message);
});

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  window.addEventListener('pagehide', () => {
    void flushTurnProgress();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void flushTurnProgress();
  });
  if (api.isTauriRuntime() && !/Android|iPhone|iPad/i.test(navigator.userAgent)) {
    let closing = false;
    const listener = getCurrentWindow().onCloseRequested(async event => {
      if (closing) {
        event.preventDefault();
        return;
      }
      closing = true;
      let timeout: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          flushTurnProgress(),
          new Promise(resolve => { timeout = setTimeout(resolve, 3000); }),
        ]);
      } finally {
        clearTimeout(timeout);
        closing = false;
      }
    });
    void listener.catch(error => console.warn('注册退出保存失败', error));
    import.meta.hot?.dispose(() => { void listener.then(unlisten => unlisten(), () => {}); });
  }
}
