import { useState, type Ref } from 'react';
import {
  ArrowLeft,
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Volume2,
  Wrench,
} from 'lucide-react';
import type { ConciergeSession } from '@/types/models';
import { InlineMath, MathMarkdown } from '@/components/MathMarkdown';
import { SwarmPanel } from '@/components/SwarmPanel';
import { AskUserCard } from '@/components/AskUserCard';
import { MessageAttachmentsRow } from '@/components/MessageAttachmentsRow';
import { timelineToolRowIds } from '@/utils/messageTimeline';

interface ConciergeThreadProps {
  threadRef: Ref<HTMLDivElement>;
  concierge: ConciergeSession;
  isAtTop: boolean;
  conciergeRunning: boolean;
  copiedId: string | null;
  onBackHome: () => void;
  onCopy: (messageId: string, text: string) => void;
  onSpeak: (text: string) => void;
}

/** Dedicated full-page Study Concierge thread: header bar, messages, swarm and ask-user cards. */
export function ConciergeThread({
  threadRef,
  concierge,
  isAtTop,
  conciergeRunning,
  copiedId,
  onBackHome,
  onCopy,
  onSpeak,
}: ConciergeThreadProps) {
  const [expandedReasoning, setExpandedReasoning] = useState<Record<string, boolean>>({});
  const activeAssistantId = conciergeRunning
    ? [...concierge.messages].reverse().find((message) => message.role === 'assistant')?.id ?? null
    : null;
  const timelineRowIds = timelineToolRowIds(
    concierge.messages,
    concierge.isSystem ? 'sys-t-' : 'cm-t-',
  );

  return (
    <section ref={threadRef} className="space-y-5 animate-fade-in-up">
      {/* Top Back-to-Home Bar — highlighted when scrolled to top to return to Hub & fold this session */}
      <div className="max-w-3xl mx-auto flex flex-col gap-3">
        <div
          className={`flex items-center justify-between gap-3 px-4 py-2.5 rounded-2xl border transition ${
            isAtTop
              ? 'bg-[var(--md-sys-color-primary-container)]/45 border-[var(--md-sys-color-primary)]/45 shadow-md'
              : 'bg-[var(--md-sys-color-surface-container-low)] border-[var(--md-sys-color-outline-variant)]'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Bot className="w-4 h-4 text-[var(--md-sys-color-primary)] shrink-0" />
            <span className="text-xs md:text-jj-13 font-semibold truncate">
              {concierge.isSystem
                ? '系统学习管家 · 初始化与进度同步'
                : concierge.id === 'concierge-exam'
                  ? '命题老师 · 学习任务与定时抽查命题'
                  : '教务处学习管家 · 规划课程与布置讲解任务'}
            </span>
          </div>
          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] hover:opacity-90 shadow-sm shrink-0 transition-opacity"
            title="返回笔记本主页并折叠收纳此管家会话"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>回到主页</span>
          </button>
        </div>
        <div className="h-px bg-gradient-to-r from-transparent via-[var(--md-sys-color-primary)]/40 to-transparent" />
      </div>

      {/* Concierge Conversation Messages */}
      <div className="max-w-3xl mx-auto space-y-4">
        {concierge.messages.map((m) => {
          if (m.role === 'tool') {
            if (timelineRowIds.has(m.id)) return null;
            return (
              <div
                key={m.id}
                className={`px-3 py-1.5 rounded-xl text-jj-11-5 flex items-center gap-2 border ${
                  m.isError
                    ? 'bg-[var(--md-sys-color-error-container)] border-[var(--md-sys-color-error)]/30 text-[var(--md-sys-color-error)]'
                    : 'bg-[var(--md-sys-color-surface-container-low)] border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface-variant)]'
                }`}
              >
                <Wrench className="w-3.5 h-3.5 shrink-0 text-[var(--md-sys-color-primary)]" />
                <span className="font-mono text-jj-11 text-[var(--md-sys-color-primary)] shrink-0">
                  {m.toolName}
                </span>
                <span className="truncate flex-1">
                  <InlineMath text={m.text} />
                </span>
              </div>
            );
          }
          if (m.role === 'user') {
            return (
              <div key={m.id} className="flex justify-end" data-ctx-msg-id={m.id} data-ctx-msg-text={m.text}>
                <div className="max-w-[85%] px-4 py-2.5 rounded-3xl rounded-br-md bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)]/70 text-jj-14 leading-relaxed whitespace-pre-wrap">
                  <MessageAttachmentsRow attachments={m.attachments} />
                  <InlineMath text={m.text} />
                </div>
              </div>
            );
          }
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
          > = m.timeline?.length
            ? m.timeline.map((entry, idx) => ({
                ...entry,
                entryKey: `${m.id}:e:${idx}`,
              }))
            : [
                ...(m.reasoning
                  ? [
                      {
                        kind: 'reasoning' as const,
                        text: m.reasoning,
                        entryKey: `${m.id}:legacy-reasoning`,
                      },
                    ]
                  : []),
                ...(m.text
                  ? [
                      {
                        kind: 'text' as const,
                        text: m.text,
                        entryKey: `${m.id}:legacy-text`,
                      },
                    ]
                  : []),
              ];
          const isActiveAssistant = m.id === activeAssistantId;
          const lastReasoningIdx = displayEntries.reduce(
            (last, entry, idx) => (entry.kind === 'reasoning' ? idx : last),
            -1,
          );
          return (
            <div key={m.id} className="jj-deferred-item space-y-1.5" data-ctx-msg-id={m.id} data-ctx-msg-text={m.text}>
              <div className="space-y-1.5 text-jj-14 leading-relaxed text-[var(--md-sys-color-on-surface)]">
                {displayEntries.map((entry, entryIdx) => {
                  if (entry.kind === 'reasoning') {
                    const open = expandedReasoning[entry.entryKey] ?? false;
                    const activeThinking =
                      isActiveAssistant && entryIdx === displayEntries.length - 1;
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
                              <span className="w-1.5 h-1.5 rounded-full bg-[var(--md-sys-color-primary)] jj-live-pulse" />
                              <span>思考中...</span>
                            </>
                          ) : (
                            <span>
                              已完成思考
                              {entryIdx === lastReasoningIdx && m.thinkingDurationSec
                                ? `，用时 ${m.thinkingDurationSec} 秒`
                                : ''}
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
                      <div key={entry.entryKey}>
                        <MathMarkdown content={entry.text} />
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
                      <span className="font-mono text-jj-11 text-[var(--md-sys-color-primary)] shrink-0">
                        {entry.toolName}
                      </span>
                      <span className="truncate flex-1">
                        <InlineMath text={entry.pending && !entry.text ? '执行中…' : entry.text} />
                      </span>
                    </div>
                  );
                })}
                {displayEntries.length === 0 && isActiveAssistant && (
                  <span className="text-xs text-[var(--md-sys-color-primary)] jj-live-pulse">
                    学习管家正在规划与调度中...
                  </span>
                )}
              </div>
              {m.text && (
                <div className="flex items-center gap-2 text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">
                  <button
                    type="button"
                    onClick={() => onCopy(m.id, m.text)}
                    className="p-1 rounded hover:bg-[var(--md-sys-color-surface-container-high)]"
                    title="复制"
                  >
                    {copiedId === m.id ? (
                      <Check className="w-3.5 h-3.5 text-[var(--md-sys-color-mastery)]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onSpeak(m.text)}
                    className="p-1 rounded hover:bg-[var(--md-sys-color-surface-container-high)]"
                    title="朗读"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          );
        })}

        <SwarmPanel />
        <AskUserCard variant="inline" />
      </div>
    </section>
  );
}
