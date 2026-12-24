import { LoadingStatus } from './LoadingStatus';
import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  ArrowDown,
  Check,
  Copy,
  DraftingCompass,
  FileCheck2,
  GitFork,
  Layers,
  LayoutGrid,
  NotebookPen,
  Presentation,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { ThinkingDots } from '@/components/ui/ThinkingDots';
import { useNarrowViewport } from '@/hooks/useViewportProfile';
import { usePanelPresence } from '@/utils/motion';
import { ChatDrawer } from '@/components/ChatDrawer';
import { StageFooter } from '@/components/StageFooter';
import { StepAutoController } from '@/components/StepAutoController';
import { StepBranchSwitcher } from '@/components/StepBranchSwitcher';
import { TeachingBranchLinks } from '@/components/TeachingBranchLinks';
import { InlineMath } from '@/components/MathMarkdown';
import { UnifiedComposer } from '@/components/UnifiedComposer';
import { AskUserCard } from '@/components/AskUserCard';
import { SwarmPanel } from '@/components/SwarmPanel';
import { MessageAttachmentsRow } from '@/components/MessageAttachmentsRow';
import { SessionArtifactsBar } from '@/components/SessionArtifactsBar';
import { MainlineHall } from '@/components/MainlineHall';
import { AssistantTimeline, ChatEmptyState, ChatToolRow, MessageRetryButton } from '@/components/ChatRecordParts';
import { useSessionChat } from '@/hooks/useSessionChat';
import type { StageKind } from '@/types/models';
import { isStageFileKind } from '@/utils/stageFiles';
import { isMainlineWithBranches } from '@/utils/mainlineHall';
import { SHADOW_CLASSES } from '@/theme/palette';
import { useCopyFeedback } from '@/hooks/useCopyFeedback';

const CanvasWorkspace = lazy(() =>
  import('@/components/CanvasWorkspace').then((m) => ({ default: m.CanvasWorkspace })),
);
const MindmapView = lazy(() =>
  import('@/components/MindmapView').then((m) => ({ default: m.MindmapView })),
);
const SlideEditorView = lazy(() =>
  import('@/components/SlideEditorView').then((m) => ({ default: m.SlideEditorView })),
);
const FlashcardStageView = lazy(() =>
  import('@/components/FlashcardStageView').then((m) => ({ default: m.FlashcardStageView })),
);
const NoteEditorView = lazy(() =>
  import('@/components/NoteEditorView').then((m) => ({ default: m.NoteEditorView })),
);
const MathBoardView = lazy(() =>
  import('@/components/mathboard/MathBoardStage').then((m) => ({ default: m.MathBoardStage })),
);

const STAGE_META: Record<Exclude<StageKind, 'none'>, { label: string; icon: React.ReactNode }> = {
  canvas: { label: '自由画布 · Step 推演', icon: <LayoutGrid className="w-4 h-4" /> },
  mindmap: { label: '思维导图 · 逐层建构', icon: <GitFork className="w-4 h-4" /> },
  slide: { label: 'Slide · 分镜讲解', icon: <Presentation className="w-4 h-4" /> },
  exam: { label: '互动试题 · 测验评卷', icon: <FileCheck2 className="w-4 h-4" /> },
  flashcard: { label: '知识小卡 · 百词斩背诵', icon: <Layers className="w-4 h-4" /> },
  note: { label: 'Markdown 笔记 · 编辑', icon: <NotebookPen className="w-4 h-4" /> },
  math: { label: '数学画板 · 2D 作图', icon: <DraftingCompass className="w-4 h-4" /> },
};

/**
 * Standard AI Conversation Panel used when AI hasn't launched a teaching stage yet,
 * OR on mobile when the user switches to the "对话" pane of an active session.
 */
const InlineSessionChat: React.FC<{ activeStage: StageKind; hall?: boolean }> = ({ activeStage, hall = false }) => {
  const [input, setInput] = useState('');
  const {
    activeSession, isRunning, isThinking, streamingAssistantId, retryPrompt,
    lessonNarrationPending, isStepFollowupMode, activeStepIndex, activeBranchParent,
    emptyMode, handleSubmit, displayedItems, timelineRowIds, freshMessageIds,
    scrollRef, handleScroll, resumeAutoFollow, showScrollDown,
    sendStepFollowup, sendPrompt, stopGeneration,
    turnKey,
  } = useSessionChat(input, setInput, hall);
  const { focusPose, speakText, setMobileSessionPane } = useAcademyStore(useShallow(s => ({
    focusPose: s.focusPose, speakText: s.speakText, setMobileSessionPane: s.setMobileSessionPane,
  })));
  const { copiedId, handleCopy } = useCopyFeedback(turnKey);

  const formatTime = (iso: string) => {
    try {
      const d = new Date(iso);
      return `${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    } catch {
      return '';
    }
  };


  return (
    <div className="w-full h-full flex flex-col bg-[var(--md-sys-color-surface)] overflow-hidden relative">
      {!hall && isStepFollowupMode && <StepBranchSwitcher />}
      {/* Centered Gemini-style Conversation Stream */}
      <div className="relative flex-1 min-h-0">
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className="h-full overflow-y-auto scroll-pb-14 px-3.5 md:px-6 py-5"
        >
        <div className="max-w-3xl mx-auto space-y-5">
          {!displayedItems.length && <ChatEmptyState mode={emptyMode} step={activeStepIndex} />}
          {displayedItems.map((item) => {
            if (item.role === 'tool') {
              if (timelineRowIds.has(item.id)) return null;
              return <ChatToolRow key={item.id} toolName={item.toolName ?? 'tool'} text={item.text} isError={item.isError} />;
            }

            if (item.role === 'user') {
              return (
                <div
                  key={item.id}
                  data-ctx-msg-id={item.id}
                  data-ctx-msg-text={item.text}
                  className="flex flex-col items-end gap-1.5"
                >
                  <div className="wrap-anywhere max-w-[88%] md:max-w-[78%] px-4 py-3 rounded-3xl rounded-br-md bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)]/60 text-[var(--md-sys-color-on-surface)] text-jj-14 leading-relaxed whitespace-pre-wrap">
                    <MessageAttachmentsRow attachments={item.attachments} />
                    <InlineMath text={item.text} />
                  </div>
                  <div className="flex items-center gap-2 px-1 text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">
                    <span>{formatTime(item.createdAt)}</span>
                    <button
                      type="button"
                      onClick={() => handleCopy(item.id, item.text)}
                      className="p-1 rounded hover:bg-[var(--md-sys-color-surface-container-high)]"
                      title="复制"
                    >
                      {copiedId === item.id ? (
                        <Check className="w-3.5 h-3.5 text-[var(--md-sys-color-mastery)]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              );
            }

            const stageMeta =
              item.launchedStage && item.launchedStage !== 'none'
                ? STAGE_META[item.launchedStage]
                : null;

            return (
              <div
                key={item.id}
                data-ctx-msg-id={item.id}
                data-ctx-msg-text={item.text}
                className={`space-y-2.5 ${freshMessageIds.has(item.id) ? 'animate-jj-text-in' : item.id === streamingAssistantId && isRunning ? '' : 'jj-deferred-item'}`}
              >
                <AssistantTimeline
                  message={item}
                  activity={isRunning && item.id === streamingAssistantId
                    ? isThinking ? 'thinking' : 'streaming'
                    : 'idle'}
                  className="text-jj-14 leading-relaxed text-[var(--md-sys-color-on-surface)]"
                />
                {retryPrompt?.chat?.assistantId === item.id && <MessageRetryButton promptId={retryPrompt.id} />}

                {stageMeta && (
                  <div>
                    <button
                      type="button"
                      onClick={() => setMobileSessionPane('stage')}
                      className="inline-flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-[var(--md-sys-color-primary-container)]/80 hover:bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] border border-[var(--md-sys-color-primary)]/35 text-xs font-medium transition-colors"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {stageMeta.icon}
                      <span>AI 已拉起「{stageMeta.label}」· 点击查看</span>
                    </button>
                  </div>
                )}

                <TeachingBranchLinks links={activeSession?.viewState?.teachingBranchLinks?.[item.id]} />

            {item.isLessonCompleted && !lessonNarrationPending && (
                  <div className="p-3 rounded-2xl bg-[var(--md-sys-color-mastery-container)]/70 border border-[var(--md-sys-color-mastery)]/35 space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--md-sys-color-mastery)]">
                      <Check className="w-3.5 h-3.5" />
                      <span>本节讲解已结束</span>
                    </div>
                    {item.nextSuggestions && item.nextSuggestions.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {item.nextSuggestions.map((sug, idx) => (
                          <button
                            key={idx}
                            type="button"
                            disabled={isRunning}
                            onClick={() =>
                              void (isStepFollowupMode
                                ? sendStepFollowup(sug)
                                : sendPrompt(sug, false, null))
                            }
                            className="px-2.5 py-1 rounded-full text-jj-11 font-medium bg-[var(--md-sys-color-surface-container-low)] hover:bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface)] border border-[var(--md-sys-color-outline-variant)] transition-colors disabled:opacity-50"
                          >
                            <InlineMath text={sug} />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {item.text && (
                  <div className="flex items-center gap-2.5 pt-0.5 text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">
                    <button
                      type="button"
                      onClick={() => handleCopy(item.id, item.text)}
                      className="p-1 rounded hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)]"
                      title="复制回复"
                    >
                      {copiedId === item.id ? (
                        <Check className="w-3.5 h-3.5 text-[var(--md-sys-color-mastery)]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => void speakText(item.text)}
                      className="p-1 rounded hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)]"
                      title="语音朗读 (TTS)"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                    </button>
                    <span>{formatTime(item.createdAt)}</span>
                  </div>
                )}
              </div>
            );
          })}

          {isThinking &&
            !displayedItems.some((it) => it.id === streamingAssistantId && it.reasoning && it.timeline?.at(-1)?.kind !== 'system') && (
            <div className="flex items-center gap-2.5">
              <img
                src={`/sprites/${focusPose === 'thinking' ? 'thinking' : 'curious'}.webp`}
                alt="思考中"
                className="w-7 h-7 object-contain shrink-0"
                draggable={false}
              />
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] text-xs text-[var(--md-sys-color-primary)]">
                <span>Thinking</span>
                <ThinkingDots />
              </span>
            </div>
          )}

          <SwarmPanel />

          <div className="h-8" />
        </div>
        </div>
        {showScrollDown && (
          <div className="pointer-events-none absolute bottom-3 inset-x-3 flex justify-center [@media(max-height:540px)]:justify-end z-30">
            <button
              type="button"
              onClick={resumeAutoFollow}
              className="pointer-events-auto inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--md-sys-color-surface-container-high)]/95 hover:bg-[var(--md-sys-color-surface-container-highest)] border border-[var(--md-sys-color-outline-variant)] text-xs font-medium text-[var(--md-sys-color-on-surface)] shadow-xl transition animate-fade-in-up"
              title="一键回到末尾并恢复自动跟随"
            >
              <ArrowDown className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />
              <span>{isRunning ? '回到底部继续跟随' : '回到底部'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Bottom composer is a real flex item, so the follow chip always sits
          right above the chat viewport even when the composer / file list grows. */}
      <div className="shrink-0 px-3 md:px-6 pb-3.5 pt-1 z-20 bg-[var(--md-sys-color-surface)]">
        <div className="max-w-3xl mx-auto pointer-events-auto">
          <div className="mb-2">
            <AskUserCard variant="inline" />
          </div>
          <UnifiedComposer
            value={input}
            onChange={setInput}
            onSubmit={handleSubmit}
            isRunning={isRunning}
            onStop={() => void stopGeneration()}
            placeholder={
              hall
                ? '继续与主线讨论课程安排、教学任务或下一步…'
                : isStepFollowupMode
                ? activeBranchParent
                  ? `继续追问 Step ${Math.max(1, activeStepIndex)}...`
                  : `输入问题，创建 Step ${Math.max(1, activeStepIndex)} 追问分支...`
                : activeStage === 'none'
                ? '输入学习问题或指令，Enter 发送；用左侧 + 添加附件/资料'
                : '针对当前讲解内容继续追问，Enter 发送；用左侧 + 添加附件/资料'
            }
          />
          {!hall && <SessionArtifactsBar />}
        </div>
      </div>
    </div>
  );
};

/**
 * Active Study Session View:
 * - Before AI calls `open_teaching_stage`: standard centered AI conversation.
 * - After AI launches ONE teaching stage (`canvas` | `mindmap` | `slide`):
 *   - Desktop: that single stage takes the workspace + collapsible right-side ChatDrawer.
 *   - Mobile: inline conversation slides over the mounted stage, with the top switcher still accessible.
 */
export const SessionView: React.FC = () => {
  const { activeSessionId, activeStage, activeStageFileId, mobileSessionPane, stepMode,
    chatDrawerOpen, setChatDrawerOpen, showHall } = useAcademyStore(useShallow(s => {
    const { sessions, stageFileActiveIds } = s.doc;
    const { activeSessionId } = s;
    const session = sessions?.find(item => item.id === activeSessionId);
    const activeStage = session?.activeStage ?? 'none';
    return {
      activeSessionId,
      activeStage,
      activeStageFileId: session && isStageFileKind(activeStage)
        ? stageFileActiveIds?.[activeStage] ?? session.stageData?.stageFileActiveIds?.[activeStage] ?? null
        : null,
      mobileSessionPane: s.mobileSessionPane,
      stepMode: s.stepMode,
      chatDrawerOpen: s.chatDrawerOpen,
      setChatDrawerOpen: s.setChatDrawerOpen,
      showHall: s.mainlineHallOpen && isMainlineWithBranches({ sessions }, activeSessionId),
    };
  }));
  // Switching a same-stage sibling file must remount the stage workspace so
  // transient local UI state (selection/search/camera drafts) cannot leak from
  // the previous file; the keyed pane also gets the shared fade/rise motion.
  const stageRenderKey =
    activeStage === 'note'
      ? `${activeSessionId ?? 'none'}:note`
      : `${activeSessionId ?? 'none'}:${activeStage}:${activeStageFileId ?? 'primary'}`;
  // Only an active Step lesson moves the whale to its focus target and shows
  // narration. Ordinary chatting/AI runs keep the idle whale at bottom-right.
  const isExplainingActive = stepMode;
  const isNarrow = useNarrowViewport();
  const mobileChatOpen = isNarrow && mobileSessionPane === 'chat' && activeStage !== 'none';
  const chat = usePanelPresence(mobileChatOpen);
  const chatPanelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (mobileChatOpen && !chatPanelRef.current?.contains(document.activeElement)) {
      chatPanelRef.current?.focus({ preventScroll: true });
    }
  }, [mobileChatOpen]);
  const closeChat = () => {
    useAcademyStore.getState().setMobileSessionPane('stage');
    document.querySelector<HTMLButtonElement>('[data-testid="mobile-chat-toggle"]')?.focus({ preventScroll: true });
  };
  const marqueeMode = useAcademyStore(s => s.marqueeMode);

  if (showHall) {
    return (
      <MainlineHall
        chatPane={
          <InlineSessionChat
            key={activeSessionId ?? 'none'}
            activeStage="none"
            hall
          />
        }
      />
    );
  }

  if (activeStage === 'none') {
    // Keyed by session: an unsent draft typed in session A must never be sent to B.
    return <InlineSessionChat key={activeSessionId ?? 'none'} activeStage="none" />;
  }

  return (
    <div className="flex-1 flex min-h-0 h-full overflow-hidden relative">
      {chat.mounted && (
        <>
          <div
            className="jj-scrim absolute inset-0 z-40 bg-[var(--md-sys-color-scrim)]/50 md:hidden"
            data-state={chat.props['data-state']}
            aria-hidden="true"
            onClick={closeChat}
          />
          <div
            {...chat.props}
            data-panel="right"
            tabIndex={-1}
            ref={chatPanelRef}
            className="absolute inset-y-0 right-0 z-40 w-[calc(100%-1.5rem)] max-w-lg md:hidden"
            onKeyDown={(event) => {
              if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return;
              event.stopPropagation();
              closeChat();
            }}
          >
            <InlineSessionChat key={activeSessionId ?? 'none'} activeStage={activeStage} />
          </div>
        </>
      )}

      <main inert={mobileChatOpen} className="max-md:isolate flex-1 min-w-0 h-full relative overflow-hidden flex flex-col">
        <div className="relative flex-1 min-h-0 min-w-0 overflow-hidden">
        <div
          key={stageRenderKey}
          data-testid="session-stage-pane"
          data-stage-file-id={activeStageFileId ?? ''}
          className="absolute inset-0 ui-view-enter"
        >
          <Suspense fallback={<LoadingStatus label="正在加载教学舞台" />}>
            {activeStage === 'canvas' && <CanvasWorkspace />}
            {activeStage === 'mindmap' && <MindmapView />}
            {activeStage === 'slide' && <SlideEditorView />}
            {activeStage === 'flashcard' && <FlashcardStageView />}
            {activeStage === 'note' && <NoteEditorView />}
            {activeStage === 'math' && <MathBoardView />}
          </Suspense>
        </div>

        {/* Idle Whale-chan Companion docked cleanly in bottom-right corner when NOT in explanation mode */}
        {!isExplainingActive && !marqueeMode && !['flashcard', 'note', 'slide'].includes(activeStage) && (
          <button
            type="button"
            onClick={() => setChatDrawerOpen(isNarrow || !chatDrawerOpen)}
            aria-label="对话抽屉"
            aria-expanded={isNarrow ? mobileChatOpen : chatDrawerOpen}
            title="小鲸鱼待命中 · 点击展开/收起对话抽屉"
            className="jj-idle-whale no-print group fixed z-25 flex flex-col items-center gap-1 rounded-full transition-transform hover:scale-105 active:scale-95"
          >
            <span className="pointer-events-none absolute right-0 bottom-full hidden md:inline opacity-0 group-hover:opacity-100 transition-opacity px-2.5 py-0.5 rounded-full text-jj-10-5 font-medium bg-[var(--md-sys-color-surface-container-high)]/95 border border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface)] shadow-md whitespace-nowrap">
              点我对话 / 开始讲解
            </span>
            <img
              src="/sprites/idle.webp"
              alt="小鲸鱼待命"
              className={`w-12 h-12 sm:w-14 sm:h-14 md:w-20 md:h-20 object-contain ${SHADOW_CLASSES.idleCompanion} animate-companion-float select-none`}
              draggable={false}
            />
          </button>
        )}
        </div>

        {activeStage !== 'flashcard' && (
          <>
            <StepAutoController />
            <StageFooter />
          </>
        )}
      </main>

      <div className="hidden md:flex h-full">
        <ChatDrawer key={activeSessionId ?? 'none'} />
      </div>
    </div>
  );
};
