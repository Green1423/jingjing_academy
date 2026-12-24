import { useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { ArrowRight, Plus, Trash2, Workflow, X } from 'lucide-react';
import { FlowPreview } from './FlowPreview';
import { arrows, directions, flowSource, removeNode, type FlowDraft, type FlowNode, type FlowEdge } from '@/utils/diagram/flowEditing';
import { FLOWCHART_NODE_PRESETS, type FlowchartNodeKind } from '@/utils/flowchartCatalog';
import { FlowchartNodeIcon } from './FlowchartNodeIcon';


interface Props {
  initial: FlowDraft;
  onClose: () => void;
  onSave: (source: string) => void;
  inserting?: boolean;
  headerSlot?: React.ReactNode;
  preset?: React.ReactNode;
  insertNode?: (kind: FlowchartNodeKind) => void;
}

const options = (entries: Record<string, string>) =>
  Object.entries(entries).map(([id, label]) => <option key={id} value={id}>{label}</option>);

export function FlowBuilder({ initial, onClose, onSave, inserting, headerSlot, preset, insertNode }: Props) {
  const [draft, set] = useState(initial);
  const [zoom, setZoom] = useState(false);
  const [active, select] = useState(initial.nodes[0].id);
  const fields = useRef<HTMLDivElement>(null);
  const edges = useRef<HTMLDivElement>(null);
  const { nodes, direction } = draft;
  const focus = (id: string) => {
    select(id);
    requestAnimationFrame(() => {
      const input = fields.current?.querySelector<HTMLInputElement>('[data-active=true] input');
      input?.focus();
      input?.select();
    });
  };
  const editNode = (id: string, change: Partial<FlowNode>) =>
    set({ ...draft, nodes: nodes.map(n => n.id === id ? { ...n, ...change } : n) });
  const editEdge = (index: number, change: Partial<FlowEdge>) =>
    set({ ...draft, edges: draft.edges.map((e, i) => index === i ? { ...e, ...change } : e) });
  const add = (kind: FlowNode['kind'], text: string) => {
    let next = nodes.length + 1;
    const ids = new Set(nodes.map(n => n.id));
    while (ids.has('N' + next)) next++;
    const id = 'N' + next;
    set({ ...draft, nodes: [...nodes, { id, kind, text }] });
    focus(id);
  };
  const addEdge = (from = active, target?: string) => {
    const to = target ?? nodes[(nodes.findIndex(n => n.id === active) + 1) % nodes.length].id;
    set({ ...draft, edges: [...draft.edges, { from, to, label: '', arrow: '-->' }] });
    requestAnimationFrame(() => edges.current?.querySelector<HTMLSelectElement>(':scope > div:last-child select')?.focus());
  };
  const choices = nodes.map((n, i) => <option key={n.id} value={n.id}>{i + 1} · {n.text || n.id}</option>);
  const empty = nodes.some(node => !node.text.trim());
  const title = inserting ? '插入流程图' : '编辑流程图';
  return <Dialog.Root open onOpenChange={open => { if (!open) onClose(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-50 bg-[var(--md-sys-color-scrim)]/55" />
      <Dialog.Content data-slot="dialog-content" data-testid="flow-builder" className="flow-builder"
        onOpenAutoFocus={e => { e.preventDefault(); fields.current?.querySelector('input')?.focus(); }}>
        <header>
          <Dialog.Title className="flex items-center gap-2 text-sm font-semibold"><Workflow size={18} />{title}</Dialog.Title>
          <Dialog.Description className="sr-only">选择节点形状，编辑文字及连线，预览中点击节点可定位，拖到另一个节点可连线。</Dialog.Description>
          <select aria-label="布局方向" value={direction} onChange={e => set({ ...draft, direction: e.target.value as FlowDraft['direction'] })}>
            {options(directions)}
          </select>
          {headerSlot}
          <Dialog.Close aria-label="关闭流程图编辑器"><X size={16} /></Dialog.Close>
        </header>
        <div className="flow-workspace">
          <div className="flow-fields">
            <div className="flow-subhead"><b>{insertNode ? "在光标处插入节点" : "节点"}</b><span>{nodes.length}</span>{draft === initial && preset}</div>
            <div className="flow-shapes" role="group" aria-label="添加节点">
              {FLOWCHART_NODE_PRESETS.map(p => <button key={p.kind} type="button" title={p.hint}
                aria-label={'添加' + p.label} onClick={() => insertNode ? insertNode(p.kind) : add(p.kind, p.kind === 'process' ? '新步骤' : p.label)}>
                <FlowchartNodeIcon kind={p.kind} /><span>{p.label}</span>
              </button>)}
            </div>
            <div ref={fields} className="space-y-1">
              {nodes.map((node, index) => <div key={node.id} className="flow-node" data-active={node.id === active}
                onFocus={() => select(node.id)}>
                <span>{index + 1}</span>
                <select aria-label={'节点 ' + (index + 1) + ' 形状'} value={node.kind}
                  onChange={e => editNode(node.id, { kind: e.target.value as FlowNode['kind'] })}>
                  {FLOWCHART_NODE_PRESETS.map(p => <option key={p.kind} value={p.kind}>{p.label}</option>)}
                  <option value="rounded">圆角矩形</option>
                </select>
                <input value={node.text} aria-label={'节点 ' + (index + 1) + ' 文字'} aria-invalid={!node.text.trim()}
                  onChange={e => editNode(node.id, { text: e.target.value })} />
                <button type="button" aria-label={'删除节点 ' + (index + 1)} disabled={nodes.length === 1}
                  title="移除节点与关联连线" onClick={() => {
                    const next = removeNode(draft, node.id);
                    set(next);
                    select(next.nodes[Math.min(index, next.nodes.length - 1)].id);
                  }}><Trash2 size={14} /></button>
              </div>)}
            </div>
            <div className="flow-subhead mt-4">
              <b>连线</b><span>{draft.edges.length}</span>
              <button type="button" onClick={() => addEdge()}><Plus size={14} />添加连线</button>
            </div>
            <div ref={edges} className="space-y-2">
              {draft.edges.map((edge, i) => <div className="flow-edge" key={i}>
                <select aria-label={'连线 ' + (i + 1) + ' 起点'} value={edge.from}
                  onChange={e => editEdge(i, { from: e.target.value })}>{choices}</select>
                <ArrowRight size={14} />
                <select aria-label={'连线 ' + (i + 1) + ' 终点'} value={edge.to}
                  onChange={e => editEdge(i, { to: e.target.value })}>{choices}</select>
                <button type="button" aria-label={'删除连线 ' + (i + 1)}
                  onClick={() => set({ ...draft, edges: draft.edges.filter((_, j) => i !== j) })}><Trash2 size={14} /></button>
                <select aria-label={'连线 ' + (i + 1) + ' 样式'} value={edge.arrow}
                  onChange={e => editEdge(i, { arrow: e.target.value as FlowEdge['arrow'] })}>{options(arrows)}</select>
                <input placeholder="分支文字（可选）" aria-label={'连线 ' + (i + 1) + ' 文字'} value={edge.label}
                  onChange={e => editEdge(i, { label: e.target.value })} />
              </div>)}
            </div>
          </div>
          <div className="flow-preview" data-zoom={zoom}>
            <div className="flow-subhead">
              <b>实时预览</b><span>点按编辑，拖至另一节点连线</span>
              <button type="button" aria-pressed={zoom} onClick={() => setZoom(!zoom)}>
                {zoom ? '适应宽度' : '放大'}
              </button>
            </div>
            <FlowPreview draft={draft} focus={focus} connect={addEdge} />
            </div>
        </div>
        <footer>
          {empty && <span role="status">请补齐节点文字</span>}
          <Dialog.Close>取消</Dialog.Close>
          <button type="button" className="flow-save" disabled={empty} onClick={() => onSave(flowSource(draft))}>
            {inserting ? '插入流程图' : '保存流程图'}
          </button>
        </footer>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
