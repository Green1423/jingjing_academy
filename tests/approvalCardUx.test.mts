import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const read = (path: string) => fs.readFileSync(new URL(path, import.meta.url), 'utf8');

test('approval command panel uses a theme-aware outline instead of light-theme-invisible white border', () => {
  const card = read('../src/components/CommandApprovalCard.tsx');
  assert.doesNotMatch(card, /border-white\/10/);
  assert.match(card, /rounded-xl border border-\[var\(--md-sys-color-outline-variant\)\] p-2\.5 space-y-1/);
});

test('approval card refreshes a visible countdown every second and clears its interval', () => {
  const card = read('../src/components/CommandApprovalCard.tsx');
  assert.match(card, /const updateCountdown = \(\) => setCountdownTick\(\(tick\) => tick \+ 1\);/);
  assert.match(card, /const timer = window\.setInterval\(updateCountdown, 1000\);/);
  assert.match(card, /return \(\) => window\.clearInterval\(timer\);/);
  assert.match(card, /\}, \[requestId, expiresAt\]\);/);
  assert.match(card, /const remainingSeconds = requestId\s*\? Math\.max\(0, Math\.ceil\(\(expiresAt - Date\.now\(\)\) \/ 1000\)\)\s*: 0;/);
  assert.match(card, /data-testid="approval-countdown"/);
  assert.match(card, /remainingSeconds > 0 \? `约 \$\{remainingSeconds\} 秒后超时` : '即将超时'/);
  assert.match(card, /aria-label=\{`距离超时约 \$\{remainingSeconds\} 秒`\}/);
});
