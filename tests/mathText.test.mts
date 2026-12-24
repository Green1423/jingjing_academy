import assert from 'node:assert/strict';
import test from 'node:test';
import katex from 'katex';
import { mathTextSpans, mayContainMath } from '../src/utils/mathText.ts';
import { katexSourceForLabel, renderedLabelName } from '../src/utils/mathboard/labels.ts';
import { outlineFromMarkdownTokens } from '../src/utils/noteOutline.ts';

const texOf = (s: string) => mathTextSpans(s).map(span => span.tex);
const sources = (s: string) => mathTextSpans(s).map(span => s.slice(span.start, span.end));

test('notebook, session, progress and lesson titles isolate whole Euler formulas without delimiters', () => {
  for (const [source, raw, tex] of [
    ['欧拉公式 e^{ix} = cos x + i sin x', 'e^{ix} = cos x + i sin x', 'e^{ix} = \\cos x + i \\sin x'],
    ['一般形式 e^{ix}=cos x + i sin x', 'e^{ix}=cos x + i sin x', 'e^{ix}=\\cos x + i \\sin x'],
    ['复平面与单位圆：cos x + i sin x 的几何含义', 'cos x + i sin x', '\\cos x + i \\sin x'],
    ['e^{ix} 的旋转性质与欧拉恒等式', 'e^{ix}', 'e^{ix}'],
    ['Step 2 x^2 = y', 'x^2 = y', 'x^2 = y'],
  ]) {
    assert.ok(mayContainMath(source));
    assert.deepEqual(sources(source), [raw]);
    assert.deepEqual(texOf(source), [tex]);
    assert.match(katex.renderToString(tex), /class="katex"/);
  }
});

test('ordinary text, filenames, prices, identifiers, code and incomplete input remain literal', () => {
  assert.equal(mayContainMath('欧拉公式最简 PPT'), false);
  for (const input of [
    '一般形式、Step 3、2026-12-24', 'log in to your account', 'test_user_id', 'user_id = 7',
    'https://example.com/path/x_1?a=b', 'C:\\Users\\x_1\\file_a.md', 'x_1.pdf', 'foo_bar.csv',
    '价格 $10 到 $20；\\$5', 'It costs $10 a month and $20 a year.',
    '\x60x^2\x60 与 \x60$y_1$\x60', 'e^{ix', 'x^2 +', 'a + b', 'sin',
  ]) assert.deepEqual(texOf(input), [], input);
});

test('explicit delimiters retain display mode, escaped dollars, price boundaries and original source', () => {
  const tokens = ['$x$', '$$\\sum_{i=1}^n a_i$$', '\\(a+b\\)', '\\[x^2\\]', '$a \\$ b$'];
  const text = '价格 $10 and $20, ' + tokens.join(' 与 ');
  assert.deepEqual(sources(text), tokens);
  assert.deepEqual(texOf('$1/2$，$2-1$，$-1$，$2x-1$'), ['1/2','2-1','-1','2x-1']);
  assert.deepEqual(mathTextSpans(text).map(span => span.display), [false,true,false,true,false]);
  assert.deepEqual(texOf('金额 $10 到 $20，另有 $x$、e^{ix} 和 $y$'), ['x','e^{ix}','y']);
});

test('bare groups, subscripts, integrals and matrices remain valid KaTeX, with prose outside', () => {
  for (const expr of ['E=mc^2','a_{n+1}=a_n+1','\\vec{u}', '\\text{sin x}', '\\int_0^1 x^2\\,dx',
    '\\lim_{x\\to0}\\frac{\\sin x}{x}=1', '\\sqrt{1+\\frac{x_1}{2}}', '\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}']) {
    assert.deepEqual(texOf('例：' + expr + '，下一步'), [expr]);
    assert.match(katex.renderToString(expr), /class="katex"/);
  }
  assert.deepEqual(texOf('说明 (取 x^2) 和 y_1'), ['x^2','y_1']);
});

test('JSXGraph labels keep text outside math and preserve plain names', () => {
  assert.equal(katexSourceForLabel('点 P_1 与 $\\alpha$'), '\\text{点 }P_1\\text{ 与 }\\alpha');
  assert.equal(renderedLabelName('e^{ix}=cos x+i sin x'), 'e^{ix}=\\cos x+i \\sin x');
  assert.equal(katexSourceForLabel('A'), null);
  assert.equal(renderedLabelName('A'), 'A');
});

test('note outline keeps paired delimiters and code boundaries from parsed headings', () => {
  const [heading] = outlineFromMarkdownTokens([{type:'heading_open',tag:'h2'}, {type:'inline', children:[
    {type:'jj_math_inline',markup:'\\(',content:'x',meta:{closer:'\\)'}},
    {type:'text',content:' 和 '}, {type:'code_inline',content:'y^2',markup:'\x60'},
  ]}]);
  assert.equal(heading.text,'x 和 y^2');
  assert.equal(heading.displayText,'\\(x\\) 和 \x60y^2\x60');
  assert.deepEqual(texOf(heading.displayText),['x']);
});
