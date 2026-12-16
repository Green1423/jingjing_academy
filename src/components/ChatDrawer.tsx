import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  Check,
  ChevronDown,
  ChevronRight,
  GitBranch,
  Minimize2,
  RotateCw,
  Wrench,
  X,
} from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { InlineMath, MathMarkdown } from '@/components/MathMarkdown';
import { UnifiedComposer } from '@/components/UnifiedComposer';
import { SwarmPanel } from '@/components/SwarmPanel';
import { MessageAttachmentsRow } from '@/components/MessageAttachmentsRow';
import { SessionArtifactsBar } from '@/components/SessionArtifactsBar';
import { isChatRetryLabel } from '@/utils/retry';
import { timelineToolRowIds } from '@/utils/messageTimeline';
import type { ComposerAttachment } from '@/types/models';

/**
 * Collapsible right-side traditional AI conversation drawer.
 * Strictly CLOSED by default so the spatial canvas & Whale-chan companion own the stage;
 * users can slide it open anytime to read full reasoning chains, tool logs, or branch Q&A.
 */
export const ChatDrawer: React.FC = () => {
  const {
    chatDrawerOpen,
    setChatDrawerOpen,
    chatItems,
    isRunning,
    isThinking,
    streamingAssistantId,
    sendPrompt,
    stopGeneration,
    compactNow,
    activeBranchStep,
    stepMode,
    activeStepIndex,
    retryPrompt,
    retryBusy,
    retryLastAction,
    activeSessionId,
    lessonNarrationPending,
    prefetchPreview,
    doc,
  } = useAcademyStore();

  const [input, setInput] = useState('');
  const [expandedReasoning, setExpandedReasoning] = useState<Record<string, boolean>>({});
  const [showScrollDown, setShowScrollDown] = useState(false);
  const timelineRowIds = timelineToolRowIds(chatItems);
  const activePrefetchPreview =
    prefetchPreview &&
    prefetchPreview.notebookId === doc.id &&
    prefetchPreview.sessionId === activeSessionId &&
    (prefetchPreview.state === 'running' || prefetchPreview.state === 'ready')
      ? prefetchPreview
      : null;
  const prefetchReasoningKey = activePrefetchPreview
    ? `prefetch:${activePrefetchPreview.jobId}`
    : '';
  const prefetchReasoningOpen = prefetchReasoningKey
    ? (expandedReasoning[prefetchReasoningKey] ?? false)
    : false;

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
  }, [chatItems, chatDrawerOpen, isThinking, prefetchPreview?.receivedAt]);

  if (!chatDrawerOpen) {
    // Sleek unobtrusive right-edge handle tab on desktop (mobile uses BottomNav 5th tab)
    return (
      <button
        type="button"
        onClick={() => setChatDrawerOpen(true)}
        className="no-print hidden md:flex fixed right-0 top-1/2 -translate-y-1/2 z-30 py-3 px-1.5 rounded-l-2xl bg-[var(--md-sys-color-surface-container-low)]/95 hover:bg-[var(--md-sys-color-surface-container-high)] border border-r-0 border-[var(--md-sys-color-outline-variant)] shadow-lg text-jj-11 text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)] flex-col items-center gap-1.5 transition-colors"
        title="展开对话抽屉"
      >
        <span className="text-jj-10">◀</span>
        <span className="[writing-mode:vertical-rl] tracking-widest">
          {activeBranchStep ? `对话 · 分支 ${activeBranchStep}.1` : '对话抽屉'}
        </span>
      </button>
    );
  }

  const handleSubmit = async (attachments: ComposerAttachment[] = []) => {
    if ((!input.trim() && attachments.length === 0) || isRunning) return;
    const text = input;
    setInput('');
    resumeAutoFollow();
    await sendPrompt(
      text,
      false,
      stepMode && activeStepIndex > 0 ? activeStepIndex : null,
      undefined,
      attachments,
    );
  };

  return (
    <aside className="no-print fixed inset-0 z-50 md:static md:w-[370px] md:z-30 shrink-0 h-full flex flex-col bg-[var(--md-sys-color-surface-container-low)] md:border-l border-[var(--md-sys-color-outline-variant)] shadow-2xl relative">
      {/* Drawer Header */}
      <div className="h-12 px-4 flex items-center justify-between border-b border-[var(--md-sys-color-outline-variant)]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-jj-13-5 font-medium truncate">
            {activeBranchStep ? `分支追问 · Step ${activeBranchStep}.1` : '对话与思考抽屉'}
          </span>
          {activeBranchStep && (
            <span className="px-2 py-0.5 rounded-full text-jj-10 bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-tertiary)] flex items-center gap-1">
              <GitBranch className="w-3 h-3" />
              不污染主线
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

      {/* Messages Stream */}
      <div className="relative flex-1 min-h-0">
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className="h-full overflow-y-auto px-3.5 py-3 space-y-3"
        >
        {chatItems.map((item) => {
          if (item.role === 'tool') {
            if (timelineRowIds.has(item.id)) return null;
            return (
              <div
                key={item.id}
                className={`px-3 py-1.5 rounded-xl text-jj-11-5 flex items-center gap-2 border ${
                  item.isError
                    ? 'bg-red-500/10 border-red-500/30 text-red-300'
                    : 'bg-[var(--md-sys-color-surface-container)] border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface-variant)]'
                }`}
              >
                <Wrench className="w-3.5 h-3.5 shrink-0 text-[var(--md-sys-color-primary)]" />
                <span className="font-mono text-jj-11 text-[var(--md-sys-color-primary)]">
                  {item.toolName}
                </span>
                <span className="truncate flex-1">
                  <InlineMath text={item.text} />
                </span>
              </div>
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
                {item.branchLabel && (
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
              className="space-y-1.5"
            >
              {displayEntries.map((entry, entryIdx) => {
                if (entry.kind === 'reasoning') {
                  const open = expandedReasoning[entry.entryKey] ?? false;
                  const activeThinking = isItemThinking && entryIdx === displayEntries.length - 1;
                  return (
                    <div
                      key={entry.entryKey}
                      className="rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedReasoning((prev) => ({
                            ...prev,
                            [entry.entryKey]: !open,
                          }))
                        }
                        className={`w-full px-3 py-1.5 flex items-center gap-1.5 text-jj-11-5 ${
                          activeThinking
                            ? 'text-[var(--md-sys-color-primary)] font-medium'
                            : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                        }`}
                      >
                        {open ? (
                          <ChevronDown className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5" />
                        )}
                        {activeThinking ? (
                          <>
                            <span className="w-1.5 h-1.5 rounded-full bg-[var(--md-sys-color-primary)] animate-pulse" />
                            <span>思考中... ({entry.text.length} 字)</span>
                          </>
                        ) : (
                          <span>
                            已完成思考 ({entry.text.length} 字
                            {entryIdx === lastReasoningIdx && item.thinkingDurationSec
                              ? ` · ${item.thinkingDurationSec}s`
                              : ''})
                          </span>
                        )}
                      </button>
                      {open && (
                        <div className="px-3 pb-2.5 text-jj-12 leading-relaxed text-[var(--md-sys-color-on-surface-variant)] whitespace-pre-wrap border-t border-[var(--md-sys-color-outline-variant)] pt-2">
                          <InlineMath text={entry.text} className="whitespace-pre-wrap" />
                        </div>
                      )}
                    </div>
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
                    </div>
                  );
                }
                return (
                  <div
                    key={entry.entryKey}
                    className={`px-3 py-1.5 rounded-xl text-jj-11-5 flex items-center gap-2 border ${
                      entry.isError
                        ? 'bg-red-500/10 border-red-500/30 text-red-300'
                        : 'bg-[var(--md-sys-color-surface-container)] border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface-variant)]'
                    } ${entry.pending ? 'animate-pulse' : ''}`}
                  >
                    <Wrench className="w-3.5 h-3.5 shrink-0 text-[var(--md-sys-color-primary)]" />
                    <span className="font-mono text-jj-11 text-[var(--md-sys-color-primary)]">
                      {entry.toolName}
                    </span>
                    <span className="truncate flex-1">
                      <InlineMath text={entry.pending && !entry.text ? '执行中…' : entry.text} />
                    </span>
                  </div>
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
                          onClick={() => void sendPrompt(sug, false, null)}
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
        {activePrefetchPreview && (
          <div
            data-testid="prefetch-drawer-record"
            className="rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] px-3 py-2.5 space-y-1.5"
          >
            <div className="flex items-center gap-2 text-jj-11-5">
              <span className="px-1.5 py-0.5 rounded-full text-jj-10 font-medium bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-on-tertiary-container)]">
                后台预取
              </span>
              <span className="font-medium text-[var(--md-sys-color-on-surface)]">
                下一步 · Step {activePrefetchPreview.nextStepNumber}
              </span>
              <span
                className={`ml-auto inline-flex items-center gap-1 text-jj-10 ${
                  activePrefetchPreview.state === 'ready'
                    ? 'text-[var(--md-sys-color-primary)]'
                    : 'text-[var(--md-sys-color-on-surface-variant)]'
                }`}
              >
                {activePrefetchPreview.state === 'running' && (
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--md-sys-color-primary)] animate-pulse" />
                )}
                {activePrefetchPreview.state === 'ready' ? '已预生成' : '生成中…'}
              </span>
            </div>
            {!activePrefetchPreview.reasoning &&
              !activePrefetchPreview.text &&
              activePrefetchPreview.tools.length === 0 && (
                <div className="px-1 text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">
                  后台预取下一步讲解中，思考、工具与回复会实时记录在这里…
                </div>
              )}
            {activePrefetchPreview.reasoning && (
              <div className="rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] overflow-hidden">
                <button
                  type="button"
                  onClick={() =>
                    setExpandedReasoning((prev) => ({
                      ...prev,
                      [prefetchReasoningKey]: !prefetchReasoningOpen,
                    }))
                  }
                  className="w-full px-3 py-1.5 flex items-center gap-1.5 text-jj-11-5 text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]"
                >
                  {prefetchReasoningOpen ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {activePrefetchPreview.state === 'running'
                      ? '预取思考中'
                      : '预取已完成思考'}{' '}
                    ({activePrefetchPreview.reasoning.length} 字)
                  </span>
                </button>
                {prefetchReasoningOpen && (
                  <div className="px-3 pb-2.5 pt-2 text-jj-12 leading-relaxed text-[var(--md-sys-color-on-surface-variant)] whitespace-pre-wrap border-t border-[var(--md-sys-color-outline-variant)]">
                    <InlineMath
                      text={activePrefetchPreview.reasoning}
                      className="whitespace-pre-wrap"
                    />
                  </div>
                )}
              </div>
            )}
            {activePrefetchPreview.tools.map((tool) => (
              <div
                key={`${activePrefetchPreview.jobId}:${tool.id}`}
                className={`px-3 py-1.5 rounded-xl text-jj-11-5 flex items-center gap-2 border ${
                  tool.isError
                    ? 'bg-red-500/10 border-red-500/30 text-red-300'
                    : 'bg-[var(--md-sys-color-surface-container)] border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface-variant)]'
                }`}
              >
                <Wrench className="w-3.5 h-3.5 shrink-0 text-[var(--md-sys-color-primary)]" />
                <span className="font-mono text-jj-11 text-[var(--md-sys-color-primary)]">
                  {tool.name}
                </span>
                <span className="truncate flex-1">
                  <InlineMath text={tool.content} />
                </span>
              </div>
            ))}
            {activePrefetchPreview.text && (
              <div className="px-1 text-jj-12 text-[var(--md-sys-color-on-surface)]">
                <MathMarkdown content={activePrefetchPreview.text} />
              </div>
            )}
            <div className="px-1 text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
              {activePrefetchPreview.state === 'ready'
                ? '预取内容已记录；点击「下一步」将直接呈现并转入正式对话记录。'
                : '预取仍在后台生成；点击「下一步」会合流等待这一份预取。'}
            </div>
          </div>
        )}
        <SwarmPanel compact />
          <div className="h-2" />
        </div>

        {showScrollDown && (
          <div className="pointer-events-none absolute bottom-3 left-0 right-0 flex justify-center z-30">
            <button
              type="button"
              onClick={resumeAutoFollow}
              className="pointer-events-auto inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[var(--md-sys-color-surface-container-high)]/95 hover:bg-[var(--md-sys-color-surface-container-highest)] border border-[var(--md-sys-color-outline-variant)] text-jj-11 font-medium shadow-xl backdrop-blur-md animate-fade-in-up"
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
            stepMode
              ? `在 Step ${Math.max(1, activeStepIndex)} 分支追问...`
            : '输入学习问题或指令，Enter 发送；用 + 添加附件/资料'
          }
        />
        <SessionArtifactsBar compact />
      </div>
    </aside>
  );
};
