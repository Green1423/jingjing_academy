import { useMemo, useState, type ReactNode } from 'react';
import { ChartColumnBig, Workflow, Table2 } from 'lucide-react';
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
}

/** A mixed document can contain multiple independent charts, including identical copies. */
export function DiagramEdits({ markdown, onChange, children, direct }: Props) {
  const targets = useMemo(() => diagramTargets(markdown), [markdown]);
  const [selected, set] = useState<DiagramTarget>();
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
  return <>
    <div className={'flex shrink-0 gap-1.5 ' + (children ? 'flex-wrap' : 'overflow-x-auto overscroll-x-contain px-3 py-1')}
      data-diagram-edits role="group" aria-label="编辑图形">
      {targets.map((item, i) => {
        const Icon = item.kind === 'chart' ? ChartColumnBig : item.kind === 'table' ? Table2 : Workflow;
        const name = item.kind === 'chart' ? '编辑图表' : item.kind === 'table' ? '编辑表格' : '编辑流程图';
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
