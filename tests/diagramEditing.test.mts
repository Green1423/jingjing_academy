import test from 'node:test';
import assert from 'node:assert/strict';
import { FLOWCHART_NODE_PRESETS } from '../src/utils/flowchartCatalog.ts';
import { flowSource, readFlow, removeNode } from '../src/utils/diagram/flowEditing.ts';
import { diagramInsertionOffset, diagramTargets, readChart, replaceDiagram } from '../src/utils/diagram/diagramEditing.ts';
import { slideMarkdownHasDiagram } from '../src/components/slide/slideDiagramMarkdown.ts';
import { draftFromSpec, isCategoryDraft, pasteChartCells } from '../src/components/diagram/chartBuilder/draftModel.ts';
import { validateDraft } from '../src/components/diagram/chartBuilder/draftValidation.ts';
import { CHART_TEMPLATES, type ChartSpec } from '../src/utils/chartTemplates.ts';
import { buildChartOption } from '../src/utils/diagram/chartOptions.ts';
import { blockLabel } from '../src/utils/slideAnimations.ts';

test('every flow template can be edited twice without losing shapes or branches', () => {
  for (const preset of FLOWCHART_NODE_PRESETS) {
    const draft = readFlow(preset.snippet);
    assert.ok(draft, preset.label);
    assert.ok(draft.nodes.some(node => node.kind === preset.kind));
    draft.nodes[0].text = 'x < 1 && y > 2, #35; "示例" [a] | b `';
    draft.edges[0].label = 'A | B "达标"';
    assert.deepEqual(readFlow(flowSource(draft)), draft);
  }
});

test('chains, direction, comments and edge removal survive a visual edit', () => {
  const draft = readFlow('%% test\ngraph TB; A([阅读])-->B{通过?} -- 是 --> C(完成);B -.->|否| A');
  assert.ok(draft);
  assert.equal(draft.direction, 'TD');
  assert.equal(draft.edges.length, 3);
  assert.equal(draft.edges[1].label, '是');
  assert.deepEqual(readFlow(flowSource(draft)), draft);
  const after = removeNode(draft, 'B');
  assert.deepEqual(after.edges, []);
  assert.equal(after.nodes.length, 2);
  assert.equal(draft.edges.length, 3);
});

test('unsupported diagrams still render as media, never partially rewritten as a flow', () => {
  for (const extra of ['subgraph 子图\nB-->C\nend', 'style A fill:red', 'A:::focus', 'classDef n fill:red', 'A -->']) {
    assert.equal(readFlow('flowchart TD\nA-->B\n' + extra), null);
  }
  for (const md of ['~~~~mermaid\nsequenceDiagram\nA->>B: hi\n~~~~', '````mathboard\n{}\n````']) {
    assert.equal(slideMarkdownHasDiagram(md), true);
    assert.deepEqual(diagramTargets(md), []);
  }
  const sample = '````text\n```chart\n{}\n```\n````';
  assert.equal(slideMarkdownHasDiagram(sample), false);
  assert.deepEqual(diagramTargets(sample), []);
  assert.deepEqual(diagramTargets('```chart\n{}'), []);
});

test('replacing the second identical quoted fence keeps CRLF, indentation and surrounding text', () => {
  const md = '>   ~~~~mermaid\r\n>   flowchart LR\r\n>     A-->B\r\n>   ~~~~';
  const prefix = '首段\r\n' + md + '\r\n\r\n';
  const input = prefix + md + '\r\n尾段';
  const items = diagramTargets(input);
  assert.equal(items.length, 2);
  const updated = replaceDiagram(input, items[1], 'flowchart LR\n  A-->C');
  assert.equal(updated, prefix + md.replace('A-->B', 'A-->C') + '\r\n尾段');
  assert.match(diagramTargets(updated)[1].body, /A-->C/);
});

test('new diagrams stay outside existing charts, sequences and unfinished fences', () => {
  const md = '简介\r\n> ~~~mermaid\r\n> sequenceDiagram\r\n> ~~~\r\n其他段落\n```chart\n{}\n```';
  assert.equal(diagramInsertionOffset(md, md.indexOf('sequence')), md.indexOf('其他段落'));
  assert.equal(diagramInsertionOffset(md, md.indexOf('{}')), md.length);
  assert.equal(diagramInsertionOffset(md, 1), undefined);
  const open = '简介\n```flowchart\nflowchart TD\nA-->B';
  assert.equal(diagramInsertionOffset(open, open.length), open.indexOf('```flowchart'));
});

test('supported charts reopen, unknown or malformed sources never open as demo data', () => {
  for (const {spec} of CHART_TEMPLATES) {
    assert.deepEqual(readChart(JSON.stringify(spec)), spec);
    assert.ok(validateDraft(draftFromSpec(spec), String(spec.min ?? 0), String(spec.max ?? 100)).spec, spec.type);
  }
  for (const bad of ['{', 'null', '{"type":"other","series":[]}', '{"type":"bar","series":[null]}',
    '{"type":"bar","series":[{"data":["bad"]}]}', '{"type":"graph","series":[],"links":[{}]}',
    '{"type":"pie","variant":"unknown","series":[]}', '{"type":"scatter","series":[{"data":[[1,2,3,4]]}]}']) {
    assert.equal(readChart(bad), null);
  }
  const chart = {kind:'text',markdown:'```chart\n{"title":"得分"}\n```'} as const;
  assert.equal(blockLabel({content:chart} as Parameters<typeof blockLabel>[0],0), '1 · 得分');
});

test('spreadsheet paste grows both dimensions, preserves neighbors, rejects ragged rows and extra pie series', () => {
  const draft = draftFromSpec({type:'bar',series:[{name:'数量',data:[1,2]}]});
  assert.ok(isCategoryDraft(draft));
  const original = structuredClone(draft);
  const next = pasteChartCells(draft,0,0,'甲\t12\t20\r\n乙\t13\t14\r\n丙\t0\t-2\r\n');
  assert.ok(next);
  assert.deepEqual(next.labels,['甲','乙','丙']);
  assert.deepEqual(validateDraft(next,'0','100').spec?.series.map(s=>s.data),[[12,13,0],[20,14,-2]]);
  assert.deepEqual(pasteChartCells(next,1,2,'1\n2')?.series[1].values,['20','1','2']);
  assert.deepEqual(draft,original);
  assert.equal(pasteChartCells(draft,0,0,'1\t2\n1'), null);
  const pie = draftFromSpec({type:'pie',series:[{name:'占比',data:[1,2]}]});
  assert.ok(isCategoryDraft(pie));
  assert.equal(pasteChartCells(pie,0,1,'1\t2'),null);
});

test('gauge limits and bubble size survive a save and are used in rendering', () => {
  const gauge: ChartSpec = {type:'gauge',min:-10,max:20,series:[{name:'温度',data:[-2]}]};
  const saved = validateDraft(draftFromSpec(gauge),'-10','20').spec;
  assert.equal(saved?.min,-10);
  assert.equal(saved?.max,20);
  const bubble: ChartSpec = {type:'scatter',variant:'bubble',series:[{name:'得分',data:[[2,3,36],[1,3]]}]};
  const edited = validateDraft(draftFromSpec(bubble),'0','100').spec;
  assert.deepEqual(edited,bubble);
  for (const variant of ['bubble', 'bubbleGradient']) {
    const spec = { ...bubble, variant };
    const option = buildChartOption(spec,'black','black','black') as {series: {data:number[][],symbolSize:(p:number[])=>number}[]};
    const series = option.series[0];
    assert.deepEqual(series.data,spec.series[0].data);
    assert.ok(series.symbolSize(series.data[0]) > series.symbolSize(series.data[1]));
  }
});
