import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { createConciergeDeltaBatcher } from '../src/utils/conciergeDeltaBatcher.ts';

test('Concierge deltas coalesce per frame while preserving text/reasoning timeline order', () => {
  const frames = new Map<number, (time: number) => void>();
  const previousRaf = globalThis.requestAnimationFrame;
  const previousCancel = globalThis.cancelAnimationFrame;
  let seq = 0;
  globalThis.requestAnimationFrame = ((callback: (time: number) => void) => {
    frames.set(++seq, callback);
    return seq;
  }) as typeof requestAnimationFrame;
  globalThis.cancelAnimationFrame = ((id: number) => {
    frames.delete(id);
  }) as typeof cancelAnimationFrame;
  try {
    let assistant = {
      id: 'assistant-1', role: 'assistant', text: '', reasoning: '', timeline: [], createdAt: '',
    } as any;
    let renders = 0;
    const batcher = createConciergeDeltaBatcher((updater) => {
      renders++;
      assistant = updater([assistant])[0];
    }, assistant.id);

    batcher.push('reasoning', 'r1');
    batcher.push('reasoning', 'r2');
    batcher.push('text', 't1');
    batcher.push('reasoning', 'r3');
    batcher.push('text', 't2');
    batcher.push('text', 't3');
    assert.equal(frames.size, 1, 'all deltas in one frame share one scheduled callback');
    assert.equal(renders, 0, 'no store projection before the frame runs');

    const first = [...frames.entries()][0];
    frames.delete(first[0]);
    first[1](performance.now());
    assert.equal(renders, 1);
    assert.equal(assistant.reasoning, 'r1r2r3');
    assert.equal(assistant.text, 't1t2t3');
    assert.deepEqual(
      assistant.timeline.map((entry: any) => `${entry.kind}:${entry.text}`),
      ['reasoning:r1r2', 'text:t1', 'reasoning:r3', 'text:t2t3'],
    );

    batcher.push('text', 't4');
    assert.equal(frames.size, 1);
    batcher.flush();
    assert.equal(renders, 2);
    assert.equal(assistant.text, 't1t2t3t4');
    assert.equal(frames.size, 0, 'flush cancels its pending scheduled frame');
    batcher.flush();
    assert.equal(renders, 2, 'idempotent flush with an empty buffer');
  } finally {
    if (previousRaf === undefined) delete (globalThis as any).requestAnimationFrame;
    else globalThis.requestAnimationFrame = previousRaf;
    if (previousCancel === undefined) delete (globalThis as any).cancelAnimationFrame;
    else globalThis.cancelAnimationFrame = previousCancel;
  }
});

test('both Concierge stream paths use the frame batcher and flush before non-delta handling and settlement', () => {
  const source = fs.readFileSync(new URL('../src/store/actions/conciergeActions.ts', import.meta.url), 'utf8');
  assert.equal((source.match(/createConciergeDeltaBatcher\(append(?:ToTarget|Sys), assistantId\)/g) ?? []).length, 2);
  assert.equal((source.match(/deltaBatcher\.push\(ev\.type === 'reasoning-delta'/g) ?? []).length, 2);
  assert.equal((source.match(/deltaBatcher\.flush\(\)/g) ?? []).length, 8);
  assert.doesNotMatch(source, /text: m\.text \+ ev\.delta|reasoning: \(m\.reasoning \?\? ''\) \+ ev\.delta/);
});
