import React from 'react';
import { ChevronDown, ChevronRight, Wrench } from 'lucide-react';
import { InlineMath } from '@/components/MathMarkdown';

/** Shared drawer visual primitives for official assistant timelines and speculative prefetch records. */

export const ChatReasoningBlock: React.FC<{
  text: string;
  open: boolean;
  onToggle: () => void;
  active?: boolean;
  label?: string;
  durationSec?: number;
}> = ({ text, open, onToggle, active = false, label, durationSec }) => (
  <div className="rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] overflow-hidden">
    <button
      type="button"
      onClick={onToggle}
      className={`w-full px-3 py-1.5 flex items-center gap-1.5 text-jj-11-5 ${
        active
          ? 'text-[var(--md-sys-color-primary)] font-medium'
          : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
      }`}
    >
      {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
      {active ? (
        <>
          <span className="w-1.5 h-1.5 rounded-full bg-[var(--md-sys-color-primary)] animate-pulse" />
          <span>思考中... ({text.length} 字)</span>
        </>
      ) : (
        <span>
          {label ?? '已完成思考'} ({text.length} 字
          {durationSec ? ` · ${durationSec}s` : ''})
        </span>
      )}
    </button>
    {open && (
      <div className="px-3 pb-2.5 text-jj-12 leading-relaxed text-[var(--md-sys-color-on-surface-variant)] whitespace-pre-wrap border-t border-[var(--md-sys-color-outline-variant)] pt-2">
        <InlineMath text={text} className="whitespace-pre-wrap" />
      </div>
    )}
  </div>
);

export const ChatToolRow: React.FC<{
  toolName: string;
  text: string;
  isError?: boolean;
  pending?: boolean;
}> = ({ toolName, text, isError, pending }) => (
  <div
    className={`px-3 py-1.5 rounded-xl text-jj-11-5 flex items-center gap-2 border ${
      isError
        ? 'bg-[var(--md-sys-color-error-container)] border-[var(--md-sys-color-error)]/30 text-[var(--md-sys-color-error)]'
        : 'bg-[var(--md-sys-color-surface-container)] border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface-variant)]'
    } ${pending ? 'animate-pulse' : ''}`}
  >
    <Wrench className="w-3.5 h-3.5 shrink-0 text-[var(--md-sys-color-primary)]" />
    <span className="font-mono text-jj-11 text-[var(--md-sys-color-primary)]">{toolName}</span>
    <span className="truncate flex-1">
      <InlineMath text={pending && !text ? '执行中…' : text} />
    </span>
  </div>
);
