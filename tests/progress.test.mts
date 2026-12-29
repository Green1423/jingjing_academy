import assert from 'node:assert/strict';
import test from 'node:test';

import { buildTopicLaunchPrompt, summarizeProgress } from '../src/utils/progress.ts';
import {
  mergeOverviewFromTurn,
  snapshotOverviewMergeBase,
} from '../src/utils/overviewMerge.ts';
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

  // Hub Progress card keeps the UI clean: teachingRequirements are appended to launch prompts
  // and never displayed inside ProgressSection.
  const progressCard = fs.readFileSync(
    new URL('../src/components/hub/ProgressSection.tsx', import.meta.url),
    'utf8',
  );
  assert.doesNotMatch(progressCard, /teachingRequirements/);
  assert.doesNotMatch(progressCard, /教务处教学需求/);
  assert.doesNotMatch(progressCard, /教学需求/);
});

test('mergeOverviewFromTurn preserves concurrent topic additions/edits and teachingRequirements across overlapping turns', () => {
  const baseDoc = {
    title: 'C++ 程序设计',
    teachingRequirements: null as string | null,
    topics: [
      { id: 'topic-1', title: '第1~2章', completed: 0, total: 8, status: 'not-started' as const },
      { id: 'topic-2', title: '第3章', completed: 0, total: 7, status: 'not-started' as const },
      { id: 'topic-3', title: '第4章', completed: 0, total: 6, status: 'not-started' as const },
      { id: 'topic-4', title: '第5章', completed: 0, total: 6, status: 'not-started' as const },
      { id: 'topic-5', title: '第6章', completed: 0, total: 6, status: 'not-started' as const },
    ],
    focusLessons: [],
    schedules: [],
  };
  const base = snapshotOverviewMergeBase(baseDoc);

  // Live store concurrently received 教务处's teachingRequirements + a new chapter 7.
  const liveDoc = {
    ...baseDoc,
    teachingRequirements: '以第1~6章课件为准',
    topics: [
      ...baseDoc.topics,
      { id: 'topic-6', title: '第7章', completed: 0, total: 5, status: 'not-started' as const },
    ],
  };

  // System Concierge started from `base` and only updated topic-2 & topic-3 (still has null teachingRequirements and topics 1..5).
  const incoming = {
    ...baseDoc,
    topics: baseDoc.topics.map((t) =>
      t.id === 'topic-2'
        ? { ...t, completed: 6, status: 'needs-work' as const }
        : t.id === 'topic-3'
          ? { ...t, completed: 5, status: 'needs-work' as const }
          : t,
    ),
  };

  const { overview, nextBase } = mergeOverviewFromTurn(base, liveDoc, incoming);
  assert.equal(overview.teachingRequirements, '以第1~6章课件为准');
  assert.deepEqual(
    overview.topics.map((t) => [t.id, t.completed]),
    [
      ['topic-1', 0],
      ['topic-2', 6],
      ['topic-3', 5],
      ['topic-4', 0],
      ['topic-5', 0],
      ['topic-6', 0],
    ],
  );

  // A second canvas-mutated event in the same turn (e.g. schedule update) keeps concurrent live edits intact.
  const second = mergeOverviewFromTurn(nextBase, overview, incoming);
  assert.equal(second.overview.topics.length, 6);
  assert.equal(second.overview.teachingRequirements, '以第1~6章课件为准');

  const conciergeActions = fs.readFileSync(
    new URL('../src/store/actions/conciergeActions.ts', import.meta.url),
    'utf8',
  );
  assert.match(conciergeActions, /mergeOverviewFromTurn\(/);
});
