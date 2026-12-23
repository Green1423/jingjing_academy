import assert from 'node:assert/strict';
import { test } from 'node:test';
import { requestCamera } from '../src/utils/requestCamera.ts';

function delayedCamera() {
  let stops = 0;
  let grant!: (value: MediaStream) => void;
  const stream = new Promise<MediaStream>(resolve => { grant = resolve; });
  return {
    open: () => stream,
    grant: () => grant({ getTracks: () => [{ stop: () => stops++ }] } as unknown as MediaStream),
    stops: () => stops,
  };
}

test('cancelled and timed-out camera requests release late tracks exactly once', async () => {
  for (const cancel of [true, false]) {
    const controller = new AbortController();
    const camera = delayedCamera();
    const result = requestCamera(camera.open, controller.signal, cancel ? 60000 : 2);
    if (cancel) controller.abort();
    await assert.rejects(result, cancel ? {name:'AbortError'} : /超时/);
    camera.grant();
    await Promise.resolve();
    assert.equal(camera.stops(), 1);
  }
});

test('camera handoff leaves the active preview in control and does not mask denial', async () => {
  const camera = delayedCamera();
  const controller = new AbortController();
  const result = requestCamera(camera.open, controller.signal);
  camera.grant();
  const stream = await result;
  controller.abort();
  assert.equal(camera.stops(), 0);
  stream.getTracks()[0].stop();
  assert.equal(camera.stops(), 1);
  await assert.rejects(requestCamera(async () => { throw Error('denied'); }, new AbortController().signal), /denied/);
});