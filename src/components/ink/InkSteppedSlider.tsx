import type { FC } from 'react';

interface InkSteppedSliderProps {
  values: number[];
  current: number;
  unit: string;
  onPick: (v: number) => void;
}

export const InkSteppedSlider: FC<InkSteppedSliderProps> = ({ values, current, unit, onPick }) => (
  <div className="space-y-1.5">
    <div className="flex items-center justify-between text-jj-11">
      <span className="text-[var(--md-sys-color-on-surface-variant)]">粗细</span>
      <span className="font-mono font-medium">{current} {unit}</span>
    </div>
    <div className="flex items-center justify-between gap-1 px-2 py-1.5 rounded-full bg-[var(--md-sys-color-surface-container)]">
      {values.map((v) => {
        const active = v <= current;
        const isCur = Math.abs(v - current) < 0.01;
        return (
          <button
            key={v}
            aria-pressed={isCur}
            type="button"
            onClick={() => onPick(v)}
            className={`w-4 h-4 rounded-full flex items-center justify-center transition-transform ${
              isCur ? 'scale-125 bg-[var(--md-sys-color-tertiary)] ring-2 ring-jj-paper' : active ? 'bg-[var(--md-sys-color-tertiary)]/75' : 'bg-[var(--md-sys-color-surface-container-lowest)]/20'
            }`}
            title={`${v} ${unit}`}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--md-sys-color-surface-container-lowest)]/90" />
          </button>
        );
      })}
    </div>
  </div>
);
