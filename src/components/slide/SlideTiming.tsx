export function SlideTiming({ title, value, onChange, pixels = false }: {
  title: string; value: number; onChange: (n: number) => void; pixels?: boolean;
}) {
  const scale = pixels ? 1 : 1000;
  return <label className="min-w-0">{title}
    <input className="mt-1 block h-8 min-w-0 w-full rounded-lg bg-[var(--md-sys-color-surface-container)] px-2 text-xs text-[var(--md-sys-color-on-surface)] border border-[var(--md-sys-color-outline-variant)]" type="number" min={pixels ? undefined : 0} step={pixels ? 10 : 0.05}
      key={value} defaultValue={value / scale}
      onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      onBlur={e => {
        const n = e.currentTarget.valueAsNumber;
        if (!Number.isFinite(n) || (!pixels && (n < 0 || n * scale > 2147483647))) {
          e.currentTarget.value = String(value / scale);
        } else if (Math.round(n * scale) !== value) onChange(Math.round(n * scale));
      }} />
  </label>;
}
