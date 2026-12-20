import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

test('AudioWorklet batches full frames, flushes the exact remainder, and resumes after flush', () => {
  const source = fs.readFileSync(new URL('../public/audio-capture-worklet.js', import.meta.url), 'utf8');
  const messages: unknown[] = [];
  let processorConstructor: (new (options: unknown) => {
    process: (inputs: Float32Array[][], outputs: Float32Array[][]) => boolean;
  }) | null = null;
  let registeredName = '';
  const port = {
    onmessage: null as ((event: { data: unknown }) => void) | null,
    postMessage(data: unknown, _transfer?: ArrayBuffer[]) {
      messages.push(data);
    },
  };
  class MockAudioWorkletProcessor {
    port = port;
  }
  const sandbox = {
    AudioWorkletProcessor: MockAudioWorkletProcessor,
    Float32Array,
    registerProcessor(name: string, constructor: typeof processorConstructor) {
      registeredName = name;
      processorConstructor = constructor;
    },
  };
  vm.runInNewContext(source, sandbox, { filename: 'audio-capture-worklet.js' });
  assert.equal(registeredName, 'jingjing-pcm-capture');
  assert.ok(processorConstructor);
  const processor = new (processorConstructor as NonNullable<typeof processorConstructor>)({
    processorOptions: { batchSize: 1024 },
  });

  const processSamples = (values: number[]) => {
    const input = new Float32Array(values);
    const output = [new Float32Array(values.length)];
    const alive = processor.process([[input]], [output]);
    assert.equal(alive, true);
    assert.ok(output.every((channel) => [...channel].every((value) => value === 0)));
  };
  const feed = (start: number, length: number) => processSamples(Array.from({ length }, (_, i) => start + i));
  const numericMessages = () => messages.filter((value): value is Float32Array => value instanceof Float32Array);

  feed(0, 1280);
  assert.equal(numericMessages().length, 1);
  assert.equal(numericMessages()[0].length, 1024);
  assert.deepEqual([...numericMessages()[0].slice(0, 3)], [0, 1, 2]);

  assert.ok(port.onmessage);
  port.onmessage({ data: 'flush' });
  assert.equal(numericMessages().length, 2);
  assert.equal(numericMessages()[1].length, 256);
  assert.deepEqual([...numericMessages()[1].slice(0, 3)], [1024, 1025, 1026]);
  assert.equal(messages.at(-1), 'flushed');

  const emitted = numericMessages().flatMap((part) => [...part]);
  assert.equal(emitted.length, 1280);
  assert.deepEqual(emitted, Array.from({ length: 1280 }, (_, i) => i));

  // An already-empty buffer acknowledges flush without emitting a zero-length tail.
  port.onmessage({ data: 'flush' });
  assert.equal(numericMessages().length, 2);
  assert.equal(messages.at(-1), 'flushed');

  // The processor remains usable for a new partial batch after the handshake.
  feed(10000, 100);
  port.onmessage({ data: 'flush' });
  assert.equal(numericMessages().length, 3);
  assert.equal(numericMessages()[2].length, 100);
  assert.deepEqual([...numericMessages()[2].slice(0, 3)], [10000, 10001, 10002]);
});
