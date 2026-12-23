import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {
  detectFenceLanguage,
  highlightMarkdownToHtml,
} from '../src/utils/markdownHighlight.ts';
import {
  computeAutoPair,
  computeBackspacePair,
  computeDeleteLines,
  computeDuplicateLines,
  computeEnterEdit,
  computeInsertLine,
  computeMoveLines,
  computeSelectLine,
  computeSelectWord,
  computeTabIndent,
  computeToggleComment,
} from '../src/utils/markdownEditorCommands.ts';

const read = (rel: string) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

test('markdown highlighter escapes HTML and tokenizes Markdown + fenced code', () => {
  const doc = [
    '# Title <script>',
    'Use **bold**, `code`, $E=mc^2$, [link](https://example.com)',
    '```ts',
    'const x = 42; // comment',
    '```',
  ].join('\n');
  const html = highlightMarkdownToHtml(doc);
  assert.match(html, /md-tok-heading-mark">#</);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /md-tok-bold">\*\*bold\*\*/);
  assert.match(html, /md-tok-code">`code`/);
  assert.match(html, /md-tok-math">\$E=mc\^2\$/);
  assert.match(html, /md-tok-link">\[link\]/);
  assert.match(html, /md-tok-lang">ts/);
  assert.match(html, /md-tok-kw">const/);
  assert.match(html, /md-tok-num">42/);
  assert.match(html, /md-tok-comment">\/\/ comment/);
});

test('detectFenceLanguage identifies fenced block language at caret', () => {
  const doc = 'intro\n```python\nprint(1)\n```\noutro';
  assert.equal(detectFenceLanguage(doc, 2), null);
  assert.equal(detectFenceLanguage(doc, doc.indexOf('print')), 'python');
  assert.equal(detectFenceLanguage(doc, doc.indexOf('outro')), null);
});

test('computeEnterEdit handles auto-indent, bracket split, list continue and exit', () => {
  const split = computeEnterEdit('if (ok) {}', 9, 9, true);
  assert.equal(split.text, 'if (ok) {\n  \n}');
  assert.equal(split.selectStart, 12);

  const codeIndent = computeEnterEdit('  if (a) {', 10, 10, true);
  assert.equal(codeIndent.text, '  if (a) {\n    ');

  const ordered = computeEnterEdit('1. first', 8, 8, false);
  assert.equal(ordered.text, '1. first\n2. ');

  const task = computeEnterEdit('- [x] done', 10, 10, false);
  assert.equal(task.text, '- [x] done\n- [ ] ');

  const exit = computeEnterEdit('- ', 2, 2, false);
  assert.equal(exit.text, '');
  assert.equal(exit.selectStart, 0);
});

test('computeTabIndent handles single caret and multi-line indent/outdent', () => {
  const single = computeTabIndent('abc', 1, 1, false);
  assert.equal(single.text, 'a  bc');
  assert.equal(single.selectStart, 3);

  const indented = computeTabIndent('a\nb', 0, 3, false);
  assert.equal(indented.text, '  a\n  b');

  const outdented = computeTabIndent('  a\n  b', 0, 7, true);
  assert.equal(outdented.text, 'a\nb');
});

test('computeAutoPair pairs, wraps, skips closer, ignores contractions, and backspace deletes pair', () => {
  const pair = computeAutoPair('x', 1, 1, '(');
  assert.deepEqual(pair, { text: 'x()', selectStart: 2, selectEnd: 2 });

  const skip = computeAutoPair('x()', 2, 2, ')');
  assert.deepEqual(skip, { text: 'x()', selectStart: 3, selectEnd: 3 });

  const wrap = computeAutoPair('hello', 0, 5, '$');
  assert.deepEqual(wrap, { text: '$hello$', selectStart: 1, selectEnd: 6 });

  const contraction = computeAutoPair('don', 3, 3, "'");
  assert.equal(contraction, null);

  const bs = computeBackspacePair('()', 1, 1);
  assert.deepEqual(bs, { text: '', selectStart: 0, selectEnd: 0 });
});

test('line operations: move, duplicate, delete, comment, insert, select word/line', () => {
  const movedDown = computeMoveLines('a\nb\nc', 0, 0, 1);
  assert.equal(movedDown?.text, 'b\na\nc');
  const movedUp = computeMoveLines('a\nb\nc', 2, 2, -1);
  assert.equal(movedUp?.text, 'b\na\nc');

  const dup = computeDuplicateLines('one\ntwo', 1, 1);
  assert.equal(dup.text, 'one\none\ntwo');

  const del = computeDeleteLines('one\ntwo\nthree', 4, 4);
  assert.equal(del.text, 'one\nthree');

  const mdComment = computeToggleComment('hello', 0, 0, null);
  assert.equal(mdComment.text, '<!-- hello -->');
  const mdUncomment = computeToggleComment(mdComment.text, 0, 0, null);
  assert.equal(mdUncomment.text, 'hello');

  const pyComment = computeToggleComment('x = 1', 0, 0, 'python');
  assert.equal(pyComment.text, '# x = 1');

  const mermaidComment = computeToggleComment('A-->B', 0, 0, 'mermaid');
  assert.equal(mermaidComment.text, '%% A-->B');

  const below = computeInsertLine('  line1\nline2', 2, 2, 'below');
  assert.equal(below.text, '  line1\n  \nline2');
  const above = computeInsertLine('  line1\nline2', 2, 2, 'above');
  assert.equal(above.text, '  \n  line1\nline2');

  const word = computeSelectWord('hello world', 2, 2);
  assert.deepEqual([word.selectStart, word.selectEnd], [0, 5]);

  const line = computeSelectLine('ab\ncd', 1, 1);
  assert.deepEqual([line.selectStart, line.selectEnd], [0, 3]);
});

test('NoteEditor accepts completion strictly via Tab (not Enter) and wires VS Code highlight layer', () => {
  const note = read('src/components/NoteEditorView.tsx');
  assert.match(note, /if \(e\.key === 'Tab' && !e\.shiftKey && !e\.altKey && !e\.ctrlKey && !e\.metaKey\)/);
  assert.doesNotMatch(note, /e\.key === 'Tab' \|\| \(e\.key === 'Enter'/);
  assert.match(note, /↑↓ 选择 · Tab 插入 · Esc 关闭/);
  assert.doesNotMatch(note, /Enter\/Tab 插入/);
  assert.match(note, /highlightMarkdownToHtml\(draft\)/);
  assert.match(note, /if \(e\.key === 'Enter'\) \{\s*dismissCompletion\(\);/);
});

test('global and per-scene shortcuts are wired cleanly with cheat sheet modal', () => {
  const app = read('src/App.tsx');
  assert.match(app, /useGlobalShortcuts/);
  assert.match(app, /KeyboardShortcutsModal/);
  const modal = read('src/components/KeyboardShortcutsModal.tsx');
  assert.match(modal, /仅 Tab，不用 Enter/);
  const canvas = read('src/components/CanvasWorkspace.tsx');
  assert.match(canvas, /lower === 'f'/);
  assert.match(canvas, /lower === 'm'/);
  const mm = read('src/components/mindmap/useMindmapShortcuts.ts');
  assert.match(mm, /onToggleCollapse/);
  const slide = read('src/components/slide/useSlideKeyboardShortcuts.ts');
  assert.match(slide, /e\.key === 'F5'/);
  const mb3d = read('src/components/mathboard3d/MathBoard3DView.tsx');
  assert.match(mb3d, /toggleViewFlag\('showGrid'\)/);
  const fc = read('src/components/FlashcardStageView.tsx');
  assert.match(fc, /handleToggleFlip\(\)/);
});
