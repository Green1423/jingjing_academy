import React from 'react';
import { Plus } from 'lucide-react';
import type { SlideBlock, SlideFrame } from '@/types/models';
import type { SlideThemeId, SlideThemeSpec } from './slidePresets';
import { slideBlockPercentStyle } from './slideBlockStyle';
import { InlineMath } from '@/components/MathMarkdown';
import { slideMarkdownDiagramKind } from './slideDiagramMarkdown';

function slideBlockOverviewLabel(block: SlideBlock): string {
  if (block.content.kind === 'text') {
    const diagramKind = slideMarkdownDiagramKind(block.content.markdown);
    if (diagramKind === 'chart') return '图表';
    if (diagramKind === 'flowchart') return '流程图';
    return block.content.markdown.replace(/[#*$]/g, '').slice(0, 36);
  }
  if (block.content.kind === 'callout') return block.content.title;
  return block.content.kind;
}

interface SlideOverviewProps {
  deckTitle: string;
  frames: SlideFrame[];
  safeFrameIdx: number;
  theme: SlideThemeSpec;
  slideTheme: SlideThemeId;
  onOpenFrame: (idx: number) => void;
  onClose: () => void;
  onAddFrame: () => void;
}

/** Grid overview of every slide frame; clicking a card jumps back to the editor on that frame. */
export const SlideOverview: React.FC<SlideOverviewProps> = ({
  deckTitle,
  frames,
  safeFrameIdx,
  theme,
  slideTheme,
  onOpenFrame,
  onClose,
  onAddFrame,
}) => {
  return (
    <div className="flex-1 overflow-y-auto p-5 md:p-8 bg-[var(--md-sys-color-surface)]">
      <div className="max-w-6xl mx-auto space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">
          全部幻灯片总览（<InlineMath text={deckTitle} /> · 共 {frames.length} 页）
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1 rounded-full text-xs bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)]"
          >
            返回编辑视图
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {frames.map((f, idx) => (
            <div
              key={f.id}
              data-ctx-slide-frame-idx={idx}
              onClick={() => onOpenFrame(idx)}
              className={`p-3 rounded-2xl border cursor-pointer transition space-y-2 ${
                idx === safeFrameIdx
                  ? 'border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary-container)]/30'
                  : 'border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] hover:bg-[var(--md-sys-color-surface-container)]'
              }`}
            >
              <div
                style={{ backgroundColor: theme.bg, color: theme.text }}
                className="relative aspect-video rounded-xl overflow-hidden border border-jj-ink/15"
              >
                {f.blocks.map((b) => (
                  <div
                    key={b.id}
                    style={slideBlockPercentStyle(b)}
                    className={`absolute rounded px-1 py-0.5 text-jj-7 overflow-hidden border ${
                      b.content.kind === 'callout'
                        ? 'bg-[var(--md-sys-color-tertiary)]/35 border-[var(--md-sys-color-tertiary)]/40'
                        : b.content.kind === 'table'
                          ? 'bg-[var(--md-sys-color-primary)]/25 border-[var(--md-sys-color-primary)]/35'
                          : b.content.kind === 'image'
                            ? 'bg-[var(--md-sys-color-mastery)]/25 border-[var(--md-sys-color-mastery)]/35'
                            : slideTheme === 'dark'
                              ? 'bg-[var(--md-sys-color-surface-container-lowest)]/10 border-jj-paper/15'
                              : 'bg-[var(--md-sys-color-scrim)]/5 border-jj-ink/10'
                    }`}
                  >
                    {slideBlockOverviewLabel(b)}
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium truncate">
                  {idx + 1}. <InlineMath text={f.title} />
                </span>
                <span className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)] shrink-0">
                  {f.blocks.length} 块
                </span>
              </div>
            </div>
          ))}
          <button
            type="button"
            onClick={onAddFrame}
            className="aspect-video rounded-2xl border-2 border-dashed border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-primary)] flex flex-col items-center justify-center gap-1.5 text-xs text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]"
          >
            <Plus className="w-5 h-5" />
            <span>新增幻灯片</span>
          </button>
        </div>
      </div>
    </div>
  );
};
