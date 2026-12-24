import test from 'node:test';
import assert from 'node:assert/strict';
import { diagramTargets, replaceDiagram } from '../src/utils/diagram/diagramEditing.ts';
import { parseTable, pasteCells, splitTableRow, tableMarkdown } from '../src/utils/diagram/tableEditing.ts';
import { renderTypography, setTypography, stripTypography } from '../src/utils/markdownTypography.ts';
import { formatMarkdown } from '../src/utils/slideHome.ts';

test('editing a quoted table leaves identical tables, code and CRLF intact', () => {
  const table = '> | 名称 | 公式 |\r\n> | :-- | --: |\r\n> | A\\|B | $r^2$ |';
  const prefix = '开头\r\n' + table + '\r\n\r\n```text\r\n' + table + '\r\n```\r\n';
  const source = prefix + table + '\r\n结尾';
  const targets = diagramTargets(source);
  assert.deepEqual(targets.map(t => t.kind), ['table','table']);
  const data = parseTable(targets[1].body);
  assert.deepEqual(data.rows, [['A|B', '$r^2$']]);
  data.rows[0][1] = '半径';
  assert.equal(replaceDiagram(source, targets[1], tableMarkdown(data)), prefix + table.replace('$r^2$', '半径') + '\r\n结尾');
  assert.deepEqual(diagramTargets('~~~txt\n' + table), []);
  assert.deepEqual(diagramTargets('    a | b\n    --|--'), []);
  assert.deepEqual(diagramTargets('a | b\n---|---|---'), []);
});

test('table paste grows columns and rows without changing the original cells', () => {
  const rows = [['名', '值'], ['A','1']];
  assert.deepEqual(pasteCells(rows,1,1,'x\ty\r\n半径\tA|B\r\n'), [
    ['名','值',''], ['A','x','y'], ['','半径','A|B'],
  ]);
  assert.equal(rows[1][1], '1');
  assert.deepEqual(splitTableRow('| $|x|$ | `x|y` | A\\|B |'), ['$|x|$', '`x|y`', 'A\\|B']);
});

test('typography can be combined, changed and removed while preserving UTF-16 selection and bold runs', () => {
  const original = '🐳讲义。';
  const first = setTypography(original, {start:2,end:4}, {font:'kai'}, [{start:2,end:4,bold:true}]);
  const apply = (v: typeof first, size?: number) => setTypography(v.text,
    {start:v.selectStart,end:v.selectEnd}, size ? {size} : null, v.runs);
  const second = apply(apply(first, 18), 32);
  assert.equal(second.text, '🐳[font=kai][size=32]讲义[/size][/font]。');
  assert.equal(second.text.slice(second.runs[0].start, second.runs[0].end),'讲义');
  assert.match(renderTypography(second.text), /KaiTi.*font-size:32px.*讲义/);
  assert.match(renderTypography(second.text, true), /var\(--slide-base\)/);
  assert.deepEqual(apply(second), {text:original, selectStart:2, selectEnd:4, runs:[{start:2,end:4,bold:true}]});
  assert.equal(formatMarkdown(second.text,'clear'), original);
  const lines = setTypography('甲\n乙', {start:0,end:3}, {size:20});
  assert.equal(lines.text, '[size=20]甲[/size]\n[size=20]乙[/size]');
});

test('invalid, literal and math syntax stays plain in typography and format clearing', () => {
  for (const value of ['[size=201]x[/size]', '[size=7]x[/size]', '[font=url(x)]x[/font]',
    '[font=kai]a\nb[/font]', '[font=mono]unclosed', '`[font=kai]code[/font]`',
    '```txt\n[size=32]code[/size]\n```', '$[size=32]x[/size]$', '\\([font=sans]x[/font]\\)',
    '\\[font=mono]escaped[/font]', '[font=kai](url)']) {
    assert.equal(renderTypography(value), value);
    assert.equal(stripTypography(value), value);
    assert.equal(formatMarkdown(value, 'clear'), value);
  }
});
