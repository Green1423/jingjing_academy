import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  ArrowDown,
  Check,
  GitBranch,
  Minimize2,
  RotateCw,
  X,
} from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { useFreshIds, usePresence } from '@/utils/motion';
import { InlineMath, MathMarkdown } from '@/components/MathMarkdown';
import { UnifiedComposer } from '@/components/UnifiedComposer';
import { SwarmPanel } from '@/components/SwarmPanel';
import { MessageAttachmentsRow } from '@/components/MessageAttachmentsRow';
import { SessionArtifactsBar } from '@/components/SessionArtifactsBar';
import { isChatRetryLabel } from '@/utils/retry';
import { timelineToolRowIds } from '@/utils/messageTimeline';
import { ChatReasoningBlock, ChatToolRow } from '@/components/ChatRecordParts';
import { StepBranchSwitcher } from '@/components/StepBranchSwitcher';
import { TeachingBranchLinks } from '@/components/TeachingBranchLinks';
import {
  isStepBranchSession,
  isTeachingBranchSession,
  sessionBranchParentId,
  withoutInheritedStepBranchMessages,
} from '@/utils/sessionBranches';
import type { ChatDrawerItem, ComposerAttachment } from '@/types/models';

const EMPTY_CHAT_ITEMS: ChatDrawerItem[] = [];

/**
 * Collapsible right-side traditional AI conversation drawer.
 * Strictly CLOSED by default so the spatial canvas & Whale-chan companion own the stage;
 * users can slide it open anytime to read full reasoning chains, tool logs, or branch Q&A.
 */
export const ChatDrawer: React.FC = () => {
  const { chatDrawerOpen,
    setChatDrawerOpen,
    chatItems,
    isRunning,
    isThinking,
    streamingAssistantId,
    sendPrompt,
    stopGeneration,
    compactNow,
    stepMode,
    activeStepIndex,
    retryPrompt,
    retryBusy,
    retryLastAction,
    activeSessionId,
    lessonNarrationPending,
    sendStepFollowup,
    doc, } = useAcademyStore(
    useShallow((s) => ({ chatDrawerOpen: s.chatDrawerOpen, setChatDrawerOpen: s.setChatDrawerOpen, chatItems: s.chatItems, isRunning: s.isRunning, isThinking: s.isThinking, streamingAssistantId: s.streamingAssistantId, sendPrompt: s.sendPrompt, stopGeneration: s.stopGeneration, compactNow: s.compactNow, stepMode: s.stepMode, activeStepIndex: s.activeStepIndex, retryPrompt: s.retryPrompt, retryBusy: s.retryBusy, retryLastAction: s.retryLastAction, activeSessionId: s.activeSessionId, lessonNarrationPending: s.lessonNarrationPending, sendStepFollowup: s.sendStepFollowup, doc: s.doc })),
  );
  const drawerPresence = usePresence(chatDrawerOpen, 160);

  const [input, setInput] = useState('');
  const [expandedReasoning, setExpandedReasoning] = useState<Record<string, boolean>>({});
  const [showScrollDown, setShowScrollDown] = useState(false);
  const activeSession = (doc.sessions ?? []).find((session) => session.id === activeSessionId);
  const activeBranchParent = isStepBranchSession(activeSession)
    ? sessionBranchParentId(activeSession)
    : null;
  const isStepFollowupMode = stepMode && activeStepIndex > 0;
  const branchPickerEmpty =
    isStepFollowupMode && activeBranchParent === null && !isTeachingBranchSession(activeSession);
  const branchParentMessages = (doc.sessions ?? []).find(
    (session) => session.id === activeBranchParent,
  )?.messages;
  const displayedItems = useMemo(
    () => (branchPickerEmpty
      ? EMPTY_CHAT_ITEMS
      : withoutInheritedStepBranchMessages(activeSession, chatItems, branchParentMessages)),
    [branchPickerEmpty, activeSession, chatItems, branchParentMessages],
  );
  const timelineRowIds = timelineToolRowIds(displayedItems);
  const freshMessageIds = useFreshIds(displayedItems.map((item) => item.id));

  const scrollRef = useRef<HTMLDivElement>(null);
  const autoFollowRef = useRef(true);
  const lastScrollTopRef = useRef(0);
  const rafRef = useRef<number | null>(null);

  // Extra guard on top of the keyed remount in SessionView: an unsent draft must
  // never follow the user into another session and be sent to the wrong context.
  useEffect(() => {
    setInput('');
  }, [activeSessionId]);

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    const atBottom = dist <= 28;
    const scrolledUp = el.scrollTop < lastScrollTopRef.current - 2;
    lastScrollTopRef.current = el.scrollTop;
    if (scrolledUp && !atBottom) {
      autoFollowRef.current = false;
    } else if (atBottom) {
      autoFollowRef.current = true;
    }
    setShowScrollDown(!atBottom);
  }, []);

  const resumeAutoFollow = useCallback(() => {
    autoFollowRef.current = true;
    setShowScrollDown(false);
    const el = scrollRef.current;
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
      lastScrollTopRef.current = el.scrollHeight;
    }
  }, []);

  useEffect(() => {
    if (!chatDrawerOpen) return;
    if (!autoFollowRef.current) {
      const el = scrollRef.current;
      if (el) {
        const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
        setShowScrollDown(dist > 28);
      }
      return;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
    }
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      const el = scrollRef.current;
      if (!el || !autoFollowRef.current) return;
      el.scrollTop = el.scrollHeight;
      lastScrollTopRef.current = el.scrollTop;
      setShowScrollDown(false);
    });
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [displayedItems, chatDrawerOpen, isThinking]);

  if (!drawerPresence.mounted) {
    // The top-bar drawer button is the only drawer toggle (desktop). Do not add
    // a second vertical handle here: Step follow-up opening is merged there.
    return null;
  }

  const handleSubmit = async (attachments: ComposerAttachment[] = []) => {
    if ((!input.trim() && attachments.length === 0) || isRunning) return;
    const text = input;
    setInput('');
    resumeAutoFollow();
    if (isStepFollowupMode) {
      await sendStepFollowup(text, attachments);
    } else {
      await sendPrompt(text, false, null, undefined, attachments);
    }
  };

  return (
    <aside
      data-state={drawerPresence.state}
      aria-hidden={drawerPresence.state === 'closed' ? true : undefined}
      inert={drawerPresence.state === 'closed' ? true : undefined}
      className="jj-chat-drawer no-print fixed inset-0 z-50 md:static md:z-30 shrink-0 h-full flex flex-col bg-[var(--md-sys-color-surface-container-low)] md:border-l border-[var(--md-sys-color-outline-variant)] shadow-2xl relative"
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
            <span className="px-2 py-0.5 rounded-full text-jj-10 bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-tertiary)] flex items-center gap-1">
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
            onClick={() => setChatDrawerOpen(false)}
            className="p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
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
          className="h-full overflow-y-auto px-3.5 py-3 space-y-3"
        >
        {branchPickerEmpty && (
          <div className="px-3 py-8 text-center text-jj-11-5 text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
            当前只看追问分支。
            <br />
            在下方输入问题会自动新建并进入一条 Step {Math.max(1, activeStepIndex)} 追问分支；退出 Step 后可看完整主线。
          </div>
        )}
        {!branchPickerEmpty && displayedItems.length === 0 && (
          <div className="px-3 py-8 text-center text-jj-11-5 text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
            这是 Step {Math.max(1, activeStepIndex)} 的一条追问分支。
            <br />
            可在这里继续追问或改动画布；主线与其它分支不会被修改。
          </div>
        )}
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
                <div className="max-w-[88%] px-3.5 py-2 rounded-2xl rounded-br-sm bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] text-jj-13 leading-relaxed whitespace-pre-wrap">
                  <MessageAttachmentsRow attachments={item.attachments} compact />
                  <InlineMath text={item.text} />
                </div>
              </div>
            );
          }

          const isItemThinking = isThinking && isRunning && item.id === streamingAssistantId;
          const displayEntries: Array<
            | { kind: 'reasoning'; text: string; entryKey: string }
            | { kind: 'text'; text: string; entryKey: string }
            | {
                kind: 'tool';
                toolCallId: string;
                toolName: string;
                text: string;
                isError?: boolean;
                pending?: boolean;
                entryKey: string;
              }
          > = item.timeline?.length
            ? item.timeline.map((entry, idx) => ({
                ...entry,
                entryKey: `${item.id}:e:${idx}`,
              }))
            : [
                ...(item.reasoning
                  ? [
                      {
                        kind: 'reasoning' as const,
                        text: item.reasoning,
                        entryKey: `${item.id}:legacy-reasoning`,
                      },
                    ]
                  : []),
                ...(item.text
                  ? [
                      {
                        kind: 'text' as const,
                        text: item.text,
                        entryKey: `${item.id}:legacy-text`,
                      },
                    ]
                  : []),
              ];
          const lastReasoningIdx = displayEntries.reduce(
            (last, entry, idx) => (entry.kind === 'reasoning' ? idx : last),
            -1,
          );
          return (
            <div
              key={item.id}
              data-ctx-msg-id={item.id}
              data-ctx-msg-text={item.text}
              className={`space-y-1.5 ${freshMessageIds.has(item.id) ? 'animate-jj-text-in' : ''}`}
            >
              {displayEntries.map((entry, entryIdx) => {
                if (entry.kind === 'reasoning') {
                  const open = expandedReasoning[entry.entryKey] ?? false;
                  const activeThinking = isItemThinking && entryIdx === displayEntries.length - 1;
                  return (
                    <ChatReasoningBlock
                      key={entry.entryKey}
                      text={entry.text}
                      open={open}
                      active={activeThinking}
                      durationSec={
                        entryIdx === lastReasoningIdx ? item.thinkingDurationSec : undefined
                      }
                      onToggle={() =>
                        setExpandedReasoning((prev) => ({
                          ...prev,
                          [entry.entryKey]: !open,
                        }))
                      }
                    />
                  );
                }
                if (entry.kind === 'text') {
                  if (!entry.text) return null;
                  return (
                    <div
                      key={entry.entryKey}
                      className="px-1 text-[var(--md-sys-color-on-surface)]"
                    >
                      <MathMarkdown content={entry.text} />
                      {isRunning && item.id === streamingAssistantId && <span className="jj-stream-cursor" aria-hidden="true">▍</span>}
                    </div>
                  );
                }
                return (
                  <ChatToolRow
                    key={entry.entryKey}
                    toolName={entry.toolName}
                    text={entry.text}
                    isError={entry.isError}
                    pending={entry.pending}
                  />
                );
              })}

              {item.text.startsWith('⚠️') &&
                retryPrompt &&
                isChatRetryLabel(retryPrompt.label) && (
                  <button
                    type="button"
                    disabled={isRunning || retryBusy}
                    onClick={() => void retryLastAction()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-jj-11 font-medium bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] hover:opacity-90 disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    <RotateCw className={`w-3 h-3 ${retryBusy ? 'animate-spin' : ''}`} />
                    <span>{retryBusy ? '重试中…' : '重试这条消息'}</span>
                  </button>
                )}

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
          <div className="pointer-events-none absolute bottom-3 left-0 right-0 flex justify-center z-30">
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
};
