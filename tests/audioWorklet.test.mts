import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { startWavRecording } from '../src/utils/audio.ts';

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

test('WAV recording stop drains an in-flight batch and flushed tail before closing and encoding', async () => {
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const originalAudioContext = Object.getOwnPropertyDescriptor(globalThis, 'AudioContext');
  const originalAudioWorkletNode = Object.getOwnPropertyDescriptor(globalThis, 'AudioWorkletNode');
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  let createdNode: MockAudioWorkletNode | null = null;
  let trackStops = 0;
  let sourceDisconnects = 0;
  let contextCloses = 0;
  let contextResumes = 0;

  class MockPort {
    static acknowledge = true;
    flushPosts = 0;
    onmessage: ((event: { data: unknown }) => void) | null = null;
    postMessage(data: unknown) {
      if (data !== 'flush') return;
      this.flushPosts += 1;
      if (!MockPort.acknowledge) return;
      // Simulate already-posted batches followed by the processor's tail and
      // acknowledgement. Delivery is asynchronous, as on a real message port.
      queueMicrotask(() => {
        this.onmessage?.({ data: new Float32Array(2048).fill(0.25) });
        this.onmessage?.({ data: new Float32Array(100).fill(0.5) });
        this.onmessage?.({ data: 'flushed' });
      });
    }
  }
  class MockAudioWorkletNode {
    port = new MockPort();
    disconnects = 0;
    constructor() { createdNode = this; }
    connect() {}
    disconnect() { this.disconnects += 1; }
  }
  class MockAudioContext {
    sampleRate = 16000;
    destination = {};
    state: string = 'suspended';
    audioWorklet = { addModule: async (_url: string) => undefined };
    async resume() {
      contextResumes += 1;
      this.state = 'running';
    }
    createMediaStreamSource() {
      return { connect() {}, disconnect() { sourceDisconnects += 1; } };
    }
    close() { contextCloses += 1; return Promise.resolve(); }
  }
  const setGlobal = (name: string, value: unknown) => {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  };
  try {
    setGlobal('navigator', {
      mediaDevices: {
        getUserMedia: async () => ({ getTracks: () => [{ stop: () => { trackStops += 1; } }] }),
      },
    });
    setGlobal('AudioContext', MockAudioContext);
    setGlobal('AudioWorkletNode', MockAudioWorkletNode);
    setGlobal('document', { baseURI: 'https://local.test/' });
    setGlobal('window', { setTimeout, clearTimeout });

    const handle = await startWavRecording();
    assert.equal(handle.engine, 'AudioWorklet');
    assert.equal(contextResumes, 1, 'a suspended AudioContext must be resumed before capture');
    assert.ok(createdNode);
    const node = createdNode as MockAudioWorkletNode;
    // One complete batch was already delivered before the user pressed stop.
    node.port.onmessage?.({ data: new Float32Array(1024).fill(0.25) });
    const firstStop = handle.stop();
    assert.equal(handle.stop(), firstStop);
    assert.equal(contextCloses, 0, 'context must stay open while the flush handshake is pending');
    const wav = await firstStop;
    assert.equal(trackStops, 1);
    assert.equal(sourceDisconnects, 1);
    assert.equal(node.disconnects, 1);
    assert.equal(contextCloses, 1);
    assert.equal(node.port.onmessage, null);
    const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
    assert.equal(String.fromCharCode(...wav.slice(0, 4)), 'RIFF');
    assert.equal(String.fromCharCode(...wav.slice(8, 12)), 'WAVE');
    assert.equal(view.getUint32(24, true), 16000);
    assert.equal(view.getUint16(22, true), 1);
    assert.equal(view.getUint32(40, true) / 2, 1024 + 2048 + 100);
    assert.equal(view.getInt16(44, true), Math.trunc(0.25 * 0x7fff));
    assert.equal(view.getInt16(44 + (3172 - 1) * 2, true), Math.trunc(0.5 * 0x7fff));
    assert.equal(handle.stop(), firstStop);
    await firstStop;
    assert.equal(contextCloses, 1, 'idempotent stop must not close the context twice');

    // A stuck/missing ack must not leave recording and microphone resources
    // open forever: after the bounded timeout cleanup still runs and already
    // drained complete batches can be encoded.
    MockPort.acknowledge = false;
    createdNode = null;
    const silentHandle = await startWavRecording();
    assert.equal(silentHandle.engine, 'AudioWorklet');
    assert.ok(createdNode);
    const silentNode = createdNode as MockAudioWorkletNode;
    silentNode.port.onmessage?.({ data: new Float32Array(1600).fill(0.125) });
    const timeoutStart = Date.now();
    const silentWav = await silentHandle.stop();
    const timeoutElapsed = Date.now() - timeoutStart;
    assert.ok(timeoutElapsed >= 100 && timeoutElapsed < 1000, `unexpected flush timeout ${timeoutElapsed}ms`);
    assert.equal(silentNode.port.flushPosts, 1);
    assert.equal(trackStops, 2);
    assert.equal(sourceDisconnects, 2);
    assert.equal(silentNode.disconnects, 1);
    assert.equal(contextCloses, 2);
    assert.equal(silentNode.port.onmessage, null);
    assert.equal(new DataView(silentWav.buffer).getUint32(40, true) / 2, 1600);
  } finally {
    for (const [name, descriptor] of [
      ['navigator', originalNavigator],
      ['AudioContext', originalAudioContext],
      ['AudioWorkletNode', originalAudioWorkletNode],
      ['document', originalDocument],
      ['window', originalWindow],
    ] as const) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete (globalThis as Record<string, unknown>)[name];
    }
  }
});

test('recording indicator hides engine diagnostics and resumes a suspended capture context before sampling', () => {
  const composer = fs.readFileSync(new URL('../src/components/UnifiedComposer.tsx', import.meta.url), 'utf8');
  assert.match(composer, /\? '正在聆听语音\.\.\.'/);
  assert.doesNotMatch(composer, /正在聆听语音\.\.\. \[\$\{recordingEngine/);
  const audio = fs.readFileSync(new URL('../src/utils/audio.ts', import.meta.url), 'utf8');
  assert.match(audio, /if \(audioCtx\.state === 'suspended'\) \{[\s\S]{0,700}?await Promise\.race\(\[\s+audioCtx\.resume\(\)/);
  assert.match(audio, /if \(audioCtx\.state === 'suspended'\) \{\s+throw new Error\('音频输入尚未就绪，请再次点击麦克风重试'\);/);
  assert.match(audio, /console\.info\(`\[audio\] WAV capture engine:/);
});

test('a unanswered microphone permission request times out and releases a late-granted stream', async () => {
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let resolvePermission: ((stream: unknown) => void) | null = null;
  let stoppedLateTracks = 0;
  try {
    Object.defineProperty(globalThis, 'navigator', {
      value: {
        mediaDevices: {
          getUserMedia: () => new Promise((resolve) => {
            resolvePermission = resolve;
          }),
        },
      },
      configurable: true,
      writable: true,
    });
    await assert.rejects(
      startWavRecording({ permissionTimeoutMs: 25 }),
      /等待麦克风权限超时/,
    );
    assert.ok(resolvePermission, 'the permission request stayed pending until the timeout');
    resolvePermission!({
      getTracks: () => [{ stop: () => { stoppedLateTracks += 1; } }],
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(stoppedLateTracks, 1, 'a late-granted microphone stream must be closed immediately');
  } finally {
    if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator);
    else delete (globalThis as Record<string, unknown>).navigator;
  }
});

test('composer exposes pending permission state, blocks duplicate requests, and always clears it', () => {
  const composer = fs.readFileSync(new URL('../src/components/UnifiedComposer.tsx', import.meta.url), 'utf8');
  assert.match(composer, /const \[startingRecording, setStartingRecording\] = useState\(false\)/);
  assert.match(composer, /if \(startingRecording\) return;\s+try \{\s+setStartingRecording\(true\);\s+const handle = await startWavRecording\(\);/);
  assert.match(composer, /finally \{\s+if \(mountedRef\.current\) setStartingRecording\(false\);/);
  assert.match(composer, /startingRecording\s+\? '正在请求麦克风权限…'/);
  assert.match(composer, /disabled=\{locked \|\| transcribing \|\| startingRecording\}/);
  assert.match(composer, /transcribing \|\| startingRecording \? \(/);
});
