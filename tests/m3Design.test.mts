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

test('destructive actions, progress counts and errors keep paired foreground roles', () => {
  const header = read('src/components/hub/HubHeader.tsx');
  const progress = read('src/components/hub/ProgressSection.tsx');
  const attachments = read('src/components/AttachmentDraft.tsx');
  const pair = (role: string) => `bg-[var(--md-sys-color-${role})] text-[var(--md-sys-color-on-${role})]`;
  assert.ok(header.slice(header.indexOf('onClick={onConfirmDelete}')).split('</button>')[0].includes(pair('error')));
  assert.match(attachments, /aria-label=\{`移除 [^]*?hover:bg-\[var\(--md-sys-color-error-container\)\] hover:text-\[var\(--md-sys-color-on-error-container\)\]/);
  for (const role of ['primary', 'error']) {
    assert.ok(progress.includes(pair(role)));
    assert.ok(progress.includes('stroke="var(--md-sys-color-' + role + ')"'));
  }
  for (const file of ['mathboard/MathBoardAlgebraInput', 'mathboard/MathBoardFieldControls', 'mindmap/MindmapInspector']) {
    assert.match(read('src/components/' + file + '.tsx'), /role="alert"[^>]*text-\[var\(--md-sys-color-error\)\]/);
  }
});

test('notebook, composer and algebra prompts use full strength secondary text', () => {
  for (const file of ['NewNotebookView', 'UnifiedComposer', 'mathboard/MathBoardAlgebraInput']) {
    const source = read('src/components/' + file + '.tsx');
    assert.match(source, /placeholder:text-\[var\(--md-sys-color-on-surface-variant\)\](?!\/)/);
    assert.doesNotMatch(source, /placeholder:text-\[var\(--md-sys-color-on-surface-variant\)\]\//);
  }
  assert.match(read('src/components/NewNotebookView.tsx'), /<label[^>]*>\s*<span>笔记本名称（可选）<\/span>\s*<input[^]*?value=\{notebookName\}/);
});

test('new notebook and effort selection use named pressed states and enabled-only state layers', () => {
  const css = read('src/styles/index.css');
  assert.match(css, /\.jj-state-layer:enabled:hover::after \{ opacity: 0\.08;/);
  assert.match(css, /\.jj-state-layer:enabled:focus-visible::after,\s+\.jj-state-layer:enabled:active::after \{ opacity: 0\.12;/);
  const wizard = read('src/components/NewNotebookView.tsx');
  for (const mode of ['empty', 'materials']) assert.ok(wizard.includes("aria-pressed={startMode === '" + mode + "'}"));
  assert.equal(wizard.match(/className=\{modeButton\}/g)?.length, 2);
  assert.match(wizard, /const modeButton = 'jj-state-layer /);
  assert.match(wizard, /data-testid="new-notebook-create"[^]*?className="jj-state-layer /);
  const slider = read('src/components/ReasoningEffortSlider.tsx');
  assert.match(slider, /aria-pressed=\{active\}\s+aria-label=\{EFFORT_FULL_LABELS\[s\]\}/);
  assert.match(slider, /jj-touch-button jj-state-layer/);
  assert.match(css, /\.jj-touch-button \{[^}]*height: 2rem/);
  assert.match(css, /@media \(pointer: coarse\) \{\s*\.jj-touch-button::before \{[^}]*min-height: 48px/);
  assert.doesNotMatch(slider, /pointer-coarse:min-h-\[48px\]/);
});

test('short landscape mode places the compact mode selector alongside the scrollable creation form', () => {
  const wizard = read('src/components/NewNotebookView.tsx');
  assert.match(wizard, /jj-start-options grid grid-cols-2/);
  assert.match(wizard, /jj-new-nb-scroll h-full overflow-y-auto/);
  assert.match(read('src/styles/index.css'), /@media \(orientation: landscape\)[^{]*\(max-height: 540px\) \{\s*\.jj-new-nb-layout \{[^}]*grid-template-columns: minmax\(0,[^;]*minmax\(0,/);
});

test('dialog hierarchy and slide captions use defined, scalable typography and shared tonal elevation', () => {
  const css = read('src/styles/index.css');
  assert.match(css, /--text-jj-title-large: 1\.375rem;/);
  assert.match(css, /--text-jj-headline-small: 1\.5rem;/);
  assert.match(css, /\.jj-dialog-surface \{[^}]*--radius-jj-xl[^}]*--md-sys-color-surface-container-high[^}]*--jj-elevation-3/);
  for (const name of ['OnboardingTour', 'SettingsView', 'ConfirmActionHost']) {
    const c = read('src/components/' + name + '.tsx');
    assert.match(c, /jj-dialog-surface/);
    assert.doesNotMatch(c, /text-jj-21\b/);
  }
  assert.doesNotMatch(read('src/components/slide/SlideFrameStrip.tsx'), /text-jj-8\b/);
});

test('menu, split drawer and safe fixed controls use independent surface and inset roles', () => {
  const css = read('src/styles/index.css');
  assert.match(css, /\.composer-float-shadow \{ box-shadow: var\(--jj-elevation-1\)/);
  assert.match(css, /\.jj-action-menu \{[^}]*--jj-elevation-2/);
  assert.match(css, /\.jj-chat-drawer \{ box-shadow: var\(--jj-elevation-0\)/);
  assert.match(css, /\.jj-board-sheet \{[^}]*safe-area-inset-left[^}]*safe-area-inset-right[^}]*safe-area-inset-bottom/);
  assert.match(css, /\.jj-idle-whale \{[^}]*safe-area-inset-bottom[^}]*safe-area-inset-right/);
  assert.doesNotMatch(read('src/components/UnifiedComposer.tsx'), /shadow-2xl/);
});

test('inverse snackbar uses runtime scheme pairs and fixed dark overlays keep their own foreground', () => {
  const theme = read('src/theme/m3Theme.ts'), css = read('src/styles/index.css');
  for (const name of ['inverse-surface', 'inverse-on-surface', 'inverse-primary', 'on-tertiary', 'on-dark']) {
    assert.ok(css.includes('--md-sys-color-' + name + ':'));
    assert.ok(theme.includes("setProperty('--md-sys-color-" + name + "'"));
  }
  for (const name of ['CreateResourceModal', 'NewNotebookView', 'hub/HubHeader', 'settings/AppearanceTab', 'slide/SlidePresentOverlay', 'slide/SlideStageBlock']) {
    assert.match(read('src/components/' + name + '.tsx'), /--md-sys-color-on-dark/);
  }
  const host = read('src/components/NotificationHost.tsx');
  assert.match(host, /role="status" aria-live="polite" aria-atomic="true"/);
  assert.match(host, /role="alert"/);
  assert.match(host, /inverse-surface[^\n]*inverse-on-surface/);
  assert.match(host, /error-container[^\n]*on-error-container/);
});

test('toast and retry share one safe fixed portal with non-interactive exits', () => {
  const host = read('src/components/NotificationHost.tsx');
  const retry = read('src/components/RetryBanner.tsx');
  const css = read('src/styles/index.css');
  assert.match(read('src/App.tsx'), /<NotificationHost \/>/);
  assert.match(host, /createPortal\([\s\S]*jj-toast-host [^"]*fixed [^"]*pointer-events-none[\s\S]*<RetryBanner \/>[\s\S]*document\.body/);
  assert.match(css, /\.jj-toast-host \{[^}]*safe-area-inset-top[^}]*safe-area-inset-left[^}]*safe-area-inset-right/);
  assert.doesNotMatch(css, /:has\(\.jj-toast\)|jj-collapse-banner/);
  for (const component of [host, retry]) {
    assert.match(component, /usePanelContent\(/);
    assert.match(component, /data-panel="top"/);
    assert.match(component, /pointer-events-auto/);
    assert.match(component, /min-w-0 [^"]*wrap-anywhere/);
  }
  assert.match(retry, /aria-label="关闭重试提示"/);
  assert.match(retry, /retryBusy \|\| isRunning \|\| conciergeRunning \|\| isTtsSpeaking/);
});
