import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

test('branch breadcrumb returns exactly one level up and no explicit 返回主线 button remains', () => {
  const root = new URL('../', import.meta.url);
  const topbar = fs.readFileSync(new URL('src/components/TopBar.tsx', root), 'utf8');
  const back = topbar.slice(topbar.indexOf('data-testid="hierarchy-back"'), topbar.indexOf('<span className="hidden sm:inline text-[var(--md-sys-color-outline-variant)]">', topbar.indexOf('data-testid="hierarchy-back"')));
  assert.match(back, /if \(branchParent\) void openSession\(branchParent\.id, \{ preserveChrome: true \}\);/);
  assert.match(back, /else openNotebookHub\(\);/);
  assert.match(back, /branchParent \? `返回上一级/);
  assert.match(back, /branchParent\?\.title \?\? doc\.title/);
  assert.ok(!topbar.includes('返回主线'));
  assert.ok(!topbar.includes('teaching-branch-back'));
  const gate = fs.readFileSync(new URL('src/utils/stepGenerationGate.ts', root), 'utf8');
  assert.ok(!gate.includes('返回主线'));
  assert.match(gate, /返回上一级/);
});
