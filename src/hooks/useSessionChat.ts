import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAcademyStore } from '@/store/useAcademyStore';
import { sessionTurnKey } from '@/store/documentHelpers';
import { timelineToolRowIds } from '@/utils/messageTimeline';
import { useFreshIds } from '@/utils/motion';
import { isChatRetryLabel } from '@/utils/retry';
import {
  isStepBranchSession, sessionBranchParentId, stepFollowupSurfaceIsEmpty,
  withoutInheritedStepBranchMessages,
} from '@/utils/sessionBranches';
import type { ChatDrawerItem, ComposerAttachment } from '@/types/models';
import { useChatScroll } from './useChatScroll';

const EMPTY: readonly ChatDrawerItem[] = [];

/** The mainline hall always talks to the classroom, including when returning from a Step. */
export function useSessionChat(input: string, setInput: (value: string) => void, hall = false) {
  const state = useAcademyStore(useShallow(s => {
    const activeSession = s.doc.sessions?.find(session => session.id === s.activeSessionId);
    const turnKey = sessionTurnKey(s.doc.id, s.activeSessionId);
    const prompt = s.retryPrompt;
    return {
      turnKey,
      activeSession,
      activeStepIndex: s.activeStepIndex,
      isStepFollowupMode: !hall && s.stepMode && s.activeStepIndex > 0,
      chatItems: s.chatItems,
      isRunning: s.isRunning,
      isThinking: s.isThinking,
      streamingAssistantId: s.streamingAssistantId,
      sendPrompt: s.sendPrompt,
      sendStepFollowup: s.sendStepFollowup,
      stopGeneration: s.stopGeneration,
      lessonNarrationPending: s.lessonNarrationPending,
      retryPrompt: prompt?.chat?.turnKey === turnKey && isChatRetryLabel(prompt.label) ? prompt : null,
    };
  }));
  const { activeSession, chatItems, isStepFollowupMode, isThinking } = state;
  const activeBranchParent = isStepBranchSession(activeSession) ? sessionBranchParentId(activeSession) : null;
  const branchPickerEmpty = stepFollowupSurfaceIsEmpty(activeSession, isStepFollowupMode);
  const displayedItems = useMemo(() => branchPickerEmpty
    ? EMPTY : withoutInheritedStepBranchMessages(activeSession, chatItems),
    [branchPickerEmpty, activeSession, chatItems]);
  const timelineRowIds = useMemo(() => timelineToolRowIds(displayedItems), [displayedItems]);
  const ids = useMemo(() => displayedItems.map(item => item.id), [displayedItems]);
  const freshMessageIds = useFreshIds(ids);
  const { scrollRef, resumeAutoFollow, handleScroll, showScrollDown } =
    useChatScroll(state.turnKey, displayedItems, isThinking);
  const handleSubmit = async (attachments: ComposerAttachment[] = []) => {
    if ((!input.trim() && attachments.length === 0) || state.isRunning) return;
    setInput('');
    resumeAutoFollow();
    if (isStepFollowupMode) await state.sendStepFollowup(input, attachments);
    else await state.sendPrompt(input, false, null, undefined, attachments);
  };
  const emptyMode: 'hall' | 'picker' | 'branch' | 'chat' = hall ? 'hall' : branchPickerEmpty ? 'picker' : activeBranchParent ? 'branch' : 'chat';
  return {
    ...state, activeBranchParent, emptyMode, displayedItems, timelineRowIds, freshMessageIds, handleSubmit,
    scrollRef, resumeAutoFollow, handleScroll, showScrollDown,
  };
}
