import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import {
  MAX_FENCE_SOURCE_BYTES,
  fenceSourceBytes,
  fenceQuotaOverflowHtml,
  findUnclosedFence,
  pendingFenceHtml,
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

test('findUnclosedFence reports the unresolved tail opening line without confusing closed fences', () => {
  const source = [
    '# Heading',
    '',
    '```mermaid',
    'flowchart TD',
    'A --> B',
    '```',
    '',
    '```echarts',
    '{"series":[1,',
  ].join('\n');
  let closedStartLine = -1;
  transformFencedBlocks(source, (block) => {
    if (block.closed) closedStartLine = block.startLine;
    return '';
  });
  assert.equal(closedStartLine, 2);
  const pending = findUnclosedFence(source);
  assert.ok(pending);
  assert.equal(pending.closed, false);
  assert.equal(pending.startLine, 7);
  assert.equal(pending.info, 'echarts');
  assert.equal(pending.body, '{"series":[1,');
  assert.equal(findUnclosedFence('```mermaid\nflowchart TD\nA-->B\n```'), null);
});

test('pending fence status is non-hydrating and does not expose partial diagram source', () => {
  const html = pendingFenceHtml('图表');
  assert.match(html, /role="status"/);
  assert.match(html, /正在生成图表/);
  assert.doesNotMatch(html, /data-jj-diagram|data-jj-source|data-jj-state/);
});

test('UTF-8 fence accounting matches TextEncoder without allocating and quoted fences round-trip', () => {
  for (const sample of ['abc', '鲸鲸🐳é', '\uD800x\uDC00', '$A_{ij}$\t']) {
    assert.equal(fenceSourceBytes(sample), new TextEncoder().encode(sample).length);
  }
  const blocks: Array<{ info: string; body: string; closed: boolean }> = [];
  const source = ['> before', '> ````mathboard', '> 第一行', '> ~~~~', '> ````', '> after'].join('\n');
  const output = transformFencedBlocks(source, (block) => {
    blocks.push(block);
    return 'PLACEHOLDER';
  });
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].info, 'mathboard');
  assert.equal(blocks[0].body, '第一行\n~~~~');
  assert.equal(blocks[0].closed, true);
  assert.equal(output, '> before\n> PLACEHOLDER\n> after');
});

test('standalone quoted block placeholders stay top-level instead of becoming blockquote paragraphs', () => {
  const source = ['> before', '> ```chart', '> {"type":"bar"}', '> ```', '> after'].join('\n');
  const blocks: Array<{ info: string; quote: string; startLine: number }> = [];
  const output = transformFencedBlocks(source, (block) => {
    blocks.push(block);
    return { html: `\nTOKEN-${block.startLine}\n`, standalone: true };
  });
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].quote, '> ');
  assert.equal(blocks[0].startLine, 1);
  assert.equal(output, '> before\n\nTOKEN-1\n\n> after');
  assert.equal(output.includes('> TOKEN'), false);

  const mathMarkdown = fs.readFileSync(new URL('../src/components/MathMarkdown.tsx', import.meta.url), 'utf8');
  assert.match(mathMarkdown, /return quote \? \{ html: rendered, standalone: true \} : rendered;/);
});

test('four-space list-indented fences are recognized and their container indentation is removed', () => {
  const blocks: Array<{ info: string; body: string; closed: boolean; startLine: number }> = [];
  const source = ['- task', '', '    ```mermaid', '    flowchart LR', '      A-->B', '    ```', '', 'after'].join('\n');
  const output = transformFencedBlocks(source, (block) => {
    blocks.push(block);
    return 'BLOCK';
  });
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].info, 'mermaid');
  assert.equal(blocks[0].closed, true);
  assert.equal(blocks[0].startLine, 2);
  assert.equal(blocks[0].body, 'flowchart LR\n  A-->B');
  assert.equal(output, '- task\n\nBLOCK\n\nafter');

  let topLevelIndentedCallbacks = 0;
  const indentedCode = ['    ```mermaid', '    flowchart LR', '    A-->B', '    ```'].join('\n');
  assert.equal(
    transformFencedBlocks(indentedCode, () => {
      topLevelIndentedCallbacks += 1;
      return '';
    }),
    indentedCode,
  );
  assert.equal(topLevelIndentedCallbacks, 0);
});
