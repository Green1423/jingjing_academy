import React, { useState } from 'react';
import { MathMarkdown } from '@/components/MathMarkdown';
import { ChatReasoningBlock, ChatToolRow } from '@/components/ChatRecordParts';
import type { PrefetchPreview } from '@/types/prefetch';

/**
 * Speculative next-Step record rendered inside the conversation drawer while
 * the learner is still reading Step N. It is drawer-only (never part of
 * chatItems/doc.sessions); on Next the backend emits `consumed`, this block is
 * removed and the official replayed turn record takes its place.
 */
export const PrefetchDrawerRecord: React.FC<{ preview: PrefetchPreview }> = ({ preview }) => {
  const [reasoningOpen, setReasoningOpen] = useState(false);
  const isEmpty = !preview.reasoning && !preview.text && preview.tools.length === 0;
  return (
    <div
      data-testid="prefetch-drawer-record"
      className="rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] px-3 py-2.5 space-y-1.5"
    >
      <div className="flex items-center gap-2 text-jj-11-5">
        <span className="px-1.5 py-0.5 rounded-full text-jj-10 font-medium bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-on-tertiary-container)]">
          后台预取
        </span>
        <span className="font-medium text-[var(--md-sys-color-on-surface)]">
          下一步 · Step {preview.nextStepNumber}
        </span>
        <span
          className={`ml-auto inline-flex items-center gap-1 text-jj-10 ${
            preview.state === 'ready'
              ? 'text-[var(--md-sys-color-primary)]'
              : 'text-[var(--md-sys-color-on-surface-variant)]'
          }`}
        >
          {preview.state === 'running' && (
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--md-sys-color-primary)] animate-pulse" />
          )}
          {preview.state === 'ready' ? '已预生成' : '生成中…'}
        </span>
      </div>
      {isEmpty && (
        <div className="px-1 text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">
          后台预取下一步讲解中，思考、工具与回复会实时记录在这里…
        </div>
      )}
      {preview.reasoning && (
        <ChatReasoningBlock
          text={preview.reasoning}
          open={reasoningOpen}
          onToggle={() => setReasoningOpen((open) => !open)}
          label={preview.state === 'running' ? '预取思考中' : '预取已完成思考'}
        />
      )}
      {preview.tools.map((tool) => (
        <ChatToolRow
          key={`${preview.jobId}:${tool.id}`}
          toolName={tool.name}
          text={tool.content}
          isError={tool.isError}
        />
      ))}
      {preview.text && (
        <div className="px-1 text-jj-12 text-[var(--md-sys-color-on-surface)]">
          <MathMarkdown content={preview.text} />
        </div>
      )}
      <div className="px-1 text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
        {preview.state === 'ready'
          ? '预取内容已记录；点击「下一步」将直接呈现并转入正式对话记录。'
          : '预取仍在后台生成；点击「下一步」会合流等待这一份预取。'}
      </div>
    </div>
  );
};
