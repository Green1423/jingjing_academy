import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const read = (file: string) => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');

test('Windows WebView2 delivers pinch to the boards while native page zoom stays disabled', () => {
  const source = read('src-tauri/src/lib.rs');
  const run = source.slice(source.indexOf('pub fn run() {'), source.indexOf('.expect("error while running'));
  assert.match(run, /#\[cfg\(target_os = "windows"\)\][\s\S]*?\.config_mut\(\)[\s\S]*?\.label == "main"[\s\S]*?\.zoom_hotkeys_enabled = true;/);
  assert.match(run, /get_webview_window\("main"\)[\s\S]*?\.with_webview\([\s\S]*?SetIsZoomControlEnabled\(false\)/);
  assert.match(run, /\.run\(context\)/);
  const main = read('src/main.tsx');
  assert.match(main, /isTauriRuntime\(\) && .*Windows/);
  assert.match(main, /event\.ctrlKey && event\.cancelable && !event\.defaultPrevented\) event\.preventDefault\(\)/);
  assert.match(main, /addEventListener\('wheel', preventPagePinch, \{ passive: false \}\)/);
  assert.doesNotMatch(main, /stop(?:Immediate)?Propagation/);
});
