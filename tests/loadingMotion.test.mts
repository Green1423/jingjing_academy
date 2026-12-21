import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

test('indeterminate loading spinners stay alive when animation is reduced or off, but freeze for capture', () => {
  const css = fs.readFileSync(new URL('../src/styles/index.css', import.meta.url), 'utf8');
  const rule = /html:not\(\[data-jj-capturing\]\) \.animate-spin\s*\{([^}]+)\}/.exec(css);
  assert.ok(rule, 'functional spinner override must exist');
  assert.match(rule[1], /animation-duration:\s*1s\s*!important;/);
  assert.match(rule[1], /animation-iteration-count:\s*infinite\s*!important;/);
  assert.ok(css.lastIndexOf(rule[0]) > css.lastIndexOf("@media (prefers-reduced-motion: reduce)"));
  assert.ok(css.indexOf("[data-jj-capturing] *") < css.indexOf(rule[0]), 'capture freeze must precede the spinner exception');
  assert.match(css, /html\[data-jj-capturing\] \*,[\s\S]*?animation:\s*none\s*!important;/);
});
