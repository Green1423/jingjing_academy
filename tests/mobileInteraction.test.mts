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
