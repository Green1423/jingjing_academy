import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAcademyStore } from '@/store/useAcademyStore';
import { sessionTurnKey } from '@/store/documentHelpers';
import { mergeNextPrefill, prefillMatchesVisibleClassroom, prefillPairPrefix, withoutMatchingPrefill } from '@/store/prefillChat';
import { timelineToolRowIds } from '@/utils/messageTimeline';
import { useFreshIds } from '@/utils/motion';
import { isChatRetryLabel } from '@/utils/retry';
import {
  isStepBranchSession, sessionBranchParentId, stepChatIndex, stepFollowupSurfaceIsEmpty,
  withoutInheritedStepBranchMessages,
} from '@/utils/sessionBranches';
import type { ChatDrawerItem, ComposerAttachment } from '@/types/models';
import { useChatScroll } from './useChatScroll';

const EMPTY: readonly ChatDrawerItem[] = [];

/** The mainline hall always talks to the classroom, including when returning from a Step. */
export function useSessionChat(input: string, setInput: (value: string) => void, hall = false) {
  const activeStepIndex = useAcademyStore(s => stepChatIndex(s, hall));
  const isStepFollowupMode = activeStepIndex > 0;
  const state = useAcademyStore(useShallow(s => {
    const activeSession = s.doc.sessions?.find(session => session.id === s.activeSessionId);
    const turnKey = sessionTurnKey(s.doc.id, s.activeSessionId);
    const prompt = s.retryPrompt;
    return {
      turnKey,
      activeSession,
      chatItems: s.chatItems,
      nextPrefix: s.isRunning && s.streamingAssistantId && !isStepFollowupMode && !hall
        ? prefillPairPrefix(s) : null,
      prefill: !hall && !isStepFollowupMode && s.prefillChat &&
        prefillMatchesVisibleClassroom(s, s.prefillChat) && !isStepBranchSession(activeSession)
        ? s.prefillChat : null,
      isRunning: s.isRunning,
      isThinking: s.isThinking,
      streamingAssistantId: s.streamingAssistantId,
      stopGeneration: s.stopGeneration,
      lessonNarrationPending: s.lessonNarrationPending,
      retryPrompt: prompt?.chat?.turnKey === turnKey && isChatRetryLabel(prompt.label) ? prompt : null,
    };
  }));
  const { activeSession, chatItems, isThinking, prefill } = state;
  const activeBranchParent = isStepFollowupMode && isStepBranchSession(activeSession)
    ? sessionBranchParentId(activeSession) : null;
  const branchPickerEmpty = stepFollowupSurfaceIsEmpty(activeSession, isStepFollowupMode);
  const displayedItems = useMemo(() => {
    if (branchPickerEmpty) return EMPTY;
    if (!prefill) {
      const rows = state.nextPrefix && state.streamingAssistantId
        ? mergeNextPrefill(chatItems, state.streamingAssistantId, state.nextPrefix, true) : chatItems;
      return withoutInheritedStepBranchMessages(activeSession, rows);
    }
    const history = withoutMatchingPrefill(chatItems, prefill.prefix, prefill.job.prompt);
    return [...history, prefill.user, prefill.assistant];
  }, [branchPickerEmpty, activeSession, chatItems, prefill, state.nextPrefix, state.streamingAssistantId]);
  const timelineRowIds = useMemo(() => timelineToolRowIds(displayedItems), [displayedItems]);
  // Keep track of existing classroom messages even while the picker hides them.
  const ids = useMemo(() => chatItems.map(item => item.id), [chatItems]);
  const freshMessageIds = useFreshIds(ids);
  const thread = isStepFollowupMode ? `${state.turnKey}:step:${activeStepIndex}` : state.turnKey;
  const { scrollRef, resumeAutoFollow, handleScroll, showScrollDown } =
    useChatScroll(thread, displayedItems, isThinking);
  const sendMessage = async (suggestion?: string, attachments: ComposerAttachment[] = []) => {
    const text = suggestion ?? input;
    if (!text.trim() && attachments.length === 0) return;
    const live = useAcademyStore.getState();
    if (live.isRunning || state.turnKey !== sessionTurnKey(live.doc.id, live.activeSessionId) ||
        activeStepIndex !== stepChatIndex(live, hall)) return;
    if (suggestion === undefined) setInput('');
    resumeAutoFollow();
    if (isStepFollowupMode) await live.sendStepFollowup(text, attachments);
    else await live.sendPrompt(text, false, null, undefined, attachments);
  };
  const handleSubmit = (attachments?: ComposerAttachment[]) => sendMessage(undefined, attachments);
  const emptyMode: 'hall' | 'picker' | 'branch' | 'chat' = hall ? 'hall' : branchPickerEmpty ? 'picker' : activeBranchParent ? 'branch' : 'chat';
  const placeholder = {
    hall: '继续与主线讨论课程安排、教学任务或下一步…',
    picker: `输入问题，创建 Step ${activeStepIndex} 追问分支...`,
    branch: `继续追问 Step ${activeStepIndex}...`,
    chat: '输入学习问题或指令，Enter 发送，用 + 添加附件或资料',
  }[emptyMode];
  return {
    ...state, activeStepIndex, isStepFollowupMode, activeBranchParent, thread, emptyMode, placeholder,
    displayedItems, timelineRowIds, freshMessageIds, handleSubmit, sendMessage,
    scrollRef, resumeAutoFollow, handleScroll, showScrollDown,
  };
}
