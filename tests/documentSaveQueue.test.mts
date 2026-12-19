import assert from 'node:assert/strict';
import test from 'node:test';

import { createLatestSaveQueue } from '../src/api/documentSaveQueue.ts';

test('latest-wins save queue serializes writes and collapses snapshots made during an in-flight write', async () => {
  const writes: string[] = [];
  let releaseFirst!: () => void;
  const firstGate = new Promise<void>((resolve) => { releaseFirst = resolve; });
  const queue = createLatestSaveQueue<string>({
    write: async (value) => {
      writes.push(value);
      if (value === 'a') await firstGate;
    },
    delayMs: 1,
    onError: () => assert.fail('unexpected write failure'),
  });
  const first = queue.enqueue('a');
  await new Promise((resolve) => setTimeout(resolve, 8));
  assert.deepEqual(writes, ['a']);
  const second = queue.enqueue('b');
  const third = queue.enqueue('c');
  releaseFirst();
  assert.deepEqual(await Promise.all([first, second, third]), [true, true, true]);
  assert.deepEqual(writes, ['a', 'c']);
});

test('coalesced burst makes one write and reports failure without rejecting callers', async () => {
  const writes: string[] = [];
  const errors: unknown[] = [];
  const queue = createLatestSaveQueue<string>({
    write: async (value) => {
      writes.push(value);
      if (value === 'bad') throw new Error('disk full');
    },
    delayMs: 8,
    onError: (error) => errors.push(error),
  });
  const p1 = queue.enqueue('old');
  const p2 = queue.enqueue('bad');
  assert.deepEqual(await Promise.all([p1, p2]), [false, false]);
  assert.deepEqual(writes, ['bad']);
  assert.equal(errors.length, 1);
  assert.deepEqual(await queue.enqueue('recovered'), true);
  assert.deepEqual(writes, ['bad', 'recovered']);
});

test('flush bypasses debounce and waits for the last snapshot', async () => {
  const writes: string[] = [];
  const queue = createLatestSaveQueue<number>({
    write: async (value) => { writes.push(String(value)); },
    delayMs: 5000,
    onError: () => assert.fail('unexpected write failure'),
  });
  const saved = queue.enqueue(7);
  await queue.flush();
  assert.equal(await saved, true);
  assert.deepEqual(writes, ['7']);
});

test('bounded retry recovers transient write failures without surfacing an error', async () => {
  const writes: string[] = [];
  const errors: unknown[] = [];
  let failuresLeft = 2;
  const queue = createLatestSaveQueue<string>({
    write: async (value) => {
      writes.push(value);
      if (failuresLeft-- > 0) throw new Error('transient fs busy');
    },
    delayMs: 0,
    maxRetries: 2,
    retryDelayMs: 1,
    onError: (error) => errors.push(error),
  });
  assert.equal(await queue.enqueue('latest'), true);
  assert.deepEqual(writes, ['latest', 'latest', 'latest']);
  assert.deepEqual(errors, []);
});

test('persistent failure exhausts retries then notifies once and keeps recovery writable', async () => {
  const writes: string[] = [];
  const errors: unknown[] = [];
  const queue = createLatestSaveQueue<string>({
    write: async (value) => {
      writes.push(value);
      if (value === 'bad') throw new Error('disk full');
    },
    delayMs: 0,
    maxRetries: 2,
    retryDelayMs: 1,
    onError: (error) => errors.push(error),
  });
  assert.equal(await queue.enqueue('bad'), false);
  assert.deepEqual(writes, ['bad', 'bad', 'bad']);
  assert.equal(errors.length, 1);
  assert.equal(await queue.enqueue('recovered'), true);
  assert.deepEqual(writes.slice(-1), ['recovered']);
});
