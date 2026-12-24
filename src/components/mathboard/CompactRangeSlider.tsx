import React, { useRef, useState } from 'react';

/** Half the visible 12 CSS-px thumb plus only 5 px of finger tolerance. */
export const MATHBOARD_SLIDER_HIT_RADIUS = 11;
const TRACK_INSET = 6;

export interface CompactRangeSliderProps {
  id?: string;
  testId: string;
  sliderId?: string;
  ariaLabel: string;
  min: number;
  max: number;
  step: number;
  value: number;
  disabled?: boolean;
  /**
   * On-graph controls must be easy to grab on a tablet: accept the whole
   * track (a press away from the knob seeks to the finger, then follows it).
   * Side-panel rows keep the conservative 11px knob-only hit test.
   */
  fullTrackHit?: boolean;
  onFocus?: () => void;
  onChange: (next: number) => void;
  /** Pointer drag ended normally: commit the previewed value to the board. */
  onDragEnd?: (next: number) => void;
  /** Pointer stream was cancelled: restore the last committed value. */
  onDragCancel?: () => void;
  onBlur?: () => void;
}

/**
 * A compact parameter slider for touch screens. The visible knob stays 12 px,
 * but unlike a native range input its active touch zone is not the whole
 * track/large platform hit-slop: dragging starts only within 11 px of the knob
 * centre, then keeps the grab offset until release. The native range input
 * remains in the DOM (and keyboard-operable) for accessibility and tests.
 */
export const CompactRangeSlider: React.FC<CompactRangeSliderProps> = ({
  id, testId, sliderId, ariaLabel, min, max, step, value, disabled = false, fullTrackHit = false,
  onFocus, onChange, onDragEnd, onDragCancel, onBlur,
}) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dragRef = useRef<{ pointerId: number; grabOffset: number; last: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const span = Number.isFinite(max - min) && max > min ? max - min : 0;
  const safeStep = Number.isFinite(step) && step > 0 ? step : 0.1;
  const clamped = Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : min;
  const ratio = span > 0 ? Math.max(0, Math.min(1, (clamped - min) / span)) : 0;

  const trackMetrics = () => {
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect) return null;
    return { left: rect.left + TRACK_INSET, width: Math.max(1, rect.width - TRACK_INSET * 2) };
  };

  const emitForClientX = (clientX: number) => {
    const drag = dragRef.current;
    const metrics = trackMetrics();
    if (!drag || !metrics || span <= 0) return;
    const ratioAtPointer = Math.max(0, Math.min(1, (clientX - metrics.left - drag.grabOffset) / metrics.width));
    const raw = min + ratioAtPointer * span;
    const snapped = min + Math.round((raw - min) / safeStep) * safeStep;
    let next = Math.max(min, Math.min(max, Number(snapped.toPrecision(12))));
    if (Object.is(next, -0)) next = 0;
    if (!Number.isFinite(next) || Math.abs(next - drag.last) < 1e-12) return;
    drag.last = next;
    onChange(next);
  };

  const finishDrag = (event: React.PointerEvent<HTMLDivElement>, commit = false, cancelled = false) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    try { event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* already released */ }
    if (commit) onDragEnd?.(drag.last);
    else if (cancelled) onDragCancel?.();
  };

  return (
    <div
      ref={rootRef}
      data-mb-slider-hit-radius={MATHBOARD_SLIDER_HIT_RADIUS}
      className={`relative ${fullTrackHit ? 'h-8' : 'h-6'} w-full touch-none select-none ${disabled || span <= 0 ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}
      onContextMenu={(event) => {
        // Android can synthesize contextmenu during a slow drag. Only an idle
        // mouse/keyboard invocation should reach the slider's own menu.
        if (!dragRef.current && (event.nativeEvent as PointerEvent).pointerType !== 'touch') return;
        event.preventDefault();
        event.stopPropagation();
      }}
      onPointerDown={(event) => {
        if (disabled || span <= 0 || dragRef.current || event.button !== 0) return;
        const metrics = trackMetrics();
        if (!metrics) return;
        const x = event.clientX - metrics.left;
        const thumbX = ratio * metrics.width;
        const onKnob = Math.abs(x - thumbX) <= MATHBOARD_SLIDER_HIT_RADIUS;
        // Sidebar rows retain the strict knob-only hit test. The on-graph dock
        // opts into the full track; a press away from the knob first seeks
        // there (zero grab offset) so the value previews immediately.
        if (!fullTrackHit && !onKnob) return;
        event.preventDefault();
        dragRef.current = {
          pointerId: event.pointerId,
          grabOffset: onKnob ? x - thumbX : 0,
          last: clamped,
        };
        setDragging(true);
        try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* optional */ }
        if (fullTrackHit && !onKnob) emitForClientX(event.clientX);
        inputRef.current?.focus({ preventScroll: true });
        onFocus?.();
      }}
      onPointerMove={(event) => {
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== event.pointerId) return;
        event.preventDefault();
        emitForClientX(event.clientX);
      }}
      onPointerUp={(event) => {
        if (dragRef.current?.pointerId === event.pointerId) emitForClientX(event.clientX);
        finishDrag(event, true);
      }}
      onPointerCancel={(event) => finishDrag(event, false, true)}
      onLostPointerCapture={(event) => finishDrag(event, false, true)}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-[var(--md-sys-color-surface-container-highest)]"
      >
        <div
          className="h-full rounded-full bg-[var(--md-sys-color-primary)]"
          style={{ width: `${ratio * 100}%` }}
        />
      </div>
      <div
        aria-hidden="true"
        data-mb-range-thumb=""
        className={`pointer-events-none absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--md-sys-color-primary)] shadow-sm transition-shadow ${
          dragging ? 'ring-2 ring-[var(--md-sys-color-primary)]/35' : ''
        }`}
        style={{ left: `calc(${TRACK_INSET}px + (100% - ${TRACK_INSET * 2}px) * ${ratio})` }}
      />
      <input
        ref={inputRef}
        id={id}
        type="range"
        data-testid={testId}
        data-slider-id={sliderId}
        aria-label={ariaLabel}
        min={min}
        max={max}
        step={safeStep}
        value={clamped}
        disabled={disabled || span <= 0}
        onFocus={onFocus}
        onBlur={onBlur}
        onChange={(event) => {
          const next = Number(event.target.value);
          if (Number.isFinite(next)) onChange(next);
        }}
        className="sr-only"
      />
    </div>
  );
};
