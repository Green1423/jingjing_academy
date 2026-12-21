import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import MarkdownIt from 'markdown-it';
import { outlineFromMarkdownTokens } from '../src/utils/noteOutline.ts';
import { parseNoteMathAt } from '../src/utils/noteMath.ts';

test('note preview rejects currency ranges while retaining real inline and display math', () => {
  assert.equal(parseNoteMathAt('价格 $10 到 $20，原价。', 3), null);
  assert.equal(parseNoteMathAt('It costs $10 a month and $20 a year.', 9), null);
  const real = parseNoteMathAt('价格是 $x^2$ 元', 4);
  assert.ok(real);
  assert.equal(real.content, 'x^2');
  assert.equal(real.display, false);
  assert.equal(real.end, 9);
  assert.equal(parseNoteMathAt('$$\\frac{a}{b}$$', 0)?.display, true);
  assert.equal(parseNoteMathAt('\\(a+b\\)', 0)?.content, 'a+b');
  assert.equal(parseNoteMathAt('$10$', 0)?.content, '10');
});

test('note preview skips escaped dollar closers and does not let an unclosed opener swallow code', () => {
  const escapedInside = parseNoteMathAt('$a \\$ b$', 0);
  assert.ok(escapedInside);
  assert.equal(escapedInside.content, 'a \\$ b');
  assert.equal(escapedInside.closeAt, 7);
  assert.equal(parseNoteMathAt('\\$10 and $x$', 0), null);
  const source = '未闭合 $a 与 `code $b` 以及普通文字';
  assert.equal(parseNoteMathAt(source, source.indexOf('$a')), null);
  const multi = '未闭合 $a 与 ``code ` with $b`` 后面';
  assert.equal(parseNoteMathAt(multi, multi.indexOf('$a')), null);
  const withLaterMath = '未闭合 $a 与 `code $b`，后面真公式 $E=mc^2$';
  assert.equal(parseNoteMathAt(withLaterMath, withLaterMath.indexOf('$a')), null);
  const laterMath = withLaterMath.indexOf('$E');
  assert.equal(parseNoteMathAt(withLaterMath, laterMath)?.content, 'E=mc^2');
});

test('outline items are derived from parsed heading tokens so ids match rendered headings', () => {
  const markdown = [
    '# Top',
    '',
    'Setext title',
    '============',
    '',
    '> ## Quoted heading',
    '',
    '- item',
    '',
    '  ### Nested heading',
    '',
    '```md',
    '# Hidden fence heading',
    '```',
    '',
    '#### **Formatted** `heading`',
  ].join('\n');
  const tokens = new MarkdownIt({ html: false, breaks: true }).parse(markdown, {});
  const outline = outlineFromMarkdownTokens(tokens as never);
  assert.deepEqual(outline.map((item) => [item.id, item.level, item.text]), [
    ['md-note-h-0', 1, 'Top'],
    ['md-note-h-1', 1, 'Setext title'],
    ['md-note-h-2', 2, 'Quoted heading'],
    ['md-note-h-3', 3, 'Nested heading'],
    ['md-note-h-4', 4, 'Formatted heading'],
  ]);
});

test('MarkdownNotePreview uses the shared parsed tokens and safe math scanner', () => {
  const source = fs.readFileSync(new URL('../src/components/MarkdownNotePreview.tsx', import.meta.url), 'utf8');
  assert.match(source, /return outlineFromMarkdownTokens\(getMarkdownRenderer\(\)\.parse\(markdown \?\? '', \{\}\)\);/);
  assert.doesNotMatch(source, /transformFencedBlocks/);
  assert.match(source, /const math = parseNoteMathAt\(src, start\);/);
});

test('MarkdownNotePreview renders only the completed prefix plus a non-hydrating status for an unclosed diagram fence', () => {
  const source = fs.readFileSync(new URL('../src/components/MarkdownNotePreview.tsx', import.meta.url), 'utf8');
  assert.match(source, /const pending = findUnclosedFence\(source\);/);
  assert.match(source, /if \(kind \|\| mathBoard\)/);
  assert.match(source, /slice\(0, pending\.startLine\)\.join\('\\n'\)/);
  assert.match(source, /md\.render\(prefix\)\) \+ pendingFenceHtml\(label\)/);
});
