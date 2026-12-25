import { ShapeIcon } from './SlideShape';
import React from 'react';
import { ArrowDown, ArrowUp, Copy, GripVertical, Plus, Trash2 } from 'lucide-react';
import type { SlideFrame } from '@/types/models';
import type { SlideThemeId, SlideThemeSpec } from './slidePresets';
import { slideBlockPercentStyle } from './slideBlockStyle';
import { InlineMath } from '@/components/MathMarkdown';
import { useSlideReorder } from './slideReorder';

interface SlideFrameStripProps {
  frames: SlideFrame[];
  safeFrameIdx: number;
  theme: SlideThemeSpec;
  slideTheme: SlideThemeId;
  onSelectFrame: (idx: number) => void;
  onMoveFrame: (idx: number, dir: -1 | 1) => void;
  onDuplicateFrame: (idx: number) => void;
  onDeleteFrame: (idx: number) => void;
  onAddFrame: () => void;
  stepNumbers: ReadonlyMap<string, number>;
  onReorderFrames: (from: number, to: number) => void;
}

/** Left-hand frame strip with proportional mini-previews and per-frame actions. */
export const SlideFrameStrip: React.FC<SlideFrameStripProps> = ({
  frames,
  safeFrameIdx,
  theme,
  slideTheme,
  onSelectFrame,
  onMoveFrame,
  onDuplicateFrame,
  onDeleteFrame,
  onAddFrame,
  stepNumbers,
  onReorderFrames,
}) => {
  const reorder = useSlideReorder(frames, onReorderFrames);
  return (
    <div data-slide-pager="" className="jj-slide-strip no-print flex md:flex-col w-full md:w-44 shrink-0 p-1.5 md:p-2.5 gap-1.5 md:gap-2 overflow-x-auto md:overflow-x-hidden md:overflow-y-auto bg-[var(--md-sys-color-surface-container-low)] border-b md:border-b-0 md:border-r border-[var(--md-sys-color-outline-variant)]">
      {frames.map((f, idx) => {
        const active = idx === safeFrameIdx;
        return (
          <div
            key={f.id}
            data-ctx-slide-frame-idx={idx}
            onContextMenu={() => onSelectFrame(idx)}
            className={`group relative w-32 md:w-full shrink-0 text-left p-1.5 rounded-xl border cursor-pointer transition ${
              active
                ? 'border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary-container)]/35'
                : 'border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)]'
            }`}
          >
            <button
              type="button"
              aria-label={`第 ${idx + 1} 页 ${f.title}${f.hidden ? '（已隐藏）' : ''}`}
              aria-current={active ? 'page' : undefined}
              onClick={() => onSelectFrame(idx)}
              onClickCapture={reorder.suppressDropClick}
              onPointerDown={e => reorder.start(e, idx)}
              aria-description={stepNumbers.has(f.id) ? 'Step ' + stepNumbers.get(f.id) + '，拖到已讲解页可交换顺序' : '拖动排序'}
              title="拖动排序 · 两页都有 Step 时交换"
              className="absolute inset-0 z-10 flex cursor-grab select-none items-end rounded-xl p-1.5"
            >
              {frames.length > 1 && (
                <span data-slide-grip="" aria-hidden="true" className="grid size-6 touch-none place-items-center text-[var(--md-sys-color-on-surface-variant)]">
                  <GripVertical size={16} />
                </span>
              )}
            </button>
            {/* Mini proportional 16:9 thumbnail showing real block positions */}
            <div
              style={{ backgroundColor: theme.bg, color: theme.text }}
              className="relative aspect-video rounded-lg overflow-hidden mb-1.5 border border-jj-ink/15"
            >
              {f.blocks.filter(b => !b.hidden).map((b) => (
                <div
                  key={b.id}
                  style={slideBlockPercentStyle(b, theme)}
                  className={`absolute rounded-jj-2 ${
                    b.content.kind === 'callout'
                      ? 'bg-[var(--md-sys-color-tertiary)]/55'
                      : b.content.kind === 'table'
                        ? 'bg-[var(--md-sys-color-primary)]/45'
                        : b.content.kind === 'image'
                          ? 'bg-[var(--md-sys-color-mastery)]/45'
                          : slideTheme === 'dark'
                            ? 'bg-[var(--md-sys-color-surface-container-lowest)]/25'
                            : 'bg-[var(--md-sys-color-outline-variant)]'
                  }`}
                >{b.style?.shape && <ShapeIcon shape={b.style.shape} block={b} theme={theme} miniature />}</div>
              ))}
            </div>

            <div className="text-xs font-medium truncate" title={f.title}>
              <InlineMath text={f.title} />
            </div>
            <div className="relative flex h-6 items-center pl-6 text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
              <span className="jj-slide-meta truncate">
                {idx + 1}{stepNumbers.has(f.id) && ' · Step ' + stepNumbers.get(f.id)}
                {f.hidden && <span data-slide-hidden=""> · 已隐藏</span>}
              </span>
              <div
                className="jj-slide-row-actions absolute right-0 z-20 hidden md:flex items-center gap-0.5 opacity-0 pointer-events-none group-focus-within:opacity-100 transition-opacity"
              >
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => onMoveFrame(idx, -1)}
                  className="p-0.5 rounded hover:bg-[var(--md-sys-color-surface-container-lowest)]/10 disabled:opacity-30"
                  title="上移"
                >
                  <ArrowUp className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  disabled={idx === frames.length - 1}
                  onClick={() => onMoveFrame(idx, 1)}
                  className="p-0.5 rounded hover:bg-[var(--md-sys-color-surface-container-lowest)]/10 disabled:opacity-30"
                  title="下移"
                >
                  <ArrowDown className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => onDuplicateFrame(idx)}
                  className="p-0.5 rounded hover:bg-[var(--md-sys-color-surface-container-lowest)]/10"
                  title="复制页"
                >
                  <Copy className="w-3 h-3" />
                </button>
                {frames.length > 1 && (
                  <button
                    type="button"
                    onClick={() => onDeleteFrame(idx)}
                    className="p-0.5 rounded text-[var(--md-sys-color-error)] hover:bg-[var(--md-sys-color-error-container)]"
                    title="删除页"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })}
      <button
        type="button"
        onClick={onAddFrame}
        className="w-24 md:w-full shrink-0 py-2.5 rounded-xl border border-dashed border-[var(--md-sys-color-outline-variant)] text-xs text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)] hover:border-[var(--md-sys-color-primary)]/60 flex flex-col md:flex-row items-center justify-center gap-1 transition-colors"
      >
        <Plus className="w-3.5 h-3.5" />
        <span>新增幻灯片</span>
      </button>
    </div>
  );
};
