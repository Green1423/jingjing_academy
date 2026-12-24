import { ShapeIcon } from './SlideShape';
import React from 'react';
import { Plus } from 'lucide-react';
import type { SlideBlock, SlideFrame } from '@/types/models';
import type { SlideThemeId, SlideThemeSpec } from './slidePresets';
import { slideBlockPercentStyle } from './slideBlockStyle';
import { InlineMath } from '@/components/MathMarkdown';
import { slideMarkdownDiagramKind } from './slideDiagramMarkdown';
import { SlidePageMarkers } from './SlidePageMarkers';
import { useSlideReorder } from './slideReorder';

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
  stepNumbers: ReadonlyMap<string, number>;
  onReorderFrames: (from: number, to: number) => void;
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
  stepNumbers,
  onReorderFrames,
}) => {
  const reorder = useSlideReorder(frames, onReorderFrames);
  return (
    <div data-slide-pager="" className="flex-1 overflow-y-auto p-5 md:p-8 bg-[var(--md-sys-color-surface)]">
      <div className="max-w-6xl mx-auto space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="min-w-0 text-sm font-semibold [overflow-wrap:anywhere]">
            全部幻灯片总览（<InlineMath text={deckTitle} /> · 共 {frames.length} 页）
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 whitespace-nowrap px-3 py-1 rounded-full text-xs bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)]"
          >
            返回编辑视图
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {frames.map((f, idx) => (
            <div
              key={f.id}
              data-ctx-slide-frame-idx={idx}
              className={`relative flex flex-col gap-2 p-3 rounded-2xl border cursor-pointer ${
                idx === safeFrameIdx
                  ? 'border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary-container)]/30'
                  : 'border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] hover:bg-[var(--md-sys-color-surface-container)]'
              }`}
            >
              <button
                type="button"
                aria-label={`第 ${idx + 1} 页 ${f.title}${f.hidden ? '（已隐藏）' : ''}`}
                aria-current={idx === safeFrameIdx ? 'page' : undefined}
                onClick={() => onOpenFrame(idx)}
                onClickCapture={reorder.suppressDropClick}
                onPointerDown={e => reorder.start(e, idx)}
                aria-description={stepNumbers.has(f.id) ? 'Step ' + stepNumbers.get(f.id) + '，拖到已讲解页可交换顺序' : '拖动排序'}
                title="拖动排序 · 两页都有 Step 时交换"
                className="absolute inset-0 z-10 cursor-grab select-none rounded-2xl"
              >
                <SlidePageMarkers hidden={f.hidden} draggable={frames.length > 1} step={stepNumbers.get(f.id)} />
              </button>
              <div
                style={{ backgroundColor: theme.bg, color: theme.text }}
                className="relative aspect-video rounded-xl overflow-hidden border border-jj-ink/15"
              >
                {f.blocks.filter(b => !b.hidden).map((b) => (
                  <div
                    key={b.id}
                    style={slideBlockPercentStyle(b, theme)}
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
                    {b.style?.shape && <ShapeIcon shape={b.style.shape} block={b} theme={theme} miniature />}
                    <span className="relative">{b.style?.pageNumber ? idx + 1 : slideBlockOverviewLabel(b)}</span>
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
