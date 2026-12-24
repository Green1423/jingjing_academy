/** Standard flowchart symbols (start/end, process, decision, subroutine,
 * input/output, connector) mapped to Mermaid flowchart syntax. */
export type FlowchartNodeKind =
  | 'start-end'
  | 'process'
  | 'decision'
  | 'subprocess'
  | 'input-output'
  | 'connector';

export interface FlowchartNodePreset {
  kind: FlowchartNodeKind;
  label: string;
  hint: string;
  snippet: string;
}

const NODE_DEFAULTS: Record<FlowchartNodeKind, { id: string; text: string }> = {
  'start-end': { id: 'S', text: '开始' },
  process: { id: 'P', text: '处理步骤' },
  decision: { id: 'D', text: '条件判断?' },
  subprocess: { id: 'SP', text: '子流程' },
  'input-output': { id: 'IO', text: '输入 / 输出' },
  connector: { id: 'C', text: '连接点' },
};

export function nodeDefinition(
  kind: FlowchartNodeKind,
  id: string,
  text: string,
): string {
  switch (kind) {
    case 'start-end':
      return `${id}([${text}])`;
    case 'process':
      return `${id}[${text}]`;
    case 'decision':
      return `${id}{${text}}`;
    case 'subprocess':
      return `${id}[[${text}]]`;
    case 'input-output':
      return `${id}[/${text}/]`;
    case 'connector':
      return `${id}((${text}))`;
  }
}

function rim(text: string): string {
  return text.replace(/"/g, "'");
}

/**
 * Mermaid snippets declare every node's symbol type and label first, then
 * declare all connections on separate lines. This reads top-to-bottom as a
 * small diagram spec and is also easier to extend incrementally than the old
 * inline `S([开始]) --> P[处理] --> E([结束])` chains.
 */
function buildFlowchartSnippet(kind: FlowchartNodeKind): string {
  const start = nodeDefinition('start-end', 'S', '开始');
  const end = nodeDefinition('start-end', 'E', '结束');
  if (kind === 'start-end') {
    return ['flowchart TD', `    ${start}`, `    ${end}`, '    S --> E'].join('\n');
  }
  if (kind === 'process') {
    return [
      'flowchart TD',
      `    ${start}`,
      `    ${nodeDefinition(kind, 'P', '处理步骤')}`,
      `    ${end}`,
      '    S --> P',
      '    P --> E',
    ].join('\n');
  }
  if (kind === 'decision') {
    return [
      'flowchart TD',
      `    ${start}`,
      `    ${nodeDefinition(kind, 'D', '条件判断?')}`,
      `    ${nodeDefinition('process', 'P', '处理步骤')}`,
      `    ${end}`,
      '    S --> D',
      '    D -->|是| P',
      '    D -->|否| E',
    ].join('\n');
  }
  if (kind === 'subprocess') {
    return [
      'flowchart TD',
      `    ${start}`,
      `    ${nodeDefinition(kind, 'SP', '子流程')}`,
      `    ${end}`,
      '    S --> SP',
      '    SP --> E',
    ].join('\n');
  }
  if (kind === 'input-output') {
    return [
      'flowchart TD',
      `    ${start}`,
      `    ${nodeDefinition(kind, 'IO', '输入 / 输出')}`,
      `    ${end}`,
      '    S --> IO',
      '    IO --> E',
    ].join('\n');
  }
  return [
    'flowchart TD',
    `    ${start}`,
    `    ${nodeDefinition(kind, 'C', '连接点')}`,
    `    ${end}`,
    '    S --> C',
    '    C --> E',
  ].join('\n');
}

const PRESET_META: Array<{
  kind: FlowchartNodeKind;
  label: string;
  hint: string;
}> = [
  {
    kind: 'start-end',
    label: '开始 / 结束',
    hint: '椭圆或圆角胶囊：流程起点与终点',
  },
  {
    kind: 'process',
    label: '节点',
    hint: '矩形：普通工作步骤或操作',
  },
  {
    kind: 'decision',
    label: '判定',
    hint: '菱形：条件判断，产生不同分支',
  },
  {
    kind: 'subprocess',
    label: '子流程',
    hint: '带竖边的矩形：一组逻辑步骤或独立子流程',
  },
  {
    kind: 'input-output',
    label: '输入 / 输出',
    hint: '平行四边形：数据的输入或输出',
  },
  {
    kind: 'connector',
    label: '连接线',
    hint: '圆点与箭头：跨区域连接或流向',
  },
];

export const FLOWCHART_NODE_PRESETS: FlowchartNodePreset[] = PRESET_META.map((preset) => ({
  ...preset,
  snippet: buildFlowchartSnippet(preset.kind),
}));

export function buildFlowchartBlock(kind: FlowchartNodeKind): string {
  const preset = FLOWCHART_NODE_PRESETS.find((item) => item.kind === kind);
  return '```flowchart\n' + (preset?.snippet ?? FLOWCHART_NODE_PRESETS[0].snippet) + '\n```';
}

/**
 * Returns one node-definition statement with an unused id for insertion into
 * an existing Mermaid block. Connections stay untouched; the user can add the
 * link line (or use code completion's arrow snippets) separately.
 */
export function buildFlowchartNodeStatement(
  kind: FlowchartNodeKind,
  existingSource = '',
): string {
  const defaults = NODE_DEFAULTS[kind];
  const usedIds = new Set<string>();
  const nodeIdPattern = /\b([A-Za-z][A-Za-z0-9_]*)\s*(?:\(\(|\(\[|\[\[|\[\/|\[|\{)/g;
  let match: RegExpExecArray | null;
  while ((match = nodeIdPattern.exec(existingSource)) !== null) {
    usedIds.add(match[1]);
  }
  let id = defaults.id;
  let suffix = 2;
  while (usedIds.has(id)) {
    id = `${defaults.id}${suffix}`;
    suffix += 1;
  }
  return nodeDefinition(kind, id, rim(defaults.text));
}
