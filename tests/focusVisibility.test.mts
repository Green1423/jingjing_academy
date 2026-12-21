import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

test('keyboard focus rings are unconditional and not hidden behind prefers-reduced-motion', () => {
  const css = fs.readFileSync(new URL('../src/styles/index.css', import.meta.url), 'utf8');
  const start = css.indexOf('input:focus-visible,');
  assert.ok(start > 0);
  const block = css.slice(start, css.indexOf("@media (prefers-reduced-motion: no-preference) {", start));
  assert.match(block, /textarea:focus-visible,[\s\S]*?select:focus-visible\s*\{[\s\S]*?outline: 2px solid var\(--md-sys-color-primary\);[\s\S]*?outline-offset: 1px;[\s\S]*?box-shadow: 0 0 0 2px var\(--md-sys-color-focus-ring\);/);
  assert.match(block, /:where\(button, a\[href\], summary, \[role='button'\], \[tabindex\]\):focus-visible\s*\{[\s\S]*?outline: 2px solid var\(--md-sys-color-primary\);[\s\S]*?outline-offset: 2px;/);
  assert.equal((css.match(/input:focus-visible,/g) ?? []).length, 1);
  assert.equal((css.match(/box-shadow: 0 0 0 2px var\(--md-sys-color-focus-ring\);/g) ?? []).length, 1);
});
