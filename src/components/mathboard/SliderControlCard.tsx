import React, { useEffect, useRef, useState } from 'react';
import { SliderContextMenu } from './SliderContextMenu';
import { CompactRangeSlider } from './CompactRangeSlider';

export interface SliderControlModel {
  id: string;
  name: string;
  min: number;
  max: number;
  step: number;
  value: number;
  hidden?: boolean;
}

export interface SliderControlTestIds {
  row: string;
  value: string;
  input: string;
  edit?: string;
  range: string;
}

interface SliderControlCardProps {
  slider: SliderControlModel;
  active: boolean;
  testIds: SliderControlTestIds;
  /** On-graph rows: allow pressing anywhere on the track and seeking to it. */
  fullTrackHit?: boolean;
  onSelect: (id: string) => void;
  /** Transient graph-only value while the range input is being operated. */
  onPreview?: (value: number) => void;
  onPreviewEnd?: () => void;
  onCommit: (value: number) => void;
  onDelete: (id: string) => void;
  onEdit?: (id: string) => void;
}

export const formatSliderNumber = (value: number) => {
  if (!Number.isFinite(value)) return '—';
  return String(Number(value.toFixed(6)));
};

/** Snap a typed or dragged value to the slider's declared range and step. */
export const normalizeSliderValue = (
  raw: number,
  minValue: number,
  maxValue: number,
  stepValue: number,
): number => {
  const min = Number.isFinite(minValue) ? minValue : 0;
  const max = Number.isFinite(maxValue) ? maxValue : 1;
  const step = Number.isFinite(stepValue) && stepValue > 0 ? stepValue : 0.1;
  if (!Number.isFinite(raw) || max <= min) return min;
  const clamped = Math.max(min, Math.min(max, raw));
  const snapped = min + Math.round((clamped - min) / step) * step;
  let value = Math.max(min, Math.min(max, Number(snapped.toPrecision(12))));
  if (Object.is(value, -0)) value = 0;
  return value;
};

/**
 * One parameter slider with a transient preview boundary. Dragging updates
 * both this row's thumb/text and (through onPreview) the math geometry live,
 * while the persisted spec/undo stack changes once on pointer release, Enter,
 * or blur. The sidebar keeps its historical accessible <output> test ids while
 * the visible compact pill is a real numeric input.
 */
export const SliderControlCard: React.FC<SliderControlCardProps> = ({
  slider,
  active,
  testIds,
  fullTrackHit = false,
  onSelect,
  onPreview,
  onPreviewEnd,
  onCommit,
  onDelete,
  onEdit,
}) => {
  const min = Number.isFinite(slider.min) ? slider.min : 0;
  const max = Number.isFinite(slider.max) ? slider.max : 1;
  const step = Number.isFinite(slider.step) && slider.step > 0 ? slider.step : 0.1;
  const committed = normalizeSliderValue(slider.value, min, max, step);
  const [draft, setDraft] = useState(committed);
  const [draftText, setDraftText] = useState(formatSliderNumber(committed));
  const draftRef = useRef(committed);
  const textRef = useRef(formatSliderNumber(committed));
  const committedRef = useRef(committed);
  const previewingRef = useRef(false);
  const previewEndRef = useRef(onPreviewEnd);
  previewEndRef.current = onPreviewEnd;

  useEffect(() => {
    if (previewingRef.current) {
      previewingRef.current = false;
      previewEndRef.current?.();
    }
    committedRef.current = committed;
    draftRef.current = committed;
    const formatted = formatSliderNumber(committed);
    textRef.current = formatted;
    setDraft(committed);
    setDraftText(formatted);
  }, [committed]);

  useEffect(() => () => {
    if (previewingRef.current) {
      previewingRef.current = false;
      previewEndRef.current?.();
    }
  }, []);

  const showPreview = (next: number) => {
    draftRef.current = next;
    setDraft(next);
    const formatted = formatSliderNumber(next);
    textRef.current = formatted;
    setDraftText(formatted);
  };

  /** Live geometry preview while the range control is grabbed (no undo entry). */
  const previewValue = (next: number) => {
    previewingRef.current = true;
    showPreview(next);
    onPreview?.(next);
  };

  const cancelPreview = () => {
    if (!previewingRef.current) return;
    previewingRef.current = false;
    onPreviewEnd?.();
    showPreview(committedRef.current);
  };

  const commitValue = (next: number) => {
    const wasPreviewing = previewingRef.current;
    previewingRef.current = false;
    const normalized = normalizeSliderValue(next, min, max, step);
    draftRef.current = normalized;
    setDraft(normalized);
    const formatted = formatSliderNumber(normalized);
    textRef.current = formatted;
    setDraftText(formatted);
    if (Math.abs(normalized - committedRef.current) < 1e-9) {
      if (wasPreviewing) onPreviewEnd?.();
      return;
    }
    committedRef.current = normalized;
    onCommit(normalized);
    if (wasPreviewing) onPreviewEnd?.();
  };

  const commitText = () => {
    const raw = textRef.current.trim().replace(',', '.');
    const parsed = raw === '' ? Number.NaN : Number(raw);
    if (!Number.isFinite(parsed)) {
      showPreview(committedRef.current);
      return;
    }
    commitValue(parsed);
  };

  const resetText = () => showPreview(committedRef.current);

  return (
    <SliderContextMenu
      name={slider.name}
      onDelete={() => onDelete(slider.id)}
      data-testid={testIds.row}
      data-slider-id={slider.id}
      data-slider-name={slider.name}
      data-slider-draft={formatSliderNumber(draft)}
      className={`space-y-2 rounded-2xl border p-3 transition-colors ${
        active
          ? 'border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary-container)]/25'
          : 'border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)]'
      } ${slider.hidden ? 'opacity-55' : ''}`}
    >
      <div className="flex min-w-0 items-center gap-1.5">
        <span className="min-w-0 flex-1 truncate font-mono text-jj-12-5 font-semibold">
          {slider.name}
        </span>
        <output
          data-testid={testIds.value}
          htmlFor={`${testIds.range}-${slider.id}`}
          className="sr-only"
        >
          {formatSliderNumber(committed)}
        </output>
        <input
          type="text"
          inputMode="decimal"
          data-testid={testIds.input}
          aria-label={`${slider.name} 的当前值`}
          title={`输入 ${slider.name} 的当前值；Enter 或失焦后更新画板`}
          value={draftText}
          onFocus={() => onSelect(slider.id)}
          onChange={(event) => {
            const raw = event.target.value;
            textRef.current = raw;
            setDraftText(raw);
            const parsed = raw.trim() === '' ? Number.NaN : Number(raw.trim().replace(',', '.'));
            if (Number.isFinite(parsed)) {
              const preview = Math.max(min, Math.min(max, parsed));
              draftRef.current = preview;
              setDraft(preview);
            }
          }}
          onBlur={commitText}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
            if (event.key === 'Enter') {
              event.preventDefault();
              commitText();
              event.currentTarget.blur();
            } else if (event.key === 'Escape') {
              event.preventDefault();
              resetText();
              event.currentTarget.blur();
            }
          }}
          className="w-[76px] rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-high)] px-2 py-0.5 text-right font-mono text-jj-11 tabular-nums text-[var(--md-sys-color-primary)] outline-none focus:border-[var(--md-sys-color-primary)]"
        />
        {onEdit && (
          <button
            type="button"
            data-testid={testIds.edit}
            onClick={() => onEdit(slider.id)}
            className="rounded-full px-1.5 py-0.5 text-jj-10-5 font-medium text-[var(--md-sys-color-primary)] hover:bg-[var(--md-sys-color-surface-container-high)]"
            title={`编辑 ${slider.name} 的范围、步长与位置`}
          >
            属性
          </button>
        )}
      </div>
      <CompactRangeSlider
        id={`${testIds.range}-${slider.id}`}
        testId={testIds.range}
        sliderId={slider.id}
        ariaLabel={`调整滑动条 ${slider.name}`}
        min={min}
        max={max}
        step={step}
        value={draft}
        disabled={max <= min}
        fullTrackHit={fullTrackHit}
        onFocus={() => onSelect(slider.id)}
        onChange={previewValue}
        onDragEnd={(next) => commitValue(next)}
        onDragCancel={cancelPreview}
        onBlur={commitText}
      />
      <div className="flex items-center justify-between font-mono text-jj-9-5 text-[var(--md-sys-color-on-surface-variant)]">
        <span>{formatSliderNumber(min)}</span>
        <span>步长 {formatSliderNumber(step)}</span>
        <span>{formatSliderNumber(max)}</span>
      </div>
    </SliderContextMenu>
  );
};
