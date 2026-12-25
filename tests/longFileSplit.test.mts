import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { CHART_CATEGORIES, CHART_TYPES } from '../src/utils/chartTemplates.ts';

const read = (relative: string) => fs.readFileSync(new URL(`../${relative}`, import.meta.url), 'utf8');
const lines = (relative: string) => read(relative).replace(/\n$/, '').split('\n').length;

test('chart option dispatcher stays split into chart-family builders', () => {
  const entry = read('src/utils/diagram/chartOptions.ts');
  assert.ok(lines('src/utils/diagram/chartOptions.ts') < 200);
  assert.match(entry, /buildCartesianExtraChartOption/);
  assert.match(entry, /buildRelationshipChartOption/);
  assert.match(entry, /buildBarVariantChartOption/);
  assert.match(entry, /buildPieGaugeChartOption/);
  assert.match(entry, /buildStatisticalChartOption/);
  assert.match(entry, /buildCartesianChartOption/);
  assert.doesNotMatch(entry, /if \(type === 'pie'\)/);
  for (const family of [
    'cartesianExtras',
    'relationships',
    'barVariants',
    'pieGauge',
    'statistical',
    'cartesian',
  ]) {
    const filename = `src/utils/diagram/chartOptions.${family}.ts`;
    assert.ok(lines(filename) < 800, `${family} should remain a focused builder module`);
    assert.match(read(filename), /export function build\w+ChartOption\(ctx: ChartOptionContext\)/);
  }
});

test('chart category catalog is aggregated from ordered family modules', () => {
  assert.equal(CHART_TYPES.length, 23);
  assert.ok(lines('src/utils/chartTemplates.ts') < 300);
  assert.ok(lines('src/utils/chartCategoryCatalog.ts') < 40);
  const expected = [
    'bar', 'line', 'pie', 'scatter',
    'radar', 'gauge', 'funnel', 'heatmap',
    'hierarchy', 'river', 'candlestick', 'boxplot', 'graph', 'sankey', 'tree',
    'parallel', 'calendar', 'lines', 'map', 'custom',
  ];
  assert.deepEqual(CHART_CATEGORIES.map((category) => category.id), expected);
  for (const family of ['cartesian', 'proportion', 'relationships', 'advanced']) {
    const filename = `src/utils/chartCategoryCatalog.${family}.ts`;
    assert.ok(lines(filename) < 500, `${family} catalog should stay concise`);
    assert.match(read(filename), /export const CHART_CATEGORY_\w+_GROUPS: ChartCategoryOption\[\]/);
  }
  const subtypeIds = CHART_CATEGORIES.flatMap((category) => category.subtypes.map((subtype) => subtype.id));
  assert.equal(new Set(subtypeIds).size, subtypeIds.length, 'subtype ids stay unique across split catalogs');
});

test('large editor views delegate menus and helpers to focused modules', () => {
  const board = read('src/components/MathBoardView.tsx');
  assert.ok(lines('src/components/MathBoardView.tsx') < 1550);
  assert.match(board, /<MathBoardActionMenu/);
  assert.doesNotMatch(board, /data-testid="mb-export-png"/);
  const menu = read('src/components/mathboard/MathBoardActionMenu.tsx');
  assert.ok(lines('src/components/mathboard/MathBoardActionMenu.tsx') < 300);
  assert.match(menu, /data-testid="mb-export-png"/);
  assert.match(menu, /onToggleSnapKind/);

  const note = read('src/components/NoteEditorView.tsx');
  assert.ok(lines('src/components/NoteEditorView.tsx') < 1500);
  assert.match(note, /from '\.\/noteEditorSupport'/);
  assert.doesNotMatch(note, /function measureCaretPoint/);
  const support = read('src/components/noteEditorSupport.tsx');
  assert.ok(lines('src/components/noteEditorSupport.tsx') < 250);
  assert.match(support, /export function measureCaretPoint/);
  assert.match(support, /export function computeCompletionPlacement/);
  assert.match(support, /export function ToolButton/);
});
