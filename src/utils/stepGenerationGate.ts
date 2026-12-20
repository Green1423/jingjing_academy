import type { StudySession } from '@/types/models';
import { isStepBranchSession } from './sessionBranches.ts';

/**
 * Single frontend gate shared by the Step bar and the store actions.
 * Branch kind is derived from the same helper the runtime uses; automatic
 * generation is forbidden inside Step follow-up forks. A teaching-task branch
 * is a separate delegated lesson and keeps its automatic classroom controls.
 */
export type AutoCompleteBlock = {
  code: 'branch' | 'not-step' | 'stage' | 'completed' | 'busy' | 'waiting';
  message: string;
};

export function automaticStepBlockMessage(
  session: Pick<StudySession, 'viewState'> | null | undefined,
  kind: 'advance' | 'complete' = 'complete',
): string | null {
  if (!isStepBranchSession(session)) return null;
  return kind === 'advance'
    ? '追问分支内不会自动推进，请使用左上角返回上一级'
    : '追问分支内不会自动推进或一键成图，请使用左上角返回上一级';
}

export function autoCompleteBlock(input: {
  session: Pick<StudySession, 'viewState'> | null | undefined;
  stepMode: boolean;
  isGraphStage: boolean;
  isCompleted: boolean;
  isBusy: boolean;
  isWaiting: boolean;
}): AutoCompleteBlock | null {
  const branch = automaticStepBlockMessage(input.session, 'complete');
  if (branch) return { code: 'branch', message: branch };
  if (!input.stepMode) return { code: 'not-step', message: '请先进入 Step 讲解，再使用「一键完成全图」' };
  if (!input.isGraphStage) return { code: 'stage', message: '「一键完成全图」仅支持画布 / 思维导图 / 数学画板' };
  if (input.isCompleted) return { code: 'completed', message: '本节讲解已完成 ✓' };
  if (input.isBusy) return { code: 'busy', message: '当前正在生成，请稍候再开启「一键完成全图」' };
  if (input.isWaiting) return { code: 'waiting', message: 'AI 正在等待你的作答或授权，请先完成交互' };
  return null;
}

/**
 * Follow-up branches may never trigger next-Step generation. A teaching-task
 * branch is a separate delegated lesson: autoplay, one-click completion and
 * manual Next all advance that lesson without touching the mainline.
 */
export function automaticTurnBlockMessage(input: {
  session: Pick<StudySession, 'viewState'> | null | undefined;
  isNextStep: boolean;
  requireStepCommit: boolean;
}): string | null {
  if (!input.isNextStep && !input.requireStepCommit) return null;
  return isStepBranchSession(input.session) ? automaticStepBlockMessage(input.session, 'advance') : null;
}
