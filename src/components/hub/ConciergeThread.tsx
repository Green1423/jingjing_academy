import type { Ref } from 'react';
import { ArrowLeft, Bot, Check, Copy, Volume2, Wrench } from 'lucide-react';
import type { ConciergeSession } from '@/types/models';
import { MathMarkdown } from '@/components/MathMarkdown';
import { SwarmPanel } from '@/components/SwarmPanel';
import { AskUserCard } from '@/components/AskUserCard';
import { MessageAttachmentsRow } from '@/components/MessageAttachmentsRow';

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
  return (
    <section ref={threadRef} className="space-y-5 animate-fade-in-up">
      {/* Top Back-to-Home Bar — highlighted when scrolled to top to return to Hub & fold this session */}
      <div className="max-w-3xl mx-auto flex flex-col gap-3">
        <div
          className={`flex items-center justify-between gap-3 px-4 py-2.5 rounded-2xl border transition-all ${
            isAtTop
              ? 'bg-[var(--md-sys-color-primary-container)]/45 border-[var(--md-sys-color-primary)]/45 shadow-md'
              : 'bg-[var(--md-sys-color-surface-container-low)] border-[var(--md-sys-color-outline-variant)]'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Bot className="w-4 h-4 text-[var(--md-sys-color-primary)] shrink-0" />
            <span className="text-xs md:text-[13px] font-semibold truncate">
              {concierge.isSystem
                ? '系统学习管家 · 初始化与进度同步'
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
            return (
              <div
                key={m.id}
                className={`px-3 py-1.5 rounded-xl text-[11.5px] flex items-center gap-2 border ${
                  m.isError
                    ? 'bg-red-500/10 border-red-500/30 text-red-300'
                    : 'bg-[var(--md-sys-color-surface-container-low)] border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface-variant)]'
                }`}
              >
                <Wrench className="w-3.5 h-3.5 shrink-0 text-[var(--md-sys-color-primary)]" />
                <span className="font-mono text-[11px] text-[var(--md-sys-color-primary)] shrink-0">
                  {m.toolName}
                </span>
                <span className="truncate flex-1">{m.text}</span>
              </div>
            );
          }
          if (m.role === 'user') {
            return (
              <div key={m.id} className="flex justify-end" data-ctx-msg-id={m.id} data-ctx-msg-text={m.text}>
                <div className="max-w-[85%] px-4 py-2.5 rounded-3xl rounded-br-md bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)]/70 text-[14px] leading-relaxed whitespace-pre-wrap">
                  <MessageAttachmentsRow attachments={m.attachments} />
                  {m.text}
                </div>
              </div>
            );
          }
          return (
            <div key={m.id} className="space-y-1.5" data-ctx-msg-id={m.id} data-ctx-msg-text={m.text}>
              <div className="text-[14px] leading-relaxed text-[var(--md-sys-color-on-surface)]">
                {m.text ? (
                  <MathMarkdown content={m.text} />
                ) : conciergeRunning ? (
                  <span className="text-xs text-[var(--md-sys-color-primary)] animate-pulse">
                    学习管家正在规划与调度中...
                  </span>
                ) : null}
              </div>
              {m.text && (
                <div className="flex items-center gap-2 text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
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
