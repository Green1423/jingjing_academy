import { useAcademyStore } from '@/store/useAcademyStore';
import { confirmAction } from '@/utils/confirmAction';
import { slideStepIds } from '@/utils/slideSteps';
import { getActiveStage } from '@/utils/stepFlow';

/** Both delete commands give the same warning before removing a recorded lecture. */
export async function removeSlide(index: number) {
  const { doc, activeSessionId, showToast } = useAcademyStore.getState();
  const frames = doc.slideDeck.frames;
  const frame = frames[index];
  if (!frame || frames.length <= 1) {
    showToast('至少需要保留 1 页幻灯片');
    return false;
  }
  const bound = getActiveStage(doc, activeSessionId) === 'slide'
    ? slideStepIds(frames, doc.steps).flatMap((id, i) => id === frame.id ? [i + 1] : []) : [];
  if (bound.length && !await confirmAction({
    title: '删除幻灯片和对应的 Step？',
    description: '第 ' + (index + 1) + ' 页「' + frame.title + '」的讲稿、动画和 Step ' + bound.join('、') + ' 将一起移除。',
    confirmLabel: '删除此页',
  })) return false;
  const state = useAcademyStore.getState();
  if (state.activeSessionId !== activeSessionId || state.doc.slideDeck.frames !== frames || state.doc.steps !== doc.steps ||
      state.isRunning || state.isThinking) {
    showToast('课件已变化或正在生成，请稍后重试');
    return false;
  }
  return state.mutateDocument(d => ({
    ...d, slideDeck: { ...d.slideDeck, frames: frames.filter((_, i) => i !== index) },
  }));
}
