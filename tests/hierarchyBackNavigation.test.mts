import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

test('branch breadcrumb returns exactly one level up and no explicit 返回主线 button remains', () => {
  const root = new URL('../', import.meta.url);
  const topbar = fs.readFileSync(new URL('src/components/TopBar.tsx', root), 'utf8');
  const back = topbar.slice(topbar.indexOf('data-testid="hierarchy-back"'), topbar.indexOf('</button>', topbar.indexOf('data-testid="hierarchy-back"')));
  assert.match(back, /if \(branchParentId\) void openSession\(branchParentId, \{ preserveChrome: true \}\);/);
  assert.match(back, /else openNotebookHub\(\);/);
  assert.match(back, /branchParentId \? `返回上一级/);
  assert.match(back, /branchParentTitle \?\? docTitle/);
  assert.ok(!topbar.includes('返回主线'));
  assert.ok(!topbar.includes('teaching-branch-back'));
  const gate = fs.readFileSync(new URL('src/utils/stepGenerationGate.ts', root), 'utf8');
  assert.ok(!gate.includes('返回主线'));
  assert.match(gate, /返回上一级/);
});

test('top bar preserves pane access while moving rename and inference settings into More', () => {
  const read = (file: string) => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
  const bar = read('src/components/TopBar.tsx');
  const css = read('src/styles/index.css');
  assert.match(bar, /<header [^>]*flex-wrap/);
  assert.doesNotMatch(bar, /<header [^>]*overflow-hidden/);
  assert.match(css, /@container topbar \(width < 52rem\)[\s\S]*?jj-topbar-more \{ display: grid; \}/);
  // Visual pills follow the Step toolbar. The transparent hit target stays 48 × 48.
  assert.match(css, /:is\(\.jj-topbar, \.jj-board-actions\) button::after \{[^}]*min-width: 48px;[^}]*min-height: 48px;/);
  assert.doesNotMatch(css, /\.jj-topbar(?: button)?\s*\{[^}]*(?:--jj-target: 3rem|min-height: 48px)/);
  for (const pane of ['chat', 'stage']) {
    assert.ok(bar.includes("aria-pressed={mobileSessionPane === '" + pane + "'}"));
  }
  const more = bar.slice(bar.indexOf('data-testid="topbar-more"'), bar.indexOf('</SafePopoverContent>'));
  assert.match(more, /aria-label="更多"[\s\S]*?radix-popover-content-available-height[\s\S]*?titleEditor[\s\S]*?修改会话名称[\s\S]*?setModelAndEffort[\s\S]*?ReasoningEffortSlider/);
  assert.match(bar, /aria-label="会话名称"/);
  assert.match(bar, /aria-label="进入 Step 讲解"/);
});
