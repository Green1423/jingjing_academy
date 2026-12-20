import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);
  const linear = channels.map((value) =>
    value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrast(foreground: string, background: string): number {
  const [bright, dark] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (bright + 0.05) / (dark + 0.05);
}

test('light tertiary and mastery clear WCAG AA on paper and tonal chips', () => {
  const source = readFileSync('src/theme/m3Theme.ts', 'utf8');
  const lightBranch = source.slice(source.lastIndexOf('} else {'));
  assert.match(lightBranch, /'--md-sys-color-tertiary', '#805300'/);
  assert.match(lightBranch, /'--md-sys-color-mastery', '#2f6448'/);
  for (const background of ['#faf9f6', '#e7e9e4', '#e1e3de']) {
    assert.ok(contrast('#805300', background) >= 4.5, `tertiary on ${background}`);
    assert.ok(contrast('#2f6448', background) >= 4.5, `mastery on ${background}`);
  }
  assert.ok(contrast('#3b2600', '#f0e6d2') >= 4.5);
  assert.ok(contrast('#ffe0a3', '#282a2c') >= 4.5);
});
