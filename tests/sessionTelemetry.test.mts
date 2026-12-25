import assert from 'node:assert/strict';
import test from 'node:test';
import { formatTelemetry } from '../src/utils/format.ts';

const blank = {
  turnCount:1, stepCount:0, totalTokens:0, tokensPerSec:0, cacheHitPct:0,
  contextUsagePct:0, provider:'test', model:'test', reasoningEffort:'max' as const,
};

test('missing measurements are distinct from real zeros and small context usage', () => {
  const empty = formatTelemetry(blank);
  assert.equal(empty.tokens, '待统计');
  assert.equal(empty.cache, '—');
  assert.equal(empty.context, '—');
  assert.equal(formatTelemetry({...blank, stepCount:1}).tokens,'未返回用量');
  const measured = formatTelemetry({...blank, stepCount:1, totalTokens:100, tokensPerSec:0.4, contextUsagePct:0.1});
  assert.equal(measured.cache,'0%');
  assert.equal(measured.context,'<1%');
  assert.equal(measured.speed,'<1 tok/s');
});

test('a step without usage identifies the source of the previous measurement', () => {
  const stats = {...blank, stepCount:8, usageStep:8, totalTokens:160661, tokensPerSec:174.46, cacheHitPct:86.75, contextUsagePct:16.07};
  const current = formatTelemetry(stats);
  assert.equal(current.tokens,'160.7K tok');
  assert.equal(current.speed,'174 tok/s');
  assert.equal(current.cache,'87%');
  assert.equal(current.context,'16%');
  assert.equal(formatTelemetry({...stats,stepCount:9}).tokens,'第 8 步 160.7K tok');
});
