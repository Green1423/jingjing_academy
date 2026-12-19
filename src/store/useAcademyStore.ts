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
import * as api from '@/api/kernel';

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
  };
});

let lastSaveFailureNoticeAt = 0;
api.setSaveErrorListener((message) => {
  const now = Date.now();
  if (now - lastSaveFailureNoticeAt < 5000) return;
  lastSaveFailureNoticeAt = now;
  useAcademyStore.getState().showToast(message);
});

// Do not lose the 40 ms coalescing window when the app is backgrounded or
// closed. `flushDocumentSaves` writes only the newest pending snapshot.
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  window.addEventListener('pagehide', () => {
    void api.flushDocumentSaves();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void api.flushDocumentSaves();
  });
}
