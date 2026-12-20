import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const root = process.cwd();
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');
function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? tsxFiles(full) : name.endsWith('.tsx') ? [full] : [];
  });
}

test('every referenced M3 color role is defined and no raw status palette remains', () => {
  const css = read('src/styles/index.css');
  const theme = read('src/theme/m3Theme.ts');
  const defined = new Set([
    ...Array.from(css.matchAll(/--md-sys-color-[a-z0-9-]+(?=\s*:)/g), (m) => m[0]),
    ...Array.from(theme.matchAll(/--md-sys-color-[a-z0-9-]+/g), (m) => m[0]),
  ]);
  const missing: string[] = [];
  for (const file of [path.join(root, 'src/styles/index.css'), path.join(root, 'src/App.tsx'), ...tsxFiles(path.join(root, 'src/components'))]) {
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(/--md-sys-color-[a-z0-9-]+/g)) {
      if (!defined.has(match[0])) missing.push(`${path.relative(root, file)}: ${match[0]}`);
    }
  }
  assert.deepEqual(missing, []);
  for (const role of [
    'error', 'on-error', 'error-container', 'on-error-container',
    'secondary', 'on-secondary', 'secondary-container', 'on-secondary-container',
    'outline', 'on-tertiary-container', 'focus-ring', 'scrim', 'inverse-on-surface',
  ]) {
    assert.ok(defined.has(`--md-sys-color-${role}`), role);
  }
  const rawPalette = /(emerald|amber|red|rose|purple|blue|sky|orange|yellow|green|cyan|indigo|violet|fuchsia|pink|lime|teal|slate|gray|zinc|neutral|stone)-\d{2,3}/;
  for (const file of tsxFiles(path.join(root, 'src/components'))) {
    assert.ok(!rawPalette.test(readFileSync(file, 'utf8')), `raw status palette in ${path.relative(root, file)}`);
  }
});

test('M3 motion and compositor guardrails prevent global scale/blur/all-property regressions', () => {
  const css = read('src/styles/index.css');
  assert.ok(!/^\s*button:not\(:disabled\):active,\s*$/m.test(css), 'button press scale must be opt-in only');
  assert.match(css, /\.jj-press-scale:not\(:disabled\):active/);
  assert.match(css, /--ease-jj-spatial-fast:/);
  assert.match(css, /--ease-jj-effects-fast:/);
  const sources = [...tsxFiles(path.join(root, 'src/components')), path.join(root, 'src/App.tsx')];
  for (const file of sources) {
    const text = readFileSync(file, 'utf8');
    assert.ok(!/\btransition-all\b/.test(text), `transition-all in ${path.relative(root, file)}`);
    assert.ok(!/\bbackdrop-blur(?:-[a-z0-9[\]-]+)?\b/.test(text), `backdrop filter in ${path.relative(root, file)}`);
    assert.ok(!/\banimate-pulse\b/.test(text), `untracked Tailwind pulse in ${path.relative(root, file)}`);
  }
  assert.match(css, /\.jj-live-pulse\s*\{/);
  assert.match(css, /\.jj-deferred-item\s*\{[\s\S]*content-visibility:\s*auto/);
  assert.ok(!read('index.html').includes('user-scalable=no'), 'pinch zoom must not be globally disabled');
});

test('native Android theme bridge is release-safe and keeps dark mode in sync', () => {
  const native = read('src-tauri/gen/android/app/src/main/java/com/jingjing/academy/MainActivity.kt');
  assert.match(native, /if \(BuildConfig\.DEBUG\)[\s\S]*setWebContentsDebuggingEnabled\(true\)/);
  assert.match(native, /addJavascriptInterface\(ThemeBridge\(\), "JingjingAndroidTheme"\)/);
  assert.match(native, /fun setDarkMode\(dark: Boolean\)/);
  assert.match(native, /override fun onPostResume\(\)/);
  assert.match(native, /themeBridgeAttached/);
  assert.match(native, /bridgeHandler\.postDelayed\(bridgeRetry, 100\)/);
  assert.match(native, /#faf9f6/);
  assert.match(read('src/theme/m3Theme.ts'), /JingjingAndroidTheme/);
  assert.match(read('src/theme/m3Theme.ts'), /\/Android\/i\.test\(navigator\.userAgent\)/);
});
