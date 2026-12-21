import assert from 'node:assert/strict';
import test from 'node:test';

import { latexMathToSpeech, prepareFallbackSpeechText, safePrepareFallbackSpeechText } from '../src/utils/mathSpeech.ts';
import { narrationBeatsFromFocus } from '../src/utils/narration.ts';
import { estimateNarrationMs } from '../src/utils/audio.ts';
import { containsMathFormula, readScriptSignature } from '../src/utils/ttsReadScript.ts';

test('TTS fallback verbalizes real LaTeX rather than replacing it with a placeholder', () => {
  const speech = prepareFallbackSpeechText('由定义，$$D=\\sum_{i=1}^{n} a_{ij}A_{ij}$$，其中 $A_{ij}=(-1)^{i+j}M_{ij}$。');
  assert.ok(!speech.includes('公式'), speech);
  assert.ok(!/[\\$^_{}]/.test(speech), speech);
  assert.match(speech, /西格玛求和，对i等于1，到n/);
  assert.match(speech, /a下标ijA下标ij/);
  assert.match(speech, /i加j/);
});

test('only formula-bearing pages qualify for AI read-script conversion', () => {
  assert.equal(containsMathFormula('我们直接读这段概念讲解。'), false);
  assert.equal(containsMathFormula('价格是 \\$5，这里只是金额。'), false);
  assert.equal(containsMathFormula('空标记 $$ 不是公式。'), false);
  assert.equal(containsMathFormula('由 $x^2$ 可得。'), true);
  assert.equal(containsMathFormula('由 $$\\frac{a}{b}$$ 可得。'), true);
  assert.equal(containsMathFormula('由 \\(a+b\\) 与 \\[c=d\\] 可得。'), true);
  const cfg = { ttsScriptProvider: 'p', ttsScriptModel: 'm', ttsScriptReasoningEffort: 'low' };
  assert.equal(readScriptSignature(cfg, 'model'), 'p/m/low:v2:model');
  assert.notEqual(readScriptSignature(cfg, 'model'), 'p/m/low:model');
});

test('formula gate ignores code and currency but keeps real inline and display math', () => {
  assert.equal(containsMathFormula('环境变量 `$PATH` 和模板 `${name}` 都只是代码示例。'), false);
  assert.equal(containsMathFormula('价格是 $10 到 $20，应用内显示原价。'), false);
  assert.equal(containsMathFormula('It costs $10 and $20 respectively.'), false);
  assert.equal(containsMathFormula('```bash\necho $HOME ${USER} $(id)\n```\n结束。'), false);
  assert.equal(containsMathFormula('~~~js\nconst price = $10 + $20;\n~~~'), false);
  assert.equal(containsMathFormula('> ````md\n> $x^2$ 仍在代码围栏内\n> ````'), false);
  assert.equal(containsMathFormula('代码 `$x$` 之后，正文有 $y=\\frac12$。'), true);
  assert.equal(containsMathFormula('``含反引号 ` 的代码 $x^2$``，没有公式。'), false);
  assert.equal(containsMathFormula('由 $2x+1$ 与 $a_1>0$ 可得。'), true);
  assert.equal(containsMathFormula('$10$'), true);
  assert.equal(containsMathFormula('$10/$20 与 $10-$20'), false);
  assert.equal(containsMathFormula('$5 and $x$'), true);
  assert.equal(containsMathFormula('$$x$'), true);
  assert.equal(containsMathFormula('It costs $10 a month and $20 a year.'), false);
  assert.equal(containsMathFormula('\\begin{equation}\nx^2+1=0\n\\end{equation}'), true);
  assert.equal(containsMathFormula('前文\\begin{align*}a&=b\\end{align*}后文'), true);
  assert.equal(containsMathFormula('\\begin{equation}   \\end{equation}'), false);
  assert.equal(containsMathFormula('`\\begin{equation}x=1\\end{equation}`'), false);
  assert.equal(
    containsMathFormula('> ````md\n> $x^2$ 仍在代码围栏内\n正文有 $y=1$'),
    true,
    'leaving a blockquote must end its unclosed fence instead of hiding later prose math',
  );
  assert.equal(containsMathFormula('> ```md\n> $x^2$ 仍在代码围栏内\n> ```\n$y=1$'), true);
  // Previously repeated unclosed openers rescanned the tail: this remains linear.
  const hostile = '\\['.repeat(12000) + '$ '.repeat(12000);
  assert.equal(containsMathFormula(hostile), false);
});

test('TTS fallback reads fractions, roots, powers and Greek symbols', () => {
  assert.match(latexMathToSpeech('\\frac{a+b}{c}'), /c分之括号a加b括号/);
  assert.equal(latexMathToSpeech('x^2'), 'x的平方');
  assert.equal(latexMathToSpeech('\\sqrt{x^2+y^2}'), '根号x的平方加y的平方');
  assert.match(latexMathToSpeech('\\alpha\\le\\beta'), /阿尔法小于等于贝塔/);
  assert.match(latexMathToSpeech('\\operatorname{sgn}(p)'), /符号函数.*p.*右括号/);
});

test('display Markdown outside formulas remains intact for TTS, not replaced', () => {
  assert.equal(prepareFallbackSpeechText('**观察**：当 $x>0$ 时成立。'), '观察：当 x大于0 时成立。');
});

test('display lecture script and TTS read script are separate serializable fields', () => {
  const beat = {
    targetCardId: 'cofactor',
    pose: 'explaining' as const,
    bubble: '代数余子式 $A_{ij}=(-1)^{i+j}M_{ij}$。',
    ttsScript: '代数余子式，A下标ij，等于负一的i加j次方乘M下标ij。',
    ttsScriptSignature: 'provider/model/low:model',
  };
  const fromFocus = narrationBeatsFromFocus({ pose: 'explaining', targetCardId: 'cofactor', narrationBeats: [beat] });
  assert.equal(fromFocus[0].bubble, beat.bubble);
  assert.equal(fromFocus[0].ttsScript, beat.ttsScript);
  assert.equal(fromFocus[0].ttsScriptSignature, beat.ttsScriptSignature);
  const saved = JSON.parse(JSON.stringify({ focus: { pose: 'explaining', narrationBeats: fromFocus, ttsBubble: null } }));
  assert.equal(saved.focus.narrationBeats[0].bubble.includes('$A_{ij}'), true);
  assert.equal(saved.focus.narrationBeats[0].ttsScript.includes('$'), false);
  assert.notEqual(saved.focus.narrationBeats[0].bubble, saved.focus.narrationBeats[0].ttsScript);
});

test('safe TTS fallback always returns speakable non-placeholder text for hostile fragments', () => {
  const odd = '求 $\\frac{$ 与 `$bad` 的值';
  const spoken = safePrepareFallbackSpeechText(odd);
  assert.equal(typeof spoken, 'string');
  assert.ok(spoken.length > 0);
  assert.ok(!spoken.includes('公式'));
  assert.equal(safePrepareFallbackSpeechText('x^2').includes('公式'), false);
});

test('TTS fallback summarizes visualization and code fence bodies instead of reading JSON or Mermaid syntax', () => {
  const raw = [
    '请先看图示。',
    '```echarts',
    '{"series":[{"data":[1,2,3],"type":"bar"}],"xAxis":{"data":["secretKey"]}}',
    '```',
    '中间说明保留。',
    '```mermaid',
    'flowchart TD',
    'A[隐藏节点] --> B[隐藏边]',
    '```',
    '```mathboard',
    '{"objects":[{"latex":"x^2+y^2"}]}',
    '```',
    '```python',
    'print("不应朗读的代码")',
    '```',
    '最后复习。',
  ].join('\n');
  const speech = prepareFallbackSpeechText(raw);
  assert.match(speech, /请先看图示/);
  assert.match(speech, /此处是一幅数据图表/);
  assert.match(speech, /中间说明保留/);
  assert.match(speech, /此处是一幅流程图/);
  assert.match(speech, /此处是一幅数学画板图示/);
  assert.match(speech, /此处是一段代码示例/);
  assert.match(speech, /最后复习/);
  for (const secret of ['secretKey', 'series', 'flowchart TD', '隐藏节点', '隐藏边', 'objects', 'latex', '不应朗读', 'x^2+y^2']) {
    assert.ok(!speech.includes(secret), `speech leaked fenced body marker: ${secret} => ${speech}`);
  }
});

test('voice-off auto-play scales reading time across long multi-page narration instead of compressing it to 24s', () => {
  // Nineteen display pages (~80 CJK characters each), as in the real §2.2 lesson.
  const narration = '学'.repeat(19 * 80);
  const totalMs = estimateNarrationMs(narration);
  assert.ok(totalMs > 24_000 * 5, `multi-page narration must not be capped at 24s, got ${totalMs}`);
  assert.ok(totalMs / 19 > 10_000, `each page needs comfortable reading time, got ${Math.round(totalMs / 19)}ms`);
  // A simple long page scales naturally; a short page keeps the 3.5s floor.
  assert.ok(estimateNarrationMs('学'.repeat(800)) > 100_000);
  assert.equal(estimateNarrationMs('短'), 3500);
});
