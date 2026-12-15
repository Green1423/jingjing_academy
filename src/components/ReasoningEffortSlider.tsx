import React from 'react';
import * as Slider from '@radix-ui/react-slider';
import type { ModelDescriptor, ReasoningEffort } from '@/types/models';

export const CANONICAL_EFFORT_ORDER: ReasoningEffort[] = [
  'off',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
];

export const EFFORT_SHORT_LABELS: Record<ReasoningEffort, string> = {
  off: 'Off',
  minimal: 'Min',
  low: 'Low',
  medium: 'Med',
  high: 'High',
  xhigh: 'XHigh',
  max: 'Max',
};

export const EFFORT_FULL_LABELS: Record<ReasoningEffort, string> = {
  off: 'Off',
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'XHigh',
  max: 'Max',
};

export function getModelSupportedEfforts(model: ModelDescriptor | undefined): ReasoningEffort[] {
  if (model?.supportedEfforts && model.supportedEfforts.length > 0) {
    const uniq = new Set<ReasoningEffort>(model.supportedEfforts);
    const ordered = CANONICAL_EFFORT_ORDER.filter((ef) => uniq.has(ef));
    if (ordered.length > 0) return ordered;
  }
  if (model && !model.supportsReasoning) {
    return ['off'];
  }
  return ['off', 'low', 'high', 'max'];
}

export function resolveEffortForModel(
  model: ModelDescriptor | undefined,
  preferred: ReasoningEffort,
): ReasoningEffort {
  const supported = getModelSupportedEfforts(model);
  if (supported.includes(preferred)) return preferred;
  if (model?.defaultEffort && supported.includes(model.defaultEffort)) {
    return model.defaultEffort;
  }
  const targetRank = CANONICAL_EFFORT_ORDER.indexOf(preferred);
  let best = supported[supported.length - 1] ?? 'off';
  let bestDist = Infinity;
  for (const cand of supported) {
    const dist = Math.abs(CANONICAL_EFFORT_ORDER.indexOf(cand) - targetRank);
    if (dist < bestDist) {
      bestDist = dist;
      best = cand;
    }
  }
  return best;
}

export function formatContextWindow(tokens?: number | null): string {
  if (!tokens || tokens <= 0) return '';
  if (tokens >= 1_000_000) {
    const m = tokens / 1_000_000;
    return `${Number.isInteger(m) ? m : m.toFixed(1)}M`;
  }
  if (tokens >= 1_000) {
    return `${Math.round(tokens / 1_000)}K`;
  }
  return String(tokens);
}

interface ReasoningEffortSliderProps {
  value: ReasoningEffort;
  onChange: (next: ReasoningEffort) => void;
  supportedEfforts?: ReasoningEffort[];
  fromApi?: boolean;
  label?: string;
}

/**
 * Dynamic discrete slider bar for Reasoning Effort.
 * Adapts its stops directly to the `supportedEfforts` discovered from the Provider's API
 * (e.g. Off/Low/High/Max, Off/Low/Medium/High, Off/Minimal/Low/Medium/High/XHigh/Max, or Off-only).
 */
export const ReasoningEffortSlider: React.FC<ReasoningEffortSliderProps> = ({
  value,
  onChange,
  supportedEfforts,
  fromApi,
  label = '推理等级',
}) => {
  const stops: ReasoningEffort[] = React.useMemo(() => {
    if (supportedEfforts && supportedEfforts.length > 0) {
      const uniq = new Set<ReasoningEffort>(supportedEfforts);
      const ordered = CANONICAL_EFFORT_ORDER.filter((ef) => uniq.has(ef));
      if (ordered.length > 0) return ordered;
    }
    return ['off', 'low', 'high', 'max'];
  }, [supportedEfforts]);

  if (stops.length <= 1) {
    const only = stops[0] ?? 'off';
    return (
      <div className="space-y-1.5 select-none">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-[var(--md-sys-color-on-surface)]">{label}</span>
          <span className="text-xs font-mono font-semibold text-[var(--md-sys-color-on-surface-variant)]">
            {EFFORT_FULL_LABELS[only]}
          </span>
        </div>
        <div className="px-3 py-2 rounded-xl text-[11px] bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)] border border-[var(--md-sys-color-outline-variant)]/60">
          {only === 'off'
            ? '当前模型不支持调节深度思考强度'
            : `当前模型固定使用 ${EFFORT_FULL_LABELS[only]} 推理等级`}
        </div>
      </div>
    );
  }

  const rawIdx = stops.indexOf(value);
  const index = rawIdx >= 0 ? rawIdx : stops.length - 1;
  const current = stops[index] ?? stops[0];

  return (
    <div className="space-y-2.5 select-none">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-xs font-medium text-[var(--md-sys-color-on-surface)] truncate">
            {label}
          </span>
          {fromApi && (
            <span
              className="px-1.5 py-0.5 rounded-md text-[9.5px] font-mono bg-[var(--md-sys-color-primary-container)]/60 text-[var(--md-sys-color-on-primary-container)] shrink-0"
              title="思考强度档位由 Provider API 动态获取"
            >
              API
            </span>
          )}
        </div>
        <span className="text-xs font-mono font-semibold text-[var(--md-sys-color-on-surface)] shrink-0">
          {EFFORT_FULL_LABELS[current]}
        </span>
      </div>

      <Slider.Root
        min={0}
        max={stops.length - 1}
        step={1}
        value={[index]}
        onValueChange={([nextIdx]) => {
          const stop = stops[nextIdx];
          if (stop && stop !== value) {
            onChange(stop);
          }
        }}
        className="relative flex items-center w-full h-7 touch-none cursor-pointer"
        aria-label={label}
      >
        <Slider.Track className="relative h-7 w-full rounded-full bg-[var(--md-sys-color-surface-container-highest)] border border-[var(--md-sys-color-outline-variant)] overflow-hidden">
          <Slider.Range className="absolute h-full rounded-full bg-[var(--md-sys-color-primary)]/85 transition-all duration-150" />

          {/* Dynamic vertical stop ticks matching model's supported efforts */}
          <div className="pointer-events-none absolute inset-0 px-3 flex items-center justify-between">
            {stops.map((s, i) => (
              <span
                key={s}
                className={`w-0.5 h-2.5 rounded-full transition-colors ${
                  i <= index
                    ? 'bg-[var(--md-sys-color-on-primary)]/45'
                    : 'bg-[var(--md-sys-color-on-surface-variant)]/35'
                }`}
              />
            ))}
          </div>
        </Slider.Track>

        <Slider.Thumb className="block w-6 h-6 rounded-full bg-[var(--md-sys-color-surface)] border-2 border-[var(--md-sys-color-primary)] shadow-md outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]/60 transition-transform hover:scale-105" />
      </Slider.Root>

      <div
        className="grid gap-0.5"
        style={{ gridTemplateColumns: `repeat(${stops.length}, minmax(0, 1fr))` }}
      >
        {stops.map((s) => {
          const active = s === current;
          return (
            <button
              key={s}
              type="button"
              title={EFFORT_FULL_LABELS[s]}
              onClick={() => onChange(s)}
              className={`py-0.5 rounded-lg text-[10.5px] font-mono truncate transition-colors ${
                active
                  ? 'text-[var(--md-sys-color-primary)] font-semibold'
                  : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
              }`}
            >
              {stops.length > 5 ? EFFORT_SHORT_LABELS[s] : EFFORT_FULL_LABELS[s]}
            </button>
          );
        })}
      </div>
    </div>
  );
};
