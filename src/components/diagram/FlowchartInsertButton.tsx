import { useMemo, useState } from 'react';
import { Workflow } from 'lucide-react';
import { FLOWCHART_NODE_PRESETS, type FlowchartNodeKind } from '@/utils/flowchartCatalog';
import { readFlow } from '@/utils/diagram/flowEditing';
import { FlowBuilder } from './FlowBuilder';

export type InsertFlowchart = (kind: FlowchartNodeKind, markdown: string) => void;

export function FlowchartInsertButton({ onInsert, tryInsertNode, label }: {
  onInsert: InsertFlowchart;
  tryInsertNode?: (kind?: FlowchartNodeKind) => boolean;
  label?: string;
}) {
  const [kind, choose] = useState<FlowchartNodeKind>();
  const initial = useMemo(() => kind && readFlow(FLOWCHART_NODE_PRESETS.find(p => p.kind === kind)!.snippet), [kind]);
  const close = () => choose(undefined);
  return <>
    <button type="button" title="插入流程图 / 流程图节点" aria-label="插入流程图 / 流程图节点"
      aria-haspopup="dialog" onClick={() => choose('process')}
      className="p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]">
      <Workflow className="w-3.5 h-3.5" />{label && <span>{label}</span>}
    </button>
    {kind && initial && <FlowBuilder key={kind} initial={initial} inserting onClose={close}
      preset={<select aria-label="流程图示例" value={kind} onChange={e => choose(e.target.value as FlowchartNodeKind)}>
        {FLOWCHART_NODE_PRESETS.map(p => <option key={p.kind} value={p.kind}>{p.label}</option>)}
      </select>}
      insertNode={tryInsertNode?.() ? node => { if (tryInsertNode(node)) close(); } : undefined}
      onSave={source => {
        onInsert(kind, '```flowchart\n' + source + '\n```');
        close();
      }} />}
  </>;
}
