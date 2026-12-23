import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

test('full overrides system reduce while reduced keeps only opacity feedback and off stays frozen', () => {
  const css = fs.readFileSync(new URL('../src/styles/index.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /prefers-reduced-motion:\s*no-preference/, 'base transitions/dialog animations must not be hidden from explicit full');
  const buttonRule = css.match(/button:not\(:disabled\)[\s\S]*?transition:[\s\S]*?rotate var\(--motion-jj-fast\)/);
  assert.ok(buttonRule, 'button transition base rule exists');
  assert.ok(buttonRule.index! < css.indexOf('@media (prefers-reduced-motion: reduce)'), 'button transitions live outside the system media gate');

  // Synchronous theme readers (notably the 3D SVG background) must see final colors.
  for (const rule of css.matchAll(/transition(?:-property)?:\s*([^;]+);/g)) {
    assert.doesNotMatch(rule[1], /\b(?:all|color|background|border|shadow|fill|stroke|filter)\b/);
  }
  assert.match(css, /:where\(\.transition-colors, \.transition-shadow\) \{ transition-property: none;/);
  const motion = fs.readFileSync(new URL('../src/utils/motion.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(motion, /clipPath|startViewTransition/);
  assert.match(motion, /!origin \|\| prefersReducedMotion\(\)/);
  assert.match(motion, /control\.animate\?\.\(\{ opacity: \[0\.92, 1\] \}, \{ duration: motionDuration\('base'\)/);
  const reducedStart = css.indexOf("html[data-motion='reduced'] *,");
  const reducedEnd = css.indexOf('}', reducedStart);
  assert.ok(reducedStart > 0 && reducedEnd > reducedStart);
  const reduced = css.slice(reducedStart, reducedEnd);
  assert.match(reduced, /transition-property:\s*opacity !important;/);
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
  assert.match(system, /transition-property:\s*opacity !important;/);

  const spinner = css.indexOf('html:not([data-jj-capturing]) .animate-spin');
  assert.ok(spinner > reducedStart && spinner > offStart && spinner > systemStart, 'functional spinner remains the final motion override');
});

test('motion durations follow the M3 step scale and panel cleanup reads the CSS exit duration', () => {
  const read = (path: string) => fs.readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');
  const css = read('styles/index.css');
  const durations = [...css.matchAll(/--motion-jj-([\w-]+): (\d+)ms;/g)];
  assert.ok(durations.length >= 6);
  for (const [, name, value] of durations) assert.equal(Number(value) % 50, 0, name);
  assert.match(css, /--ease-jj-out: var\(--ease-jj-decel\);/);
  assert.match(css, /--motion-jj-base: 200ms;/);
  assert.match(css, /--motion-jj-fast: 150ms;/);
  assert.doesNotMatch(css, /(?:animation:|--animate-[\w-]+:)\s+\w+ \d+ms\b/);
  const motion = read('utils/motion.ts');
  assert.match(motion, /exitMs \?\? motionDuration\('fast'\)/);
  assert.match(motion, /setTimeout\(\(\) => setMounted\(false\), delay\)/);
  for (const file of ['App.tsx', 'components/SlideEditorView.tsx', 'components/RetryBanner.tsx', 'utils/motion.ts']) {
    assert.doesNotMatch(read(file), /usePresence\([^\n]+, \d+\)/);
  }
});
