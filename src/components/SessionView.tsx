import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  ArrowDown,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  DraftingCompass,
  FileCheck2,
  GitFork,
  Layers,
  LayoutGrid,
  NotebookPen,
  Presentation,
  RotateCw,
  Sparkles,
  Volume2,
  Wrench,
} from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { ThinkingDots } from '@/components/ui/ThinkingDots';
import { useFreshIds } from '@/utils/motion';
import { ChatDrawer } from '@/components/ChatDrawer';
import { StageFooter } from '@/components/StageFooter';
import { StepAutoController } from '@/components/StepAutoController';
import { StepBranchSwitcher } from '@/components/StepBranchSwitcher';
import { TeachingBranchLinks } from '@/components/TeachingBranchLinks';
import { InlineMath, MathMarkdown } from '@/components/MathMarkdown';
import { UnifiedComposer } from '@/components/UnifiedComposer';
import { AskUserCard } from '@/components/AskUserCard';
import { SwarmPanel } from '@/components/SwarmPanel';
import { MessageAttachmentsRow } from '@/components/MessageAttachmentsRow';
import { SessionArtifactsBar } from '@/components/SessionArtifactsBar';
import { MainlineHall } from '@/components/MainlineHall';
import { isChatRetryLabel } from '@/utils/retry';
import { timelineToolRowIds } from '@/utils/messageTimeline';
import type { ChatDrawerItem, ComposerAttachment, StageKind } from '@/types/models';
import {
  isStepBranchSession,
  sessionBranchParentId,
  stepFollowupSurfaceIsEmpty,
  withoutInheritedStepBranchMessages,
} from '@/utils/sessionBranches';
import { isStageFileKind } from '@/utils/stageFiles';
import { isMainlineWithBranches } from '@/utils/mainlineHall';
import { SHADOW_CLASSES } from '@/theme/palette';
import { copyTextToClipboard } from '@/utils/clipboard';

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

const StageLoadingFallback: React.FC = () => (
  <div className="w-full h-full flex flex-col items-center justify-center gap-3 bg-[var(--md-sys-color-surface)] animate-fade-in-up">
    <img
      src="/sprites/thinking.webp"
      alt="加载舞台中"
      className="w-14 h-14 object-contain animate-companion-float"
      draggable={false}
    />
    <div className="w-44 h-1.5 rounded-full overflow-hidden bg-[var(--md-sys-color-surface-container-high)]">
      <div className="h-full w-1/2 rounded-full bg-[var(--md-sys-color-primary)] animate-shimmer-bar" />
    </div>
    <span className="text-xs text-[var(--md-sys-color-on-surface-variant)]">
      正在动态加载教学舞台...
    </span>
  </div>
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

const EMPTY_CHAT_ITEMS: ChatDrawerItem[] = [];

/**
 * Standard AI Conversation Panel used when AI hasn't launched a teaching stage yet,
 * OR on mobile when the user switches to the "对话" pane of an active session.
 */
const InlineSessionChat: React.FC<{ activeStage: StageKind; hall?: boolean }> = ({ activeStage, hall = false }) => {
  const { chatItems,
    isRunning,
    isThinking,
    streamingAssistantId,
    focusPose,
    sendPrompt,
    stopGeneration,
    speakText,
    setMobileSessionPane,
    retryPrompt,
    retryBusy,
    retryLastAction,
    lessonNarrationPending,
    sessions,
    activeSessionId,
    stepMode,
    activeStepIndex,
    sendStepFollowup, } = useAcademyStore(
    useShallow((s) => ({ chatItems: s.chatItems, isRunning: s.isRunning, isThinking: s.isThinking, streamingAssistantId: s.streamingAssistantId, focusPose: s.focusPose, sendPrompt: s.sendPrompt, stopGeneration: s.stopGeneration, speakText: s.speakText, setMobileSessionPane: s.setMobileSessionPane, retryPrompt: s.retryPrompt, retryBusy: s.retryBusy, retryLastAction: s.retryLastAction, lessonNarrationPending: s.lessonNarrationPending, sessions: s.doc.sessions, activeSessionId: s.activeSessionId, stepMode: s.stepMode, activeStepIndex: s.activeStepIndex, sendStepFollowup: s.sendStepFollowup })),
  );

  const [input, setInput] = useState('');
  const [expandedReasoning, setExpandedReasoning] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showScrollDown, setShowScrollDown] = useState(false);
  const activeSession = (sessions ?? []).find((session) => session.id === activeSessionId);
  const activeBranchParent = isStepBranchSession(activeSession)
    ? sessionBranchParentId(activeSession)
    : null;
  // Inside the mainline hall this column is always the mainline dialogue:
  // even if a Step was previously open, the hall composer talks to the mainline.
  const isStepFollowupMode = !hall && stepMode && activeStepIndex > 0;
  const branchPickerEmpty = stepFollowupSurfaceIsEmpty(activeSession, isStepFollowupMode);
  const branchParentMessages = (sessions ?? []).find(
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

  const handleCopy = (id: string, text: string) => {
    void copyTextToClipboard(text).then((ok) => {
      if (!ok) return;
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1500);
    });
  };

  const formatTime = (iso: string) => {
    try {
      const d = new Date(iso);
      return `${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    } catch {
      return '';
    }
  };

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    const atBottom = dist <= 28;
    const scrolledUp = el.scrollTop < lastScrollTopRef.current - 2;
    lastScrollTopRef.current = el.scrollTop;

    // Detach follow immediately on upward scroll; re-attach when reaching bottom;
    // ALWAYS show the back-to-bottom button whenever NOT at the bottom!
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

  // Optimized rAF instant follow when autoFollow is active, and keep back-to-bottom indicator synced when detached
  useEffect(() => {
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
  }, [displayedItems, isThinking]);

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
    <div className="w-full h-full flex flex-col bg-[var(--md-sys-color-surface)] overflow-hidden relative">
      {!hall && isStepFollowupMode && <StepBranchSwitcher />}
      {/* Centered Gemini-style Conversation Stream */}
      <div className="relative flex-1 min-h-0">
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className="h-full overflow-y-auto px-3.5 md:px-6 py-5"
        >
        <div className="max-w-3xl mx-auto space-y-5">
          {branchPickerEmpty && (
            <div className="px-3 py-10 text-center text-jj-11-5 text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
              当前只看追问分支。
              <br />
              在下方输入问题会自动新建并进入一条 Step {Math.max(1, activeStepIndex)} 追问分支；退出 Step 后可看完整主线。
            </div>
          )}
          {!branchPickerEmpty && displayedItems.length === 0 && hall && (
            <div
              data-testid="mainline-hall-chat-empty"
              className="px-3 py-10 text-center text-jj-11-5 leading-relaxed text-[var(--md-sys-color-on-surface-variant)]"
            >
              这里是主线大厅。
              <br />
              在左侧继续与主线讨论课程安排，在右上打开学习文件，在右下进入各条支线。
            </div>
          )}
          {!branchPickerEmpty && displayedItems.length === 0 && !hall && (
            <div className="px-3 py-10 text-center text-jj-11-5 text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
              这是 Step {Math.max(1, activeStepIndex)} 的一条追问分支。
              <br />
              可在这里继续追问或改动画布；主线与其它分支不会被修改。
            </div>
          )}
          {displayedItems.map((item) => {
            if (item.role === 'tool') {
              if (timelineRowIds.has(item.id)) return null;
              return (
                <div
                  key={item.id}
                  className={`px-3 py-1.5 rounded-xl text-jj-11-5 flex items-center gap-2 border ${
                    item.isError
                      ? 'bg-[var(--md-sys-color-error-container)] border-[var(--md-sys-color-error)]/30 text-[var(--md-sys-color-error)]'
                      : 'bg-[var(--md-sys-color-surface-container-low)] border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface-variant)]'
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
                  className="flex flex-col items-end gap-1.5"
                >
                  <div className="max-w-[88%] md:max-w-[78%] px-4 py-3 rounded-3xl rounded-br-md bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)]/60 text-[var(--md-sys-color-on-surface)] text-jj-14 leading-relaxed whitespace-pre-wrap">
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
            const stageMeta =
              item.launchedStage && item.launchedStage !== 'none'
                ? STAGE_META[item.launchedStage]
                : null;

            return (
              <div
                key={item.id}
                data-ctx-msg-id={item.id}
                data-ctx-msg-text={item.text}
                className={`space-y-2.5 ${freshMessageIds.has(item.id) ? 'animate-jj-text-in' : 'jj-deferred-item'}`}
              >
                {displayEntries.map((entry, entryIdx) => {
                  if (entry.kind === 'reasoning') {
                    const open = expandedReasoning[entry.entryKey] ?? false;
                    const activeThinking = isItemThinking && entryIdx === displayEntries.length - 1;
                    return (
                      <div key={entry.entryKey}>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedReasoning((prev) => ({
                              ...prev,
                              [entry.entryKey]: !open,
                            }))
                          }
                          className={`inline-flex items-center gap-1.5 text-xs transition-colors ${
                            activeThinking
                              ? 'text-[var(--md-sys-color-primary)] font-medium'
                              : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                          }`}
                        >
                          {activeThinking ? (
                            <>
                              <span className="w-1.5 h-1.5 rounded-full bg-[var(--md-sys-color-primary)] jj-live-pulse" />
                              <span>思考中...</span>
                            </>
                          ) : (
                            <span>
                              已完成思考
                              {entryIdx === lastReasoningIdx && item.thinkingDurationSec
                                ? `，用时 ${item.thinkingDurationSec} 秒`
                                : ''}
                            </span>
                          )}
                          {open ? (
                            <ChevronDown className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <div
                          data-open={open}
                          className={`ui-collapse-grid mt-2 text-jj-12-5 leading-relaxed text-[var(--md-sys-color-on-surface-variant)] whitespace-pre-wrap ${open ? '' : 'pointer-events-none'}`}
                        >
                          <div className="pl-3 border-l-2 border-[var(--md-sys-color-outline-variant)]">
                            <InlineMath text={entry.text} className="whitespace-pre-wrap" />
                          </div>
                        </div>
                      </div>
                    );
                  }
                  if (entry.kind === 'text') {
                    if (!entry.text) return null;
                    return (
                      <div
                        key={entry.entryKey}
                        className="text-jj-14 leading-relaxed text-[var(--md-sys-color-on-surface)]"
                      >
                        <MathMarkdown content={entry.text} />
                        {isRunning && item.id === streamingAssistantId && <span className="jj-stream-cursor" aria-hidden="true">▍</span>}
                      </div>
                    );
                  }
                  return (
                    <div
                      key={entry.entryKey}
                      className={`px-3 py-1.5 rounded-xl text-jj-11-5 flex items-center gap-2 border ${
                        entry.isError
                          ? 'bg-[var(--md-sys-color-error-container)] border-[var(--md-sys-color-error)]/30 text-[var(--md-sys-color-error)]'
                          : 'bg-[var(--md-sys-color-surface-container-low)] border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface-variant)]'
                      } ${entry.pending ? 'jj-live-pulse' : ''}`}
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
            !displayedItems.some((it) => it.id === streamingAssistantId && Boolean(it.reasoning)) && (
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
          <div className="pointer-events-none absolute bottom-3 left-0 right-0 flex justify-center z-30">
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
 *   - Mobile: clean 1-tap toggle between full-screen Conversation and full-screen Stage.
 */
export const SessionView: React.FC = () => {
  const { sessions,
    stageFileActiveIds,
    activeSessionId,
    mobileSessionPane,
    stepMode,
    chatDrawerOpen,
    setChatDrawerOpen,
    mainlineHallOpen, } = useAcademyStore(
    useShallow((s) => ({ sessions: s.doc.sessions, stageFileActiveIds: s.doc.stageFileActiveIds, activeSessionId: s.activeSessionId, mobileSessionPane: s.mobileSessionPane, stepMode: s.stepMode, chatDrawerOpen: s.chatDrawerOpen, setChatDrawerOpen: s.setChatDrawerOpen, mainlineHallOpen: s.mainlineHallOpen })),
  );
  const activeSession = (sessions ?? []).find((s) => s.id === activeSessionId) ?? null;
  const activeStage: StageKind = activeSession?.activeStage ?? 'none';
  const activeStageFileId =
    activeSession && isStageFileKind(activeStage)
      ? stageFileActiveIds?.[activeStage] ??
        activeSession.stageData?.stageFileActiveIds?.[activeStage] ??
        null
      : null;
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

  if (isMainlineWithBranches({ sessions }, activeSessionId) && mainlineHallOpen) {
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
      {mobileSessionPane === 'chat' && (
        <div className="md:hidden w-full h-full">
          <InlineSessionChat key={activeSessionId ?? 'none'} activeStage={activeStage} />
        </div>
      )}

      <main
        className={`flex-1 min-w-0 h-full relative overflow-hidden flex flex-col ${
          mobileSessionPane === 'chat' ? 'hidden md:flex' : 'flex'
        }`}
      >
        <div className="relative flex-1 min-h-0 min-w-0 overflow-hidden">
        <div
          key={stageRenderKey}
          data-testid="session-stage-pane"
          data-stage-file-id={activeStageFileId ?? ''}
          className="absolute inset-0 ui-view-enter"
        >
          <Suspense fallback={<StageLoadingFallback />}>
            {activeStage === 'canvas' && <CanvasWorkspace />}
            {activeStage === 'mindmap' && <MindmapView />}
            {activeStage === 'slide' && <SlideEditorView />}
            {activeStage === 'flashcard' && <FlashcardStageView />}
            {activeStage === 'note' && <NoteEditorView />}
            {activeStage === 'math' && <MathBoardView />}
          </Suspense>
        </div>

        {/* Idle Whale-chan Companion docked cleanly in bottom-right corner when NOT in explanation mode */}
        {!isExplainingActive && (
          <button
            type="button"
            onClick={() => setChatDrawerOpen(!chatDrawerOpen)}
            title="小鲸鱼待命中 · 点击展开/收起对话抽屉"
            className="no-print group fixed bottom-10 right-5 z-25 flex flex-col items-center gap-1 focus:outline-none transition-transform hover:scale-105 active:scale-95"
          >
            <span className="opacity-0 group-hover:opacity-100 transition-opacity px-2.5 py-0.5 rounded-full text-jj-10-5 font-medium bg-[var(--md-sys-color-surface-container-high)]/95 border border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface)] shadow-md whitespace-nowrap">
              点我对话 / 开始讲解
            </span>
            <img
              src="/sprites/idle.webp"
              alt="小鲸鱼待命"
              className={`w-20 h-20 object-contain ${SHADOW_CLASSES.idleCompanion} animate-companion-float select-none`}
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
