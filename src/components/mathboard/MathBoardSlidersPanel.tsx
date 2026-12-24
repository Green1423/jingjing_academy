import type { FC } from 'react';
import { Plus, SlidersHorizontal, X } from 'lucide-react';
import type { MathBoardObject, MathBoardSlider } from '@/types/mathboard';
import { SliderControlCard } from './SliderControlCard';

interface SlidersPanelProps {
  sliders: MathBoardSlider[];
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  onReplace: (next: MathBoardObject) => void;
  onAddSlider: () => void;
  onDelete: (id: string) => void;
  onEdit?: (id: string) => void;
  onClose?: () => void;
}

/** Parameter controls in the sidebar; numeric edits and drags commit on confirmation. */
export const SlidersPanel: FC<SlidersPanelProps> = ({
  sliders,
  selectedId = null,
  onSelect,
  onReplace,
  onAddSlider,
  onDelete,
  onEdit,
  onClose,
}) => (
  <div className="flex h-full min-h-0 flex-1 flex-col" data-testid="mb-sliders-panel">
    <div className="flex shrink-0 items-center gap-2 border-b border-[var(--md-sys-color-outline-variant)]/70 px-3 py-2.5">
      <span className="inline-flex min-w-0 items-center gap-1.5 text-jj-12 font-semibold">
        <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--md-sys-color-primary)]" aria-hidden="true" />
        <span>滑动条</span>
      </span>
      <span className="rounded-full bg-[var(--md-sys-color-surface-container-high)] px-1.5 py-0.5 text-jj-10 tabular-nums text-[var(--md-sys-color-on-surface-variant)]">
        {sliders.length}
      </span>
      <span className="flex-1" />
      <button
        type="button"
        data-testid="mb-sliders-add"
        onClick={onAddSlider}
        title="添加滑动条"
        aria-label="添加滑动条"
        className="jj-btn-sm jj-btn-icon inline-flex h-7 w-7 items-center justify-center rounded-full bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] transition-colors hover:opacity-90"
      >
        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      {onClose && (
        <button
          type="button"
          data-testid="mb-close-sliders"
          onClick={onClose}
          title="关闭侧边栏"
          aria-label="关闭侧边栏"
          className="jj-btn-sm jj-btn-icon rounded-full p-1 text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
    </div>

    <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3" data-testid="mb-slider-list">
      {sliders.length === 0 ? (
        <div className="space-y-2 py-6 text-center text-jj-11 leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">
          <p>还没有滑动条</p>
          <button
            type="button"
            onClick={onAddSlider}
            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--md-sys-color-primary-container)] px-3 py-1.5 font-medium text-[var(--md-sys-color-on-primary-container)] hover:opacity-90"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            添加滑动条
          </button>
        </div>
      ) : (
        sliders.map((slider) => (
          <SliderControlCard
            key={slider.id}
            slider={slider}
            active={selectedId === slider.id}
            testIds={{
              row: 'mb-slider-row',
              value: 'mb-slider-value',
              input: 'mb-slider-value-input',
              edit: 'mb-slider-edit',
              range: 'mb-slider-range',
            }}
            onSelect={(id) => onSelect?.(id)}
            onCommit={(value) => onReplace({ ...slider, value })}
            onDelete={onDelete}
            onEdit={onEdit}
          />
        ))
      )}
    </div>
  </div>
);
