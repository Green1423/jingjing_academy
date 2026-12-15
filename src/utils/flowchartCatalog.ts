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

export const FLOWCHART_NODE_PRESETS: FlowchartNodePreset[] = [
  {
    kind: 'start-end',
    label: '开始 / 结束',
    hint: '椭圆或圆角胶囊：流程起点与终点',
    snippet: 'flowchart TD\n    S([开始]) --> E([结束])',
  },
  {
    kind: 'process',
    label: '节点',
    hint: '矩形：普通工作步骤或操作',
    snippet: 'flowchart TD\n    S([开始]) --> P[处理步骤]\n    P --> E([结束])',
  },
  {
    kind: 'decision',
    label: '判定',
    hint: '菱形：条件判断，产生不同分支',
    snippet:
      'flowchart TD\n    S([开始]) --> D{条件判断?}\n    D -->|是| P[处理步骤]\n    D -->|否| E([结束])',
  },
  {
    kind: 'subprocess',
    label: '子流程',
    hint: '带竖边的矩形：一组逻辑步骤或独立子流程',
    snippet: 'flowchart TD\n    S([开始]) --> SP[[子流程]]\n    SP --> E([结束])',
  },
  {
    kind: 'input-output',
    label: '输入 / 输出',
    hint: '平行四边形：数据的输入或输出',
    snippet: 'flowchart TD\n    S([开始]) --> IO[/输入 / 输出/]\n    IO --> E([结束])',
  },
  {
    kind: 'connector',
    label: '连接线',
    hint: '圆点与箭头：跨区域连接或流向',
    snippet: 'flowchart TD\n    S([开始]) --> C((连接点))\n    C --> E([结束])',
  },
];

export function buildFlowchartBlock(kind: FlowchartNodeKind): string {
  const preset = FLOWCHART_NODE_PRESETS.find((item) => item.kind === kind);
  return '```flowchart\n' + (preset?.snippet ?? FLOWCHART_NODE_PRESETS[0].snippet) + '\n```';
}
