import assert from 'node:assert/strict';
import test from 'node:test';

import { buildTopicLaunchPrompt, summarizeProgress } from '../src/utils/progress.ts';
import fs from 'node:fs';

test('overall progress counts completed work even when topic status is needs-work', () => {
  const summary = summarizeProgress([
    { completed: 5, total: 6, status: 'needs-work' },
    { completed: 1, total: 6, status: 'needs-work' },
    { completed: 7, total: 7, status: 'strong' },
    { completed: 0, total: 7, status: 'not-started' },
  ]);
  assert.deepEqual(summary, {
    total: 26,
    completed: 13,
    strong: 7,
    needsWork: 6,
    notStarted: 13,
    pct: 50,
  });
  assert.notEqual(summary.pct, 0, 'non-zero chapter completion must never show a zero headline');
});

test('zero completed topics stay at zero while a real strong topic counts', () => {
  assert.equal(summarizeProgress([{ completed: 0, total: 6, status: 'needs-work' }]).pct, 0);
  assert.equal(summarizeProgress([{ completed: 2, total: 3, status: 'strong' }]).pct, 67);
});

test('progress clamps malformed counts and ignores non-finite or empty totals safely', () => {
  const summary = summarizeProgress([
    { completed: 99, total: 4, status: 'strong' },
    { completed: -2, total: 3, status: 'needs-work' },
    { completed: Number.NaN, total: Number.POSITIVE_INFINITY, status: 'not-started' },
  ]);
  assert.deepEqual(summary, {
    total: 7,
    completed: 4,
    strong: 4,
    needsWork: 0,
    notStarted: 3,
    pct: 57,
  });
  assert.equal(summarizeProgress(undefined).pct, 0);
  assert.equal(summarizeProgress([]).total, 0);
});

test('donut retains the real arc length throughout its opacity-only entrance', () => {
  const css = fs.readFileSync(new URL('../src/styles/index.css', import.meta.url), 'utf8');
  const component = fs.readFileSync(new URL('../src/components/hub/ProgressSection.tsx', import.meta.url), 'utf8');
  // Regression: CSS stroke-dasharray: 0 var(--c) won over the SVG presentation
  // attribute, leaving only a round-cap dot even for 15% completed.
  assert.doesNotMatch(css, /@keyframes jjArcDraw/);
  assert.match(css, /\.jj-arc-draw\s*\{\s*animation: jjFadeIn /);
  assert.doesNotMatch(component, /transition-\[width\]/);
  assert.match(component, /scale: `\$\{ratio \/ 100\} 1`/);
  assert.match(css, /\.jj-arc-draw\s*\{[\s\S]*?stroke-dasharray:\s*var\(--arc\)\s+var\(--c\)/);
  assert.equal((component.match(/'--arc'/g) ?? []).length, 2);
  assert.ok(component.includes("'--arc': `${strongLen}px`"));
  assert.ok(component.includes("'--arc': `${needsLen}px`"));
});

test('progress totals share one count-up animation loop instead of scheduling four', () => {
  const motion = fs.readFileSync(new URL('../src/utils/motion.ts', import.meta.url), 'utf8');
  const component = fs.readFileSync(new URL('../src/components/hub/ProgressSection.tsx', import.meta.url), 'utf8');
  assert.match(motion, /export function useCountUpMany\(targets: readonly number\[\], durationMs = 600\): number\[\]/);
  const start = motion.indexOf('export function useCountUpMany');
  const end = motion.indexOf('export function useCountUp(', start);
  assert.ok(start >= 0 && end > start);
  const body = motion.slice(start, end);
  // One initial request plus the recurring request inside the same tick.
  assert.equal((body.match(/requestAnimationFrame\(tick\)/g) ?? []).length, 2);
  assert.match(body, /const next = safeTargets\.map\(\(target, index\) =>/);
  assert.match(component, /const \[shownPct, shownStrong, shownNeedsWork, shownRemaining\] = useCountUpMany\(/);
  assert.doesNotMatch(component, /\buseCountUp\b/);
});

test('buildTopicLaunchPrompt appends notebook-wide and per-topic teaching requirements after the default prompt', () => {
  const base = '请带我学习「第6章：指针与引用」，帮我掌握核心内容并检验我是否真正理解。';
  assert.equal(buildTopicLaunchPrompt({ title: '第6章：指针与引用' }), base);
  assert.equal(buildTopicLaunchPrompt({ title: '第6章：指针与引用', teachingRequirements: '   ' }, ' '), base);

  assert.equal(
    buildTopicLaunchPrompt(
      { title: '第6章：指针与引用' },
      '结合已上传教材例题，偏考研难度。',
    ),
    `${base}\n\n【教务处教学需求】\n结合已上传教材例题，偏考研难度。`,
  );

  assert.equal(
    buildTopicLaunchPrompt(
      {
        title: '第6章：指针与引用',
        teachingRequirements: '重点用内存模型讲清 new/delete 与指针数组陷阱。',
      },
      '结合已上传教材例题，偏考研难度。',
    ),
    `${base}\n\n【教务处教学需求】\n结合已上传教材例题，偏考研难度。\n重点用内存模型讲清 new/delete 与指针数组陷阱。`,
  );

  // Deduplicates when notebook-wide and per-topic requirements are identical.
  assert.equal(
    buildTopicLaunchPrompt(
      { title: '第6章：指针与引用', teachingRequirements: '多做代码易错点辨析' },
      '多做代码易错点辨析',
    ),
    `${base}\n\n【教务处教学需求】\n多做代码易错点辨析`,
  );

  const hub = fs.readFileSync(new URL('../src/components/NotebookHubView.tsx', import.meta.url), 'utf8');
  assert.match(hub, /buildTopicLaunchPrompt\(topic, docTeachingRequirements\)/);
  const ctx = fs.readFileSync(
    new URL('../src/components/contextmenu/resolveContextTarget.ts', import.meta.url),
    'utf8',
  );
  assert.match(ctx, /buildTopicLaunchPrompt\(/);
});
