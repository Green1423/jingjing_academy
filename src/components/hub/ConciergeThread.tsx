import { useMemo, type Ref } from 'react';
import {
  ArrowLeft,
  Bot,
  Check,
  Copy,
  Volume2,
} from 'lucide-react';
import type { ConciergeSession } from '@/types/models';
import { InlineMath } from '@/components/MathMarkdown';
import { AssistantTimeline, ChatToolGroup } from '@/components/ChatRecordParts';
import { SwarmPanel } from '@/components/SwarmPanel';
import { AskUserCard } from '@/components/AskUserCard';
import { MessageAttachmentsRow } from '@/components/MessageAttachmentsRow';
import { groupStandaloneToolItems, timelineToolRowIds } from '@/utils/messageTimeline';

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
  const activeAssistantId = useMemo(() => {
    if (!conciergeRunning) return null;
    for (let i = concierge.messages.length - 1; i >= 0; i--) {
      if (concierge.messages[i].role === 'assistant') return concierge.messages[i].id;
    }
    return null;
  }, [conciergeRunning, concierge.messages]);
  const timelineRowIds = useMemo(() =>
    timelineToolRowIds(concierge.messages, concierge.isSystem ? 'sys-t-' : 'cm-t-'),
    [concierge.messages, concierge.isSystem]);

  return (
    <section ref={threadRef} className="space-y-5">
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
        {groupStandaloneToolItems(concierge.messages, timelineRowIds).map((segment) => {
          if (segment.kind === 'tool-group') {
            return <ChatToolGroup key={'tool-group:' + segment.start} items={segment.items} />;
          }
          const m = segment.item;
          if (m.role === 'tool') return null;
          if (m.role === 'user') {
            return (
              <div key={m.id} className="flex justify-end" data-ctx-msg-id={m.id} data-ctx-msg-text={m.text}>
                <div className="wrap-anywhere max-w-[85%] px-4 py-2.5 rounded-3xl rounded-br-md bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)]/70 text-jj-14 leading-relaxed whitespace-pre-wrap">
                  <MessageAttachmentsRow attachments={m.attachments} />
                  <InlineMath text={m.text} />
                </div>
              </div>
            );
          }
          const isActiveAssistant = m.id === activeAssistantId;
          return (
            <div key={m.id} className={`${isActiveAssistant ? '' : 'jj-deferred-item '}space-y-1.5`} data-ctx-msg-id={m.id} data-ctx-msg-text={m.text}>
              <div className="space-y-1.5 text-jj-14 leading-relaxed text-[var(--md-sys-color-on-surface)]">
                <AssistantTimeline message={m} activity={isActiveAssistant ? 'planning' : 'idle'} />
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
