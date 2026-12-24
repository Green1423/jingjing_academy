import React, { useState } from 'react';
import {
  ArrowDown,
  Check,
  GitBranch,
  Minimize2,
  X,
} from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { usePanelPresence } from '@/utils/motion';
import { InlineMath } from '@/components/MathMarkdown';
import { UnifiedComposer } from '@/components/UnifiedComposer';
import { SwarmPanel } from '@/components/SwarmPanel';
import { MessageAttachmentsRow } from '@/components/MessageAttachmentsRow';
import { SessionArtifactsBar } from '@/components/SessionArtifactsBar';
import { AssistantTimeline, ChatEmptyState, ChatToolRow, MessageRetryButton } from '@/components/ChatRecordParts';
import { useSessionChat } from '@/hooks/useSessionChat';
import { StepBranchSwitcher } from '@/components/StepBranchSwitcher';
import { TeachingBranchLinks } from '@/components/TeachingBranchLinks';

/**
 * Collapsible right-side traditional AI conversation drawer.
 * Strictly CLOSED by default so the spatial canvas & Whale-chan companion own the stage;
 * users can slide it open anytime to read full reasoning chains, tool logs, or branch Q&A.
 */
export const ChatDrawer: React.FC = () => {
  const open = useAcademyStore(s => s.chatDrawerOpen);
  const presence = usePanelPresence(open);
  // The parent is keyed by session. Keep its draft when closing, but detach stream subscriptions.
  const [input, setInput] = useState('');
  if (!presence.mounted) return null;
  return <DrawerContent input={input} setInput={setInput} panelProps={presence.props} />;
};

function DrawerContent({ input, setInput, panelProps }: {
  input: string;
  setInput: (value: string) => void;
  panelProps: ReturnType<typeof usePanelPresence>['props'];
}) {
  const setChatDrawerOpen = useAcademyStore(s => s.setChatDrawerOpen);
  const compactNow = useAcademyStore(s => s.compactNow);
  const {
    activeSession, isRunning, isThinking, streamingAssistantId, retryPrompt,
    lessonNarrationPending, isStepFollowupMode, activeStepIndex, activeBranchParent,
    emptyMode, handleSubmit, displayedItems, timelineRowIds, freshMessageIds,
    scrollRef, handleScroll, resumeAutoFollow, showScrollDown,
    sendStepFollowup, sendPrompt, stopGeneration,
  } = useSessionChat(input, setInput);

  const closeDrawer = () => {
    setChatDrawerOpen(false);
    document.querySelector<HTMLButtonElement>('[data-testid="drawer-toggle"]')?.focus({ preventScroll: true });
  };


  return (
    <aside
      {...panelProps}
      data-panel="right"
      data-ctx-zone="chat-drawer"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return;
        event.stopPropagation();
        closeDrawer();
      }}
      className="jj-chat-drawer no-print md:z-30 shrink-0 h-full flex flex-col bg-[var(--md-sys-color-surface-container-low)] md:border-l border-[var(--md-sys-color-outline-variant)] relative"
    >
      {/* Drawer Header */}
      <div className="h-12 px-4 flex items-center justify-between border-b border-[var(--md-sys-color-outline-variant)]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-jj-13-5 font-medium truncate">
            {isStepFollowupMode
              ? `Step ${Math.max(1, activeStepIndex)} · 追问`
              : '对话与思考抽屉'}
          </span>
          {isStepFollowupMode && activeBranchParent && (
            <span className="px-2 py-0.5 rounded-full text-jj-10 bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-on-tertiary-container)] flex items-center gap-1">
              <GitBranch className="w-3 h-3" />
              隔离分支
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => void compactNow()}
            className="px-2.5 py-1 rounded-full text-jj-11 text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)] flex items-center gap-1"
            title="压缩上下文 (/compact)：裁剪历史工具输出并摘要旧对话"
          >
            <Minimize2 className="w-3 h-3" />
            <span>Compact</span>
          </button>
          <button
            type="button"
            onClick={closeDrawer}
            className="p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
            aria-label="收起对话抽屉"
            title="收起对话抽屉"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {isStepFollowupMode && <StepBranchSwitcher />}

      {/* Messages Stream */}
      <div className="relative flex-1 min-h-0">
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className="h-full overflow-y-auto scroll-pb-14 px-3.5 py-3 space-y-3"
        >
        {!displayedItems.length && <ChatEmptyState mode={emptyMode} step={activeStepIndex} />}
        {displayedItems.map((item) => {
          if (item.role === 'tool') {
            if (timelineRowIds.has(item.id)) return null;
            return (
              <ChatToolRow
                key={item.id}
                toolName={item.toolName ?? 'tool'}
                text={item.text}
                isError={item.isError}
              />
            );
          }

          if (item.role === 'user') {
            return (
              <div
                key={item.id}
                data-ctx-msg-id={item.id}
                data-ctx-msg-text={item.text}
                className="flex flex-col items-end gap-1"
              >
                {item.branchLabel && !isStepFollowupMode && (
                  <span className="text-jj-10 text-[var(--md-sys-color-tertiary)] px-2">
                    <InlineMath text={item.branchLabel} />
                  </span>
                )}
                <div className="wrap-anywhere max-w-[88%] px-3.5 py-2 rounded-2xl rounded-br-sm bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] text-jj-13 leading-relaxed whitespace-pre-wrap">
                  <MessageAttachmentsRow attachments={item.attachments} compact />
                  <InlineMath text={item.text} />
                </div>
              </div>
            );
          }

          return (
            <div
              key={item.id}
              data-ctx-msg-id={item.id}
              data-ctx-msg-text={item.text}
              className={`space-y-1.5 ${freshMessageIds.has(item.id) ? 'animate-jj-text-in' : ''}`}
            >
              <AssistantTimeline
                message={item}
                activity={isRunning && item.id === streamingAssistantId
                  ? isThinking ? 'thinking' : 'streaming'
                  : 'idle'}
                className="px-1 text-[var(--md-sys-color-on-surface)]"
              />
              {retryPrompt?.chat?.assistantId === item.id && <MessageRetryButton promptId={retryPrompt.id} />}

              {item.launchedStage && item.launchedStage !== 'none' && (
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-jj-11 font-medium bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]">
                  <span>
                    {item.launchedStage === 'note' ? (
                      '📝 已打开「Markdown 笔记」'
                    ) : (
                      <>
                        ✨ AI 已拉起「
                        {item.launchedStage === 'canvas'
                          ? '自由画布'
                          : item.launchedStage === 'mindmap'
                            ? '思维导图'
                            : item.launchedStage === 'slide'
                              ? 'Slide 分镜'
                              : item.launchedStage === 'exam'
                                ? '互动试题'
                                : item.launchedStage === 'math'
                                  ? '数学画板'
                                  : '知识小卡'}
                        」讲解板块
                      </>
                    )}
                  </span>
                </div>
              )}

              <TeachingBranchLinks links={activeSession?.viewState?.teachingBranchLinks?.[item.id]} />

            {item.isLessonCompleted && !lessonNarrationPending && (
                <div className="p-2.5 rounded-2xl bg-[var(--md-sys-color-mastery-container)]/70 border border-[var(--md-sys-color-mastery)]/35 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-jj-11-5 font-semibold text-[var(--md-sys-color-mastery)]">
                    <Check className="w-3.5 h-3.5" />
                    <span>本节讲解已结束</span>
                  </div>
                  {item.nextSuggestions && item.nextSuggestions.length > 0 && (
                    <div className="flex flex-wrap gap-1">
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
                          className="px-2 py-0.5 rounded-full text-jj-10-5 bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-highest)] text-[var(--md-sys-color-on-surface)] border border-[var(--md-sys-color-outline-variant)] transition-colors disabled:opacity-50"
                        >
                          <InlineMath text={sug} />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
        <SwarmPanel compact />
          <div className="h-2" />
        </div>

        {showScrollDown && (
          <div className="pointer-events-none absolute bottom-3 inset-x-3 flex justify-center [@media(max-height:540px)]:justify-end z-30">
            <button
              type="button"
              onClick={resumeAutoFollow}
              className="pointer-events-auto inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[var(--md-sys-color-surface-container-high)]/95 hover:bg-[var(--md-sys-color-surface-container-highest)] border border-[var(--md-sys-color-outline-variant)] text-jj-11 font-medium shadow-xl animate-fade-in-up"
              title="一键回到末尾并恢复自动跟随"
            >
              <ArrowDown className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />
              <span>{isRunning ? '继续跟随' : '回到底部'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Standard AI Composer inside Drawer */}
      <div className="p-2.5 border-t border-[var(--md-sys-color-outline-variant)]">
        <UnifiedComposer
          value={input}
          onChange={setInput}
          onSubmit={handleSubmit}
          isRunning={isRunning}
          onStop={() => void stopGeneration()}
          compact
          showTelemetry={false}
          placeholder={
            isStepFollowupMode
              ? activeBranchParent
                ? `继续追问 Step ${Math.max(1, activeStepIndex)}...`
                : `输入问题，创建 Step ${Math.max(1, activeStepIndex)} 追问分支...`
            : '输入学习问题或指令，Enter 发送；用 + 添加附件/资料'
          }
        />
        <SessionArtifactsBar compact />
      </div>
    </aside>
  );
}
