import { memo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { ChevronDown, ChevronRight, RotateCw, Wrench } from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { InlineMath, MathMarkdown } from '@/components/MathMarkdown';
import type { SessionMessage } from '@/types/models';
import { assistantEntries } from '@/utils/messageTimeline';

/** Distinguish automatically prepared messages from a typed user request. */
export function PrefillLabel({ id }: { id: string }) {
  const match = /^prefill-(\d+)-/.exec(id);
  if (!match) return null;
  return (
    <span className="px-2 text-jj-10 text-[var(--md-sys-color-on-surface-variant)]">
      后台预填 · Step {match[1]}
    </span>
  );
}

export function ChatEmptyState({ mode, step }: {
  mode: 'hall' | 'picker' | 'branch' | 'chat';
  step: number;
}) {
  const n = Math.max(1, step);
  return (
    <div
      data-testid={mode === 'hall' ? 'mainline-hall-chat-empty' : undefined}
      className="px-3 py-8 text-center text-jj-11-5 text-[var(--md-sys-color-on-surface-variant)] leading-relaxed"
    >
      {mode === 'chat' && '在下方输入学习问题，开始对话。'}
      {mode === 'hall' && <>这里是主线大厅。<br />在左侧继续与主线讨论课程安排，在右上打开学习文件，在右下进入各条支线。</>}
      {mode === 'picker' && <>当前只看追问分支。<br />输入问题会自动创建 Step {n} 的追问分支。退出讲解后可查看原课堂对话。</>}
      {mode === 'branch' && <>这是 Step {n} 的一条追问分支。<br />可在这里继续追问或改动画布，主线与其它分支不会被修改。</>}
    </div>
  );
}

function ChatReasoningBlock({ text, active, interrupted, durationSec }: {
  text: string;
  active: boolean;
  interrupted: boolean;
  durationSec?: number;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] overflow-hidden">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(value => !value)}
        className={`w-full px-3 py-1.5 flex items-center gap-1.5 text-jj-11-5 ${
          active
            ? 'text-[var(--md-sys-color-primary)] font-medium'
            : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
        }`}
      >
        {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        {active ? (
          <>
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--md-sys-color-primary)] jj-live-pulse" />
            <span>思考中... ({text.length} 字)</span>
          </>
        ) : (
          <span>
            {interrupted ? '思考已中断' : '已完成思考'} ({text.length} 字
            {durationSec ? ` · ${durationSec}s` : ''})
          </span>
        )}
      </button>
      {open && (
        <div className="px-3 pb-2.5 text-jj-12 leading-relaxed text-[var(--md-sys-color-on-surface-variant)] whitespace-pre-wrap wrap-anywhere border-t border-[var(--md-sys-color-outline-variant)] pt-2">
          <InlineMath text={text} className="whitespace-pre-wrap" />
        </div>
      )}
    </div>
  );
}

// Mount only expanded payloads. Tool output can include source code, TeX or
// untrusted HTML, none of which should enter the Markdown renderer.
const ToolPayload = memo(function ToolPayload({ label, value }: { label: string; value: string }) {
  let display = value;
  if (/^\s*(?:\{|\[)/.test(value)) {
    try {
      const parsed = JSON.parse(value);
      // Keep already formatted JSON and preserve exact large numbers/duplicate keys.
      if (JSON.stringify(parsed) === value.trim()) display = JSON.stringify(parsed, null, 2);
    } catch {
      // Plain text and budget-truncated JSON remain readable verbatim.
    }
  }
  return (
    <div className="min-w-0">
      <div className="mb-1 font-medium text-[var(--md-sys-color-on-surface-variant)]">{label}</div>
      <pre tabIndex={0} aria-label={label}
        className="m-0 max-h-[min(32dvh,18rem)] overflow-auto overscroll-contain select-text whitespace-pre-wrap wrap-anywhere rounded-lg bg-[var(--md-sys-color-surface)] px-2.5 py-2 font-mono text-jj-12 leading-relaxed text-[var(--md-sys-color-on-surface)]">{display}</pre>
    </div>
  );
});

export const ChatToolRow = memo(function ChatToolRow({ toolName, arguments: args, text, isError, pending }: {
  toolName: string;
  arguments?: string;
  text: string;
  isError?: boolean;
  pending?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const status = pending ? (args == null ? '准备中' : '执行中') : isError ? '失败' : '已完成';
  return (
    <div data-chat-tool={toolName}
      className={`min-w-0 max-w-full overflow-hidden rounded-xl text-jj-11-5 border ${
        isError
          ? 'bg-[var(--md-sys-color-error-container)] border-[var(--md-sys-color-error)]/30 text-[var(--md-sys-color-error)]'
          : 'bg-[var(--md-sys-color-surface-container)] border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface-variant)]'
      }`}
    >
      <button type="button" aria-expanded={open} onClick={() => setOpen(value => !value)}
        className="w-full min-h-9 flex items-center gap-1.5 px-3 py-1.5 text-left hover:bg-[var(--md-sys-color-surface-container-high)] focus-visible:-outline-offset-2">
        {open ? <ChevronDown className="w-3.5 h-3.5 shrink-0" /> : <ChevronRight className="w-3.5 h-3.5 shrink-0" />}
        <Wrench className="w-3.5 h-3.5 shrink-0 text-[var(--md-sys-color-primary)]" />
        <span className="min-w-0 flex-1 truncate font-mono text-jj-11 text-[var(--md-sys-color-primary)]" title={toolName}>{toolName}</span>
        {pending && <span className="w-1.5 h-1.5 rounded-full bg-[var(--md-sys-color-primary)] jj-live-pulse" />}
        <span className="shrink-0">{status}</span>
      </button>
      {open && (
        <div className="space-y-2 border-t border-[var(--md-sys-color-outline-variant)] px-3 py-2.5">
          <ToolPayload label="调用参数" value={args ?? (pending ? '正在接收参数…' : '未记录调用参数')} />
          <ToolPayload label="返回值" value={pending ? '等待工具返回…' : text || '（空）'} />
        </div>
      )}
    </div>
  );
});

type Activity = 'idle' | 'streaming' | 'thinking' | 'planning' | 'prefill';

/** Stable historical message references skip all entry and Markdown work during a stream. */
export const AssistantTimeline = memo(function AssistantTimeline({ message, activity, className }: {
  message: SessionMessage;
  activity: Activity;
  className?: string;
}) {
  const entries = assistantEntries(message);
  let lastReasoning = entries.length - 1;
  while (lastReasoning >= 0 && entries[lastReasoning].kind !== 'reasoning') lastReasoning--;
  if (!entries.length && activity === 'planning') {
    return <span className="text-xs text-[var(--md-sys-color-primary)] jj-live-pulse">学习管家正在规划与调度中...</span>;
  }
  if (!entries.length && activity === 'prefill') {
    return <span role="status" className="px-1 text-xs text-[var(--md-sys-color-primary)] jj-live-pulse">正在后台准备下一步…</span>;
  }
  const timeline = entries.map((entry, index) => {
    const last = index === entries.length - 1;
    // Streams append in order. Finishing a tool updates its existing slot.
    const key = entry.kind + ':' + index;
    if (entry.kind === 'reasoning') {
      return (
        <ChatReasoningBlock key={key} text={entry.text}
          active={last && (activity === 'thinking' || activity === 'planning' || activity === 'prefill')}
          interrupted={entries[index + 1]?.kind === 'failure' || entries[index + 1]?.kind === 'system'}
          durationSec={index === lastReasoning ? message.thinkingDurationSec : undefined} />
      );
    }
    if (entry.kind === 'tool') return <ChatToolRow key={key + ':' + entry.toolCallId} {...entry} />;
    if (entry.kind === 'failure' || entry.kind === 'system') {
      // Earlier failures separate thinking attempts. Only the current error needs a notice.
      if (entry.kind === 'failure' && (!last || !message.isError)) return null;
      const label = entry.kind === 'failure' ? '中断原因' : '系统消息';
      return (
        <div key={key} role="note" aria-label={label}
          className="flex items-baseline gap-2 px-1 text-jj-11-5 leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">
          <span className="shrink-0 font-medium">{label}</span>
          <div className={`min-w-0 wrap-anywhere ${last && message.isError ? 'text-[var(--md-sys-color-error)]' : ''}`}>
            {entry.text}
          </div>
        </div>
      );
    }
    if (!entry.text) return null;
    return (
      <div key={key} className={className}>
        <MathMarkdown content={entry.text} />
        {last && (activity === 'streaming' || activity === 'prefill') && <span className="jj-stream-cursor" aria-hidden="true">▍</span>}
      </div>
    );
  });
  if (message.isError && message.id.startsWith('prefill-') && activity === 'idle') {
    return <>{timeline}<div role="status" className="px-1 text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">
      预填中断，已保留生成的内容
    </div></>;
  }
  return timeline;
});

export function MessageRetryButton({ promptId }: { promptId: number }) {
  const { isRunning, retryBusy, retryBlocked, retryLastAction } = useAcademyStore(useShallow(s => ({
    isRunning: s.isRunning,
    retryBusy: s.retryBusy,
    retryBlocked: s.conciergeRunning || s.isTtsSpeaking,
    retryLastAction: s.retryLastAction,
  })));
  return (
    <button
      type="button"
      disabled={isRunning || retryBusy || retryBlocked}
      onClick={() => void retryLastAction(promptId)}
      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-jj-11 font-medium bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] hover:opacity-90 disabled:opacity-45 disabled:cursor-not-allowed"
    >
      <RotateCw className={retryBusy ? 'w-3 h-3 animate-spin' : 'w-3 h-3'} />
      <span>{retryBusy ? '重试中…' : '重试这条消息'}</span>
    </button>
  );
}
