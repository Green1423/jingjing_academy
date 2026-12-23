import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const read = (path: string) => fs.readFileSync(new URL(path, import.meta.url), 'utf8');

test('exam paper sidebar is vertically reachable on narrow touch screens and still scrollable on desktop', () => {
  const exam = read('../src/components/ExamBankView.tsx');
  assert.match(exam, /p-3 overflow-y-auto overscroll-contain touch-pan-y max-h-56 md:max-h-none/);
  assert.doesNotMatch(exam, /md:overflow-y-auto max-h-56/);
});

test('Composer file pickers open synchronously inside the menu selection gesture', () => {
  const composer = read('../src/components/UnifiedComposer.tsx');
  for (const ref of ['cameraInputRef', 'imageInputRef', 'fileInputRef']) {
    assert.match(composer, new RegExp(`onSelect=\\{\\(\\) => \\{\\s*${ref}\\.current\\?\\.click\\(\\);\\s*\\}\\}`));
  }
  assert.doesNotMatch(composer, /setTimeout\(\(\) => (?:camera|image|file)InputRef\.current\?\.click\(\)/);
});

test('icon-only composer controls expose explicit accessible names in every state', () => {
  const composer = read('../src/components/UnifiedComposer.tsx');
  for (const label of [
    '添加图片或文件',
    '正在请求麦克风权限',
    '停止录音并转文字',
    '开始语音输入',
    '停止当前生成',
    '发送消息',
    '关闭资料选择',
  ]) {
    assert.ok(
      composer.includes(`aria-label="${label}"`) ||
      composer.includes(`? '${label}'`) ||
      composer.includes(`: '${label}'`),
      label,
    );
  }
});

test('app shell consumes all four display safe-area insets with zero desktop fallback', () => {
  const css = read('../src/styles/index.css');
  const app = read('../src/App.tsx');
  const html = read('../index.html');
  assert.match(html, /name="viewport" content="width=device-width, initial-scale=1\.0, viewport-fit=cover"/);
  assert.match(app, /className="jj-safe-area-frame w-full h-\[100dvh\]/);
  for (const side of ['top', 'right', 'bottom', 'left']) {
    assert.match(css, new RegExp(`\\.jj-safe-area-frame[\\s\\S]*?padding-${side}: env\\(safe-area-inset-${side}, 0px\\);`));
  }
  assert.match(css, /\.jj-safe-area-frame\s*\{[\s\S]*?box-sizing: border-box;/);
});

test('composer pickers remain mounted but cannot receive invisible keyboard focus', () => {
  const source = read('../src/components/UnifiedComposer.tsx');
  const files = [...source.matchAll(/<input\s+ref=\{(\w+InputRef)\}\s+type="file"[^>]*?\s+hidden\s+onChange=/g)];
  assert.deepEqual(files.map(m => m[1]), ['cameraInputRef', 'imageInputRef', 'fileInputRef']);
  assert.match(files[0][0], /capture="environment"/);
});

test('setting labels belong to the focusable switch, select and discrete slider thumb', () => {
  const settings = (name: string) => read('../src/components/settings/' + name + '.tsx');
  for (const [file, label] of [['AccountTab', 'compat'], ['SpeechTab', 'autoRead'], ['SpeechTab', 'cache'], ['DefaultModelSection', 'model']]) {
    assert.ok(settings(file).includes('id={' + label + 'Label}'));
    assert.ok(settings(file).includes('aria-labelledby={' + label + 'Label}'));
  }
  const control = settings('SettingsSwitch');
  assert.match(control, /<Switch.Root\s+\{\.\.\.props\}/);
  assert.match(control, /border-2 border-\[var\(--md-sys-color-outline\)\]/);
  assert.match(control, /<Switch.Thumb[^>]*on-surface-variant[^>]*on-primary/);
  const slider = read('../src/components/ReasoningEffortSlider.tsx');
  assert.match(slider, /<Slider.Thumb\s+aria-labelledby=\{labelId\}\s+aria-valuetext=\{EFFORT_FULL_LABELS\[current\]\}/);
  assert.match(slider, /aria-pressed=\{active\}/);
});

test('first launch and replay use a modal focus scope with named, reachable step controls', () => {
  const tour = read('../src/components/OnboardingTour.tsx');
  assert.match(tour, /<Dialog.Root open=\{open\}[^]*?<Dialog.Portal>\{tour\}/);
  assert.match(tour, /<Dialog.Content\s+onOpenAutoFocus=[^]*?nextRef\.current\?\.focus\(\)[^]*?onCloseAutoFocus=/);
  assert.match(tour, /root.inert = true;[^]*?root.inert = wasInert/);
  assert.match(tour, /<Dialog.Title[^]*?<Dialog.Description/);
  assert.match(tour, /aria-current=\{dotIndex === index \? 'step' : undefined\}[^]*?inline-flex h-8 w-6/);
  assert.doesNotMatch(tour, /window.addEventListener\('keydown'/);
});

test('coarse pointers get distinct search, composer and React Flow targets on short and tall screens', () => {
  const css = read('../src/styles/index.css');
  assert.match(read('../src/components/UnifiedComposer.tsx'), /jj-composer-actions/);
  assert.match(read('../src/components/StageSearch.tsx'), /jj-stage-search/);
  assert.match(css, /\.jj-composer-actions button \{ min-height: 48px; min-width: 48px;/);
  assert.match(css, /\.jj-stage-search input \{ height: 48px; padding-right: 48px;/);
  assert.match(css, /\.jj-stage-search button \{ width: 48px; height: 48px;/);
  assert.match(css, /\.react-flow__controls-button \{\s+width: 48px;\s+height: 48px;/);
  assert.match(css, /@media \(pointer: coarse\) and \(max-height: 540px\)[\s\S]*?react-flow__controls \{ flex-direction: row;/);
  assert.match(css, /\.react-flow__controls-button:focus-visible \{[^}]*outline-offset: -4px/);
});
