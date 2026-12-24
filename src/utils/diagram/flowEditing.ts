import { nodeDefinition, type FlowchartNodeKind } from '../flowchartCatalog.ts';

export const directions = { TD: '从上到下', LR: '从左到右', BT: '从下到上', RL: '从右到左' };
export const arrows = { '-->': '箭头', '---': '直线', '-.->': '虚线箭头', '==>': '粗箭头', '<-->': '双向' };
export interface FlowNode { id: string; kind: FlowchartNodeKind | 'rounded'; text: string }
export interface FlowEdge { from: string; to: string; label: string; arrow: keyof typeof arrows }
export interface FlowDraft {
  direction: keyof typeof directions;
  nodes: FlowNode[];
  edges: FlowEdge[];
  comments: string[];
}

const shapes: [string, string, FlowNode['kind']][] = [
  ['([', '])', 'start-end'], ['[[', ']]', 'subprocess'], ['[/', '/]', 'input-output'],
  ['((', '))', 'connector'], ['[', ']', 'process'], ['{', '}', 'decision'], ['(', ')', 'rounded'],
];
const encode = (value: string) => value.replace(/[#"<>&|`]/g, ch => '#' + ch.charCodeAt(0) + ';');
const decode = (value: string) => value.trim().replace(/^"([\s\S]*)"$/, '$1')
  .replace(/#(quot|35|34|60|62|38|124|96);/g, (_, code) => code === 'quot' ? '"' : String.fromCharCode(Number(code)));

export function flowSource(draft: FlowDraft) {
  const nodes = draft.nodes.map(n => {
    const label = '"' + encode(n.text.trim() || n.id) + '"';
    return n.kind === 'rounded' ? n.id + '(' + label + ')' : nodeDefinition(n.kind, n.id, label);
  });
  const edges = draft.edges.map(e => e.from + ' ' + e.arrow +
    (e.label.trim() ? '|"' + encode(e.label.trim()) + '"|' : '') + ' ' + e.to);
  return [...draft.comments, 'flowchart ' + draft.direction, ...[...nodes, ...edges].map(line => '    ' + line)].join('\n');
}

/** Parse the catalog and ordinary Mermaid chains. Reject unsupported directives as a whole, never drop lines. */
export function readFlow(source: string): FlowDraft | null {
  const comments: string[] = [];
  const lines = source.split(/\r?\n/).map(s => s.trim()).filter(line => {
    if (line.startsWith('%%')) comments.push(line);
    return line && !line.startsWith('%%');
  });
  const header = lines.shift()?.match(/^(?:graph|flowchart)\s+(TD|TB|LR|BT|RL)\s*;?\s*(.*)$/i);
  if (!header) return null;
  const direction = header[1].toUpperCase().replace('TB', 'TD') as FlowDraft['direction'];
  if (header[2]) lines.unshift(header[2]);
  const nodes = new Map<string, FlowNode>();
  const edges: FlowEdge[] = [];
  for (let line of lines) {
    if (/^(?:subgraph|end|classDef|class|style|linkStyle|click|direction)\b/i.test(line)) return null;
    let pending: Omit<FlowEdge, 'to'> | undefined;
    while (line) {
      const id = line.match(/^[\p{L}\d_]+(?:-[\p{L}\d_]+)*/u)?.[0];
      if (!id) return null;
      line = line.slice(id.length).trimStart();
      const shape = shapes.find(([open]) => line.startsWith(open));
      if (shape) {
        const [open, close, kind] = shape;
        const text = line.slice(open.length);
        const end = text.startsWith('"') ? text.indexOf('"' + close, 1) : text.indexOf(close);
        if (end < 0) return null;
        const size = end + Number(text.startsWith('"'));
        const raw = text.slice(0, size);
        if (!raw.startsWith('"') && ('({[\\'.includes(raw.charAt(0)) || raw.includes(':::'))) return null;
        nodes.set(id, { id, kind, text: decode(raw) });
        line = text.slice(size + close.length).trimStart();
      } else if (!nodes.has(id)) nodes.set(id, { id, kind: 'process', text: id });
      if (pending) edges.push({ ...pending, to: id });
      pending = undefined;
      if (!line) break;
      if (line.startsWith(';')) {
        line = line.slice(1).trimStart();
        continue;
      }
      const arrow = line.match(/^(-->|---|-\.->|==>|<-->)(?:\s*\|([^|]*)\|)?/) ??
        line.match(/^--\s+(.+?)\s+-->/);
      if (!arrow) return null;
      const short = Object.hasOwn(arrows, arrow[1]);
      pending = { from: id, arrow: short ? arrow[1] as FlowEdge['arrow'] : '-->', label: decode(short ? arrow[2] ?? '' : arrow[1]) };
      line = line.slice(arrow[0].length).trimStart();
      if (!line) return null;
    }
  }
  return nodes.size ? { direction, nodes: [...nodes.values()], edges, comments } : null;
}

export function removeNode(flow: FlowDraft, id: string): FlowDraft {
  return { ...flow, nodes: flow.nodes.filter(n => n.id !== id), edges: flow.edges.filter(e => e.from !== id && e.to !== id) };
}
