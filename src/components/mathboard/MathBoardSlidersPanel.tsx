import type { FC } from 'react';
import { Plus, SlidersHorizontal, X } from 'lucide-react';
import type { MathBoardObject, MathBoardSlider } from '@/types/mathboard';

interface SlidersPanelProps {
  sliders: MathBoardSlider[];
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  onReplace: (next: MathBoardObject) => void;
  onAddSlider: () => void;
  onEdit?: (id: string) => void;
  onClose?: () => void;
}

const formatValue = (value: number) => {
  if (!Number.isFinite(value)) return '—';
  return String(Number(value.toFixed(6)));
};

/** Dedicated left-side parameter controls, alongside algebra and tools. */
export const SlidersPanel: FC<SlidersPanelProps> = ({
  sliders,
  selectedId = null,
  onSelect,
  onReplace,
  onAddSlider,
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
        className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] transition-colors hover:opacity-90"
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
          className="rounded-full p-1 text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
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
        sliders.map((slider) => {
          const active = selectedId === slider.id;
          const min = Number.isFinite(slider.min) ? slider.min : 0;
          const max = Number.isFinite(slider.max) ? slider.max : 1;
          const step = Number.isFinite(slider.step) && slider.step > 0 ? slider.step : 0.1;
          const value = Number.isFinite(slider.value) ? Math.max(min, Math.min(max, slider.value)) : min;
          return (
            <div
              key={slider.id}
              data-testid="mb-slider-row"
              data-slider-id={slider.id}
              data-slider-name={slider.name}
              className={`space-y-2 rounded-2xl border p-3 transition-colors ${
                active
                  ? 'border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary-container)]/25'
                  : 'border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)]'
              } ${slider.hidden ? 'opacity-55' : ''}`}
            >
              <div className="flex min-w-0 items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-mono text-jj-12-5 font-semibold">
                  {slider.name}
                </span>
                <output
                  data-testid="mb-slider-value"
                  htmlFor={`mb-slider-range-${slider.id}`}
                  className="rounded-full bg-[var(--md-sys-color-surface-container-high)] px-2 py-0.5 font-mono text-jj-11 tabular-nums text-[var(--md-sys-color-primary)]"
                >
                  {formatValue(slider.value)}
                </output>
                {onEdit && (
                  <button
                    type="button"
                    data-testid="mb-slider-edit"
                    onClick={() => onEdit(slider.id)}
                    className="rounded-full px-2 py-0.5 text-jj-10-5 font-medium text-[var(--md-sys-color-primary)] hover:bg-[var(--md-sys-color-surface-container-high)]"
                    title={`编辑 ${slider.name} 的范围、步长与位置`}
                  >
                    属性
                  </button>
                )}
              </div>
              <input
                id={`mb-slider-range-${slider.id}`}
                type="range"
                data-testid="mb-slider-range"
                data-slider-id={slider.id}
                aria-label={`调整滑动条 ${slider.name}`}
                min={min}
                max={max}
                step={step}
                value={value}
                disabled={max <= min}
                onFocus={() => onSelect?.(slider.id)}
                onPointerDown={() => onSelect?.(slider.id)}
                onChange={(event) => {
                  const next = Number(event.target.value);
                  if (!Number.isFinite(next)) return;
                  onSelect?.(slider.id);
                  onReplace({ ...slider, value: next });
                }}
                className="h-1.5 w-full cursor-pointer accent-[var(--md-sys-color-primary)] disabled:cursor-not-allowed"
              />
              <div className="flex items-center justify-between font-mono text-jj-9-5 text-[var(--md-sys-color-on-surface-variant)]">
                <span>{formatValue(slider.min)}</span>
                <span>步长 {formatValue(slider.step)}</span>
                <span>{formatValue(slider.max)}</span>
              </div>
            </div>
          );
        })
      )}
    </div>
  </div>
);
