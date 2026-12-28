import { useMemo, useState, type ReactNode } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { ChartColumnBig, ChevronDown, Table2, Workflow } from 'lucide-react';
import { SafePopoverContent } from '@/components/ui/SafeMenuContent';
import { diagramTargets, readChart, replaceDiagram, type DiagramTarget } from '@/utils/diagram/diagramEditing';
import { readFlow } from '@/utils/diagram/flowEditing';
import { TableBuilder } from './TableBuilder';
import { parseTable, tableMarkdown } from '@/utils/diagram/tableEditing';
import { FlowBuilder } from './FlowBuilder';
import { ChartBuilderModal } from './ChartBuilderModal';

interface Props {
  markdown: string;
  onChange: (markdown: string, from: number) => void;
  children?: ReactNode;
  direct?: { slot: ReactNode; close: () => void };
  /** Tuck the diagram/table edit buttons into a single toolbar button + popover instead of a full extra bar. */
  compact?: boolean;
}

function targetIcon(kind: DiagramTarget['kind']) {
  return kind === 'chart' ? ChartColumnBig : kind === 'table' ? Table2 : Workflow;
}

function targetLabel(kind: DiagramTarget['kind']) {
  return kind === 'chart' ? '编辑图表' : kind === 'table' ? '编辑表格' : '编辑流程图';
}

/** A mixed document can contain multiple independent charts, including identical copies. */
export function DiagramEdits({ markdown, onChange, children, direct, compact = false }: Props) {
  const targets = useMemo(() => diagramTargets(markdown), [markdown]);
  const [selected, set] = useState<DiagramTarget>();
  const [menuOpen, setMenuOpen] = useState(false);
  const single = direct && targets.length === 1 && !markdown.slice(0, targets[0].blockStart).trim()
    && !markdown.slice(targets[0].blockEnd).trim() ? targets[0] : undefined;
  const current = single ?? (selected && targets.includes(selected) ? selected : undefined);
  const chart = useMemo(() => current?.kind === 'chart' ? readChart(current.body) : null, [current]);
  const flow = useMemo(() => current?.kind === 'flowchart' ? readFlow(current.body) : null, [current]);
  if (!targets.length) return children ?? null;
  const table = current?.kind === 'table' ? parseTable(current.body) : null;
  const close = single ? direct!.close : () => set(undefined);
  const save = (source: string) => {
    if (current) onChange(replaceDiagram(markdown, current, source), current.from);
    close();
  };
  const headerSlot = single && direct?.slot;
  const editor = chart ? <ChartBuilderModal open initialSpec={chart} headerSlot={headerSlot}
    onOpenChange={close} onInsert={spec => save(JSON.stringify(spec, null, 2))} />
    : flow ? <FlowBuilder initial={flow} headerSlot={headerSlot} onClose={close} onSave={save} />
    : table ? <TableBuilder initial={table} headerSlot={headerSlot} onClose={close} onSave={data => save(tableMarkdown(data))} />
    : null;
  if (direct) return single && editor ? editor : children;

  if (compact) {
    const firstKind = targets[0].kind;
    const uniformKind = targets.every((item) => item.kind === firstKind) ? firstKind : null;
    const TriggerIcon = uniformKind ? targetIcon(uniformKind) : Table2;
    const summaryLabel = uniformKind ? targetLabel(uniformKind) : '编辑图形';
    const showUnsupportedInPopover = Boolean(current && !editor);

    if (targets.length === 1 && !showUnsupportedInPopover) {
      return <>
        <button
          type="button"
          data-testid="diagram-edits-toggle"
          data-diagram-edits
          aria-haspopup="dialog"
          title={summaryLabel}
          onClick={() => set(targets[0])}
          className="inline-flex shrink-0 items-center gap-1 bg-[var(--md-sys-color-secondary-container)] px-2 text-jj-11 font-medium text-[var(--md-sys-color-on-secondary-container)] hover:opacity-90"
        >
          <TriggerIcon className="w-3.5 h-3.5 shrink-0" />
          <span>{summaryLabel}</span>
        </button>
        {editor}
      </>;
    }

    return <>
      <Popover.Root open={menuOpen || showUnsupportedInPopover} onOpenChange={(next) => {
        setMenuOpen(next);
        if (!next && showUnsupportedInPopover) set(undefined);
      }}>
        <Popover.Trigger asChild>
          <button
            type="button"
            data-testid="diagram-edits-toggle"
            aria-expanded={menuOpen || showUnsupportedInPopover}
            aria-haspopup="dialog"
            title={`${summaryLabel}（共 ${targets.length} 项）`}
            className="inline-flex shrink-0 items-center gap-1 bg-[var(--md-sys-color-secondary-container)] px-2 text-jj-11 font-medium text-[var(--md-sys-color-on-secondary-container)] hover:opacity-90"
          >
            <TriggerIcon className="w-3.5 h-3.5 shrink-0" />
            <span>{summaryLabel}</span>
            <span className="tabular-nums opacity-80">{targets.length}</span>
            <ChevronDown className={`w-3 h-3 opacity-75 transition-transform duration-150 ${menuOpen ? 'rotate-180' : ''}`} />
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <SafePopoverContent
            sideOffset={6}
            align="start"
            data-diagram-edits
            role="group"
            aria-label="编辑图形"
            className="z-[90] min-w-[11rem] rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-high)] p-1.5 shadow-lg jj-modal-pop"
          >
            <div className="flex max-h-60 flex-col gap-1 overflow-y-auto overscroll-contain">
              {targets.map((item, i) => {
                const Icon = targetIcon(item.kind);
                const name = targetLabel(item.kind);
                return (
                  <button
                    key={item.from}
                    type="button"
                    aria-haspopup="dialog"
                    onClick={() => {
                      set(item);
                      setMenuOpen(false);
                    }}
                    className="inline-flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-secondary-container)] hover:text-[var(--md-sys-color-on-secondary-container)]"
                  >
                    <Icon size={15} className="shrink-0" />
                    <span>{name}{targets.length > 1 ? ` ${i + 1}` : ''}</span>
                  </button>
                );
              })}
            </div>
            {showUnsupportedInPopover && (
              <p role="status" className="mt-1 px-2 py-1 text-xs text-[var(--md-sys-color-on-surface-variant)]">
                这张图含有暂不支持的格式，已保留原文。
              </p>
            )}
          </SafePopoverContent>
        </Popover.Portal>
      </Popover.Root>
      {editor}
    </>;
  }

  return <>
    <div className={'flex shrink-0 gap-1.5 ' + (children ? 'flex-wrap' : 'overflow-x-auto overscroll-x-contain px-3 py-1')}
      data-diagram-edits role="group" aria-label="编辑图形">
      {targets.map((item, i) => {
        const Icon = targetIcon(item.kind);
        const name = targetLabel(item.kind);
        return <button key={item.from} type="button" aria-haspopup="dialog"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[var(--md-sys-color-secondary-container)] px-3 py-2 text-xs font-medium text-[var(--md-sys-color-on-secondary-container)]"
          onClick={() => set(item)}>
          <Icon size={16} />{name}{targets.length > 1 ? ' ' + (i + 1) : ''}
        </button>;
      })}
    </div>
    {current && !editor && <p role="status" className="text-xs px-2">
      这张图含有暂不支持的格式，已保留原文。</p>}
    {children && <details className="min-w-0 space-y-2 text-xs">
      <summary className="cursor-pointer text-[var(--md-sys-color-on-surface-variant)]">原文与说明</summary>
      {children}
    </details>}
    {editor}
  </>;
}
