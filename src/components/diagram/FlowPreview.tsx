import { useRef } from 'react';
import { MarkdownNotePreview } from '../MarkdownNotePreview';
import { flowSource, type FlowDraft } from '@/utils/diagram/flowEditing';
import { useDiagramPreview } from './useDiagramPreview';

function nodeId(el: Element | null) {
  return el?.closest('g.node')?.id.match(/(?:^|-)flowchart-(.+)-\d+$/)?.[1];
}

export function FlowPreview({ draft, focus, connect }: {
  draft: FlowDraft;
  focus: (id: string) => void;
  connect: (from: string, to: string) => void;
}) {
  const preview = useDiagramPreview(draft);
  const line = useRef<SVGLineElement>(null);
  const drag = useRef<{ id: number; from: string; x: number; y: number } | null>(null);
  const valid = (id?: string): id is string => !!id && draft.nodes.some(node => node.id === id);
  const clear = (id: number) => {
    if (drag.current?.id !== id) return;
    drag.current = null;
    if (line.current) line.current.style.display = 'none';
  };
  return <div className="relative select-none"
    onPointerDown={e => {
      const from = nodeId(e.target as Element);
      if (drag.current || e.button !== 0 || !valid(from)) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { id: e.pointerId, from, x: e.clientX, y: e.clientY };
    }}
    onPointerMove={e => {
      const start = drag.current, path = line.current;
      if (!start || start.id !== e.pointerId || !path) return;
      const rect = e.currentTarget.getBoundingClientRect();
      path.setAttribute('x1', String(start.x - rect.left));
      path.setAttribute('y1', String(start.y - rect.top));
      path.setAttribute('x2', String(e.clientX - rect.left));
      path.setAttribute('y2', String(e.clientY - rect.top));
      path.style.display = '';
    }}
    onPointerCancel={e => clear(e.pointerId)} onLostPointerCapture={e => { if (e.target === e.currentTarget) clear(e.pointerId); }}
    onPointerUp={e => {
      const start = drag.current;
      if (!start || start.id !== e.pointerId) return;
      clear(e.pointerId);
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const to = nodeId(el);
      if (!e.currentTarget.contains(el) || !valid(to) || !valid(start.from)) return;
      if (to !== start.from) connect(start.from, to);
      else if (Math.hypot(start.x - e.clientX, start.y - e.clientY) < 6) focus(to);
    }}>
    <MarkdownNotePreview content={'```flowchart\n' + flowSource(preview) + '\n```'} />
    <svg aria-hidden="true" className="absolute inset-0 size-full pointer-events-none">
      <line ref={line} stroke="var(--md-sys-color-primary)" strokeWidth="3" strokeDasharray="6 4" />
    </svg>
  </div>;
}
