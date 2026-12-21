import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const source = fs.readFileSync(new URL('src/utils/domMorph.ts', root), 'utf8');
const component = fs.readFileSync(new URL('src/components/MathMarkdown.tsx', root), 'utf8');

test('streaming paragraph growth reconciles DOM instead of replacing the whole container', () => {
  assert.match(component, /morphHtmlIntoElement\(container, html\)/);
  assert.doesNotMatch(component, /container\.innerHTML\s*=/);
  assert.match(component, /html\.startsWith\(previous\)/);
  assert.match(component, /insertAdjacentHTML\('beforeend', html\.slice\(previous\.length\)\)/);
});

test('morphing reuses matching nodes, updates text in place, and preserves hydrated inputs', () => {
  assert.match(source, /if \(existing\.nodeType === Node\.TEXT_NODE \|\| existing\.nodeType === Node\.COMMENT_NODE\)/);
  assert.match(source, /existing\.nodeValue !== incoming\.nodeValue\) existing\.nodeValue = incoming\.nodeValue/);
  assert.match(source, /existingParent\.replaceChild\(incoming\.cloneNode\(true\), existing\)/);
  assert.match(source, /existingParent\.removeChild\(existing\)/);
  assert.match(source, /if \(element\.hasAttribute\('data-jj-diagram'\)\) return 'diagram'/);
  assert.match(source, /if \(element\.hasAttribute\('data-jj-mathboard'\)\) return 'mathboard'/);
  assert.match(source, /a\.getAttribute\('data-jj-source'\) === b\.getAttribute\('data-jj-source'\)/);
  assert.match(source, /if \(sameHydrationInput\(existing, incoming\)\)/);
});
