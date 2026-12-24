import type { RefObject } from 'react';
import { fonts, setTypography, type Typography } from '@/utils/markdownTypography';

export function MarkdownTypographyTools({ input, apply, disabled }: {
  input: RefObject<HTMLTextAreaElement | null>;
  apply: (result: ReturnType<typeof setTypography>, input: HTMLTextAreaElement) => void;
  disabled?: boolean;
}) {
  function update(patch: Typography | null) {
    const el = input.current;
    if (el) apply(setTypography(el.value, { start: el.selectionStart, end: el.selectionEnd }, patch), el);
  }
  return <div className="inline-flex items-center gap-1 shrink-0 text-xs">
    <select className="rounded-lg p-1 bg-[var(--md-sys-color-surface-container)]" value="" aria-label="字体"
      disabled={disabled} onChange={e => update(e.target.value === 'clear' ? null : {font: e.target.value as keyof typeof fonts})}>
      <option value="" disabled>字体</option>
      {Object.entries(fonts).map(([id, [label]]) => <option key={id} value={id}>{label}</option>)}
      <option value="clear">清除字体和字号</option>
    </select>
    <select className="rounded-lg p-1 bg-[var(--md-sys-color-surface-container)]" value="" aria-label="字号"
      disabled={disabled} onChange={e => update({size: Number(e.target.value)})}>
      <option value="" disabled>字号</option>
      {[10,12,14,16,18,20,22,24,28,32,36,40,48,56,64,72,96].map(n => <option value={n} key={n}>{n}</option>)}
    </select>
  </div>;
}
