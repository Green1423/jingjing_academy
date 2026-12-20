import assert from 'node:assert/strict';
import test from 'node:test';

import {
  MAX_FENCE_SOURCE_BYTES,
  fenceQuotaOverflowHtml,
  safeEncodeFenceSource,
  transformFencedBlocks,
} from '../src/utils/markdownFences.ts';
import { diagramPlaceholderHtml } from '../src/utils/diagram/kinds.ts';

test('fence source encoding replaces lone surrogates and decodes losslessly for valid Unicode', () => {
  const hostile = 'math \uD800 board \uDC00 tail $x^2$';
  const encoded = safeEncodeFenceSource(hostile);
  assert.match(decodeURIComponent(encoded), /math \uFFFD board \uFFFD tail/);
  const valid = '矩阵 $A_{ij}$ + emoji 🐳 & tilde~';
  assert.equal(decodeURIComponent(safeEncodeFenceSource(valid)), valid);
});

test('diagram placeholders degrade oversized sources to escaped details without hydration attributes', () => {
  const huge = 'x'.repeat(MAX_FENCE_SOURCE_BYTES + 1);
  const placeholder = diagramPlaceholderHtml('chart', huge);
  assert.ok(!placeholder.includes('data-jj-source'));
  assert.match(placeholder, /内容过大/);
  assert.match(placeholder, /<details/);
  assert.equal(fenceQuotaOverflowHtml('图表', 'small'), null);
  const normal = diagramPlaceholderHtml('flowchart', 'A --> B');
  assert.match(normal, /data-jj-source="A%20--%3E%20B"/);
});

test('CommonMark-style fence state handles longer backtick runs, tildes and inner triple markers', () => {
  const blocks: Array<{ info: string; body: string; closed: boolean }> = [];
  const source = [
    'before',
    '````markdown',
    'outer line',
    '```js',
    'inner triple is literal',
    '```',
    'still outer',
    '````',
    'middle',
    '~~~mermaid',
    'A --> B',
    '~~~',
    'after',
  ].join('\n');
  const result = transformFencedBlocks(source, (block) => {
    blocks.push(block);
    return `[block:${blocks.length - 1}]`;
  });
  assert.equal(blocks.length, 2);
  assert.equal(blocks[0].info, 'markdown');
  assert.equal(blocks[0].closed, true);
  assert.ok(blocks[0].body.includes('inner triple is literal'));
  assert.ok(blocks[0].body.includes('```js'));
  assert.equal(blocks[1].info, 'mermaid');
  assert.equal(blocks[1].body, 'A --> B');
  assert.equal(result, 'before\n[block:0]\nmiddle\n[block:1]\nafter');
});

test('unclosed streaming fences stay a single block without closing on body markers', () => {
  const blocks: Array<{ info: string; body: string; closed: boolean }> = [];
  transformFencedBlocks('text\n```echarts\n{"series":[1,\n`inline`\n~~~\nstill-json', (block) => {
    blocks.push(block);
    return '';
  });
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].closed, false);
  assert.equal(blocks[0].info, 'echarts');
  assert.ok(blocks[0].body.includes('still-json'));
});
