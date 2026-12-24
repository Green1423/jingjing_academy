import { usePanelPresence } from '@/utils/motion';
import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, SlidersHorizontal } from 'lucide-react';
import { SliderControlCard, type SliderControlModel } from './SliderControlCard';

interface GraphSlidersDockProps {
  sliders: SliderControlModel[];
  selectedId?: string | null;
  onSelect: (id: string) => void;
  /** Graph-only transient value while dragging; must not persist/change revision. */
  onPreview?: (sliderId: string, value: number) => void;
  onPreviewEnd?: (sliderId: string) => void;
  onCommit: (sliderId: string, value: number) => void;
  onDelete: (id: string) => void;
  onEdit?: (id: string) => void;
}

/**
 * On-graph slider controls. Visible by default whenever the board has
 * parameters; collapse to a compact pill to reclaim canvas area, then expand
 * from the pill. On-graph rows accept the whole track for touch seeking and
 * preview geometry live while dragging; persisted commits happen once on
 * release/Enter/blur inside each row.
 */
export const GraphSlidersDock: React.FC<GraphSlidersDockProps> = ({
  sliders,
  selectedId = null,
  onSelect,
  onPreview,
  onPreviewEnd,
  onCommit,
  onDelete,
  onEdit,
}) => {
  const [open, setOpen] = useState(true);
  const dock = usePanelPresence(open);
  useEffect(() => {
    if (sliders.length === 0) setOpen(true);
  }, [sliders.length]);
  if (sliders.length === 0) return null;

  return (
    <div
      data-mb-graph-sliders=""
      data-testid="mb-graph-sliders"
      data-collapsed={open ? 'false' : 'true'}
      className="no-print pointer-events-none absolute bottom-3 left-3 z-40 w-[286px] max-w-[calc(100%-1.5rem)]"
    >
      {dock.mounted ? (
        <div {...dock.props} data-panel="bottom"
          role="region"
          aria-label="图上滑动条"
          className="pointer-events-auto overflow-hidden rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]/95 shadow-2xl"
        >
          <div className="flex items-center gap-2 border-b border-[var(--md-sys-color-outline-variant)]/70 px-3 py-2">
            <span className="inline-flex items-center gap-1.5 text-jj-11-5 font-semibold text-[var(--md-sys-color-on-surface)]">
              <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--md-sys-color-primary)]" aria-hidden="true" />
              <span>滑动条</span>
            </span>
            <span className="rounded-full bg-[var(--md-sys-color-surface-container-high)] px-1.5 py-0.5 text-jj-9-5 tabular-nums text-[var(--md-sys-color-on-surface-variant)]">
              {sliders.length}
            </span>
            <span className="flex-1" />
            <button
              type="button"
              data-testid="mb-graph-sliders-collapse"
              onClick={() => setOpen(false)}
              aria-expanded="true"
              title="收回图上滑动条"
              className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-jj-10 font-medium text-[var(--md-sys-color-primary)] transition-colors hover:bg-[var(--md-sys-color-primary-container)]"
            >
              <span>收回</span>
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          <div className="jj-graph-slider-list max-h-[min(42vh,320px)] space-y-2 overflow-y-auto p-2.5" data-testid="mb-graph-slider-list">
            {sliders.map((slider) => (
              <SliderControlCard
                key={slider.id}
                slider={slider}
                active={selectedId === slider.id}
                fullTrackHit
                testIds={{
                  row: 'mb-graph-slider-row',
                  value: 'mb-graph-slider-value',
                  input: 'mb-graph-slider-value-input',
                  edit: 'mb-graph-slider-edit',
                  range: 'mb-graph-slider-range',
                }}
                onSelect={onSelect}
                onPreview={onPreview ? (value) => onPreview(slider.id, value) : undefined}
                onPreviewEnd={onPreviewEnd ? () => onPreviewEnd(slider.id) : undefined}
                onCommit={(value) => onCommit(slider.id, value)}
                onDelete={onDelete}
                onEdit={onEdit}
              />
            ))}
          </div>
        </div>
      ) : (
        <button
          type="button"
          data-testid="mb-graph-sliders-expand"
          onClick={() => setOpen(true)}
          aria-expanded="false"
          title="展开图上滑动条"
          className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]/95 px-3 py-1.5 text-jj-11 font-medium text-[var(--md-sys-color-on-surface)] shadow-xl transition-colors hover:bg-[var(--md-sys-color-surface-container-high)]"
        >
          <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--md-sys-color-primary)]" aria-hidden="true" />
          <span>滑动条</span>
          <span className="rounded-full bg-[var(--md-sys-color-surface-container-high)] px-1.5 text-jj-9-5 tabular-nums">
            {sliders.length}
          </span>
          <ChevronUp className="h-3.5 w-3.5 text-[var(--md-sys-color-primary)]" aria-hidden="true" />
        </button>
      )}
    </div>
  );
};
