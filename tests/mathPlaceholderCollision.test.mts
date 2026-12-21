import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { uniqueMathPlaceholderPrefix } from '../src/utils/mathPlaceholderTokens.ts';

const component = fs.readFileSync(new URL('../src/components/MathMarkdown.tsx', import.meta.url), 'utf8');

test('user-authored legacy E000T/E000B markers cannot be selected as MathMarkdown token delimiters', () => {
  const oldInline = '\uE000T0\uE001';
  const oldBlock = '\uE000B0\uE001';
  const source = `${oldInline} prose and formula $x^2$ plus ${oldBlock}`;
  for (const kind of ['T', 'B'] as const) {
    const prefix = uniqueMathPlaceholderPrefix(source, kind);
    assert.equal(source.includes(prefix), false);
    assert.notEqual(prefix, oldInline.slice(0, -2));
    assert.notEqual(prefix, oldBlock.slice(0, -2));
  }
  assert.notEqual(uniqueMathPlaceholderPrefix('same source', 'T'), uniqueMathPlaceholderPrefix('same source', 'B'));
});

test('placeholder prefix remains deterministic and advances if a user source contains earlier prefixes', () => {
  let source = '';
  for (let index = 0; index < 4; index += 1) {
    const candidate = uniqueMathPlaceholderPrefix(source, 'T');
    assert.equal(source.includes(candidate), false);
    source += `\uE000\uE003JJT${'\uE004'.repeat(index)}\uE002`;
  }
  const prefix = uniqueMathPlaceholderPrefix(source, 'T');
  assert.equal(source.includes(prefix), false);
  assert.equal(prefix, '\uE000\uE003JJT\uE004\uE004\uE004\uE004\uE002');
  assert.equal(uniqueMathPlaceholderPrefix(source, 'T'), prefix);

  const restored = `tokens ${prefix}0\uE001 ${prefix}1\uE001 and literal \uE000T0\uE001`
    .replace(new RegExp(`${prefix}(\\d+)\uE001`, 'g'), (_m, index) => `<span data-math="${index}">ok</span>`);
  assert.match(restored, /<span data-math="0">ok<\/span>/);
  assert.match(restored, /<span data-math="1">ok<\/span>/);
  assert.ok(restored.includes('\uE000T0\uE001'), 'legacy author text must stay literal');
});

test('MathMarkdown uses the per-source prefixes for both block detection and inline/block restoration', () => {
  assert.match(component, /const tokenPrefix = uniqueMathPlaceholderPrefix\(line, 'T'\)/);
  assert.match(component, /return `\$\{tokenPrefix\}\$\{idx\}\\uE001`/);
  assert.match(component, /return `\\n\$\{blockPrefix\}\$\{idx\}\\uE001\\n`/);
  assert.match(component, /new RegExp\(`\$\{tokenPrefix\}\(\\\\d\+\)\\uE001`, 'g'\)/);
  assert.match(component, /new RegExp\(`\^\$\{blockPrefix\}\(\\\\d\+\)\\uE001\$`\)/);
  assert.match(component, /new RegExp\(`\$\{blockPrefix\}\(\\\\d\+\)\\uE001`, 'g'\)/);
  assert.doesNotMatch(component, /\\uE000T\(\\d\+\)\\uE001|\\uE000B\(\\d\+\)\\uE001/);
});
