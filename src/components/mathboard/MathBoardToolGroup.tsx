import type { ComponentType } from 'react';

export interface BoardToolButton {
  label: string;
  icon: ComponentType<{ className?: string }>;
  hint?: string;
  testId?: string;
  tool?: string;
  construct?: string;
  active?: boolean;
  disabled?: boolean;
  run: () => void;
}

export function MathBoardToolGroup({ id, title, tools }: { id: string; title: string; tools: BoardToolButton[] }) {
  return (
    <section data-mb-side-group={id} aria-label={title}>
      <h3 className="mb-1.5 px-0.5 text-jj-12 font-semibold text-[var(--md-sys-color-on-surface-variant)]">{title}</h3>
      <div className="flex flex-wrap gap-1.5" data-testid={'mb-group-' + id}>
        {tools.map(({ icon: Icon, ...item }) => (
          <button
            key={item.label} type="button" data-testid={item.testId}
            data-mb-tool={item.tool} data-mb-construct={item.construct}
            aria-pressed={item.active} title={item.hint ?? item.label}
            onClick={item.run} disabled={item.disabled}
            className={`flex min-h-[3.5rem] min-w-[3.4rem] sm:min-w-[3.8rem] max-w-full flex-col items-center justify-center gap-1 rounded-xl border px-1.5 sm:px-2 text-jj-11-5 font-medium disabled:opacity-40 ${item.active
              ? 'border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
              : 'border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)]'}`}
          >
            <Icon className="size-5 text-[var(--md-sys-color-primary)]" />
            <span>{item.label}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
