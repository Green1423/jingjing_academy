import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

test('full overrides system reduce while explicit reduced keeps color feedback and off stays frozen', () => {
  const css = fs.readFileSync(new URL('../src/styles/index.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /prefers-reduced-motion:\s*no-preference/, 'base transitions/dialog animations must not be hidden from explicit full');
  const buttonRule = css.match(/button:not\(:disabled\)[\s\S]*?transition:[\s\S]*?rotate var\(--motion-jj-fast\)/);
  assert.ok(buttonRule, 'button transition base rule exists');
  assert.ok(buttonRule.index! < css.indexOf('@media (prefers-reduced-motion: reduce)'), 'button transitions live outside the system media gate');

  const reducedStart = css.indexOf("html[data-motion='reduced'] *,");
  const reducedEnd = css.indexOf('}', reducedStart);
  assert.ok(reducedStart > 0 && reducedEnd > reducedStart);
  const reduced = css.slice(reducedStart, reducedEnd);
  assert.match(reduced, /transition-property:\s*color,\s*background-color,\s*border-color/);
  assert.match(reduced, /transition-duration:\s*var\(--motion-jj-fast\) !important/);
  assert.doesNotMatch(reduced, /transform|translate|scale|rotate/);

  const offStart = css.indexOf("html[data-motion='off'] *,");
  const offEnd = css.indexOf('}', offStart);
  const off = css.slice(offStart, offEnd);
  assert.match(off, /transition-duration:\s*0\.001ms !important/);
  assert.doesNotMatch(off, /transition-property:\s*color/);

  const systemStart = css.indexOf("@media (prefers-reduced-motion: reduce)");
  const system = css.slice(systemStart);
  assert.match(system, /html\[data-motion='system'\] \*/);
  assert.match(system, /html:not\(\[data-motion\]\) \*/);
  assert.doesNotMatch(system, /html:not\(\[data-motion='full'\]\)/, 'system media rule must not suppress explicit full');
  assert.match(system, /animation-duration:\s*0\.001ms !important/);
  assert.match(system, /transition-property:\s*color,\s*background-color/);

  const spinner = css.indexOf('html:not([data-jj-capturing]) .animate-spin');
  assert.ok(spinner > reducedStart && spinner > offStart && spinner > systemStart, 'functional spinner remains the final motion override');
});
