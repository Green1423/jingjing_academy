import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { createTurnDelivery, nextLaunches } from '../src/api/turnDelivery.ts';
import { createPrefetchTracker, prefetchBlocked, teachingConfigKey } from '../src/utils/prefetchLifecycle.ts';

const scope = { notebookId: 'n', sessionId: 's', turnKey: 'session:n:s', revision: 4, stepCount: 3, prompt: '继续' };
const queued = { notebookId: 'n', sessionId: 's', turnKey: scope.turnKey, baseCanvasRev: 4, nextStepNumber: 4, jobId: 9, state: 'queued' };
const read = (path) => fs.readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');

test('ack restores missing queued, ignores old jobs, wrong view and phase regression', () => {
  const records = [];
  const tracker = createPrefetchTracker(scope, update => records.push(update));
  tracker.receive({ ...queued, jobId: 8, state: 'failed' });
  assert.equal(tracker.acknowledge(queued), true);
  for (const patch of [{ jobId: 8 }, { jobId: 10 }, { turnKey: 'other' }, { notebookId: 'other' },
    { sessionId: 'other' }, { baseCanvasRev: 5 }, { nextStepNumber: 3 }]) {
    tracker.receive({ ...queued, ...patch, state: 'failed' });
  }
  for (const state of ['ready', 'queued', 'consumed', 'consumed', 'failed', 'ready']) tracker.receive({ ...queued, state });
  assert.deepEqual(records.map(r => r.state), ['queued', 'ready', 'consumed']);
  assert.ok(records.every(r => r.prompt === scope.prompt && r.jobId === 9));
});

test('terminal before ack, including no queued event, cannot leave loading or resurrect ready', () => {
  for (const state of ['failed', 'discarded', 'consumed']) {
    const records = [];
    const tracker = createPrefetchTracker(scope, update => records.push(update.state));
    tracker.receive({ ...queued, state });
    tracker.receive({ ...queued, state: 'ready' });
    tracker.receive(queued);
    assert.deepEqual(records, []);
    assert.equal(tracker.acknowledge(queued), true);
    assert.equal(tracker.acknowledge(queued), false);
    tracker.receive(queued);
    assert.deepEqual(records, [state]);
  }
  const tracker = createPrefetchTracker(scope, () => assert.fail());
  assert.equal(tracker.acknowledge({ ...queued, baseCanvasRev: 3 }), false);
  assert.equal(tracker.acknowledge(null), false);
});

test('teaching projection tracks budget, skills, model and effort independently of TTS', () => {
  const cfg = { model: 'A', provider: 'X', reasoningEffort: 'max', selectiveSkills: ['math'], maxOutputTokens: 42 };
  const base = teachingConfigKey(cfg);
  assert.equal(teachingConfigKey({ ...cfg, ttsScriptProvider: 'test', ttsScriptModel: 'x', ttsScriptReasoningEffort: 'low' }), base);
  for (const patch of [{model:'B'}, {provider:'Y'}, {reasoningEffort:'high'}, {contextWindow:1024},
    {maxOutputTokens:45}, {selectiveSkills:['geometry']}, {prefetchNextStep:false}]) {
    assert.notEqual(teachingConfigKey({ ...cfg, ...patch }), base);
  }
  assert.doesNotMatch(read('store/actions/appActions.ts'), /prefetchNeedsEnable|prefetchNextStep: true/);
});

test('automatic advance and idle scheduling share the same retry fence and wait for listener and writes', () => {
  for (const failures of [0, 1, 2, 3, 4]) {
    assert.equal(prefetchBlocked(failures, true, 2), true);
    assert.equal(prefetchBlocked(failures, false, 2), failures > 2);
  }
  const controller = read('components/StepAutoController.tsx');
  assert.equal(controller.match(/prefetchBlocked\(/g)?.length, 3);
  assert.match(controller, /observerReady\.current, api\.flushDocumentSaves\(\), api\.flushRuntimeConfig\(\)[\s\S]*?await api\.prefetchNextStep/);
  assert.match(controller, /if \(prefetchActivePartsRef\.current\?\.tracker !== tracker\) return;\s*if \(status === 'started'/);
  assert.doesNotMatch(controller, /isTransientSkip|String\(error\)/);
});

test('Next flushes user row, honours Stop before IPC, and projects the commit revision into either view', () => {
  const send = read('store/actions/sendPromptAction.ts');
  assert.match(send, /if \(isNextStep\) \{[\s\S]*?api\.flushDocumentSaves\(\)[\s\S]*?streamingMsgByTurn\[turnKey\] !== assistantId[\s\S]*?if \(!saved\)[\s\S]*?await api\.runAgentTurn/);
  assert.equal(send.match(/Math\.max\(patched\.doc\.revision, mergedSnapshot\.canvasRev\)/g)?.length, 2);
  assert.match(send, /case 'error':\s*finishFailedTurn\(ev\.message\)/);
  assert.match(send, /const finishFailedTurn[\s\S]*?isViewingOrigin\(s\)[\s\S]*?isNextStep \? \{\s*autoAdvanceStep: false/);
  assert.match(send, /case 'turn-finished': \{\s*if \(turnFailed\) \{[^}]+break;\s*\}[\s\S]*?if \(!wasViewing\)/);
  assert.match(send, /\(ev: RuntimeEvent\) => \{\s+if \(!ownsStream\(\)\) return/);
});

test('Stop claims a pending launch synchronously and never releases a replacement', () => {
  const first = nextLaunches.reserve('a');
  const other = nextLaunches.reserve('b');
  nextLaunches.cancel('a');
  const replacement = nextLaunches.reserve('a');
  assert.equal(first(), false);
  assert.equal(other(), true);
  assert.equal(replacement(), true);
  assert.equal(replacement(), false);
  const pending = nextLaunches.reserve('c');
  nextLaunches.cancel(null);
  assert.equal(pending(), false);
  assert.match(read('api/kernel.ts'), /nextLaunches.cancel\(turnKey\);\s*await invoke\('cancel_agent_turn'/);
});

test('a fast command reply cannot release a stream before delayed channel events', async () => {
  const delivered = [];
  const delivery = createTurnDelivery(event => delivered.push(event));
  delivery.receive('turn-started');
  const ack = delivery.drain(3).then(() => delivered.push('released'));
  await Promise.resolve();
  assert.deepEqual(delivered, ['turn-started']);
  delivery.receive('step-committed');
  delivery.receive('turn-finished');
  await ack;
  assert.deepEqual(delivered, ['turn-started', 'step-committed', 'turn-finished', 'released']);
  const stopped = createTurnDelivery(() => assert.fail());
  await stopped.drain(0);
  const broken = createTurnDelivery(() => { throw Error('local UI'); });
  broken.receive('delta');
  await assert.rejects(broken.drain(1), /教学事件处理失败/);
  assert.match(read('api/kernel.ts'), /channel.onmessage = delivery.receive;[\s\S]*await delivery.drain\(sent\)/);
});

test('lost broadcasts use a shared watch and never echo a prompt over the event bus', () => {
  const controller = read('components/StepAutoController.tsx');
  assert.match(controller, /api.waitPrefetchChange\(update.jobId, update.state\)[\s\S]*?tracker.receive\(record \?\?/);
  assert.match(read('api/kernel.ts'), /prefetchWaiters.get\(key\)[\s\S]*?invoke<PrefetchRecord \| null>\('wait_prefetch_change'[\s\S]*?prefetchWaiters.delete\(key\)/);
  assert.match(read('types/prefetch.ts'), /Omit<PrefetchUpdate, 'prompt'>/);
  assert.match(read('../src-tauri/crates/kernel-runtime/src/turn.rs'), /retry.is_none\(\) && images.as_ref\(\).is_none_or\(Vec::is_empty\)[\s\S]*?try_apply_prefetched_turn/);
  for (const action of ['sendPromptAction', 'conciergeActions']) {
    assert.match(read('store/actions/' + action + '.ts'), /revision: s.doc.revision \+ newlySaved.length/);
  }
});

test('reopening the same session cannot release a newer hold or reset reading on slider edits', () => {
  const open = read('store/actions/sessionActions.ts');
  assert.match(open, /openingSession.get\(get\) !== opening/);
  assert.match(open, /openingSession.get\(get\) === opening[\s\S]*?prefetchHold: false/);
  const controller = read('components/StepAutoController.tsx');
  const deps = controller.slice(controller.indexOf('}, effectiveMs);'), controller.indexOf('// 「一键完成全图」loop'));
  assert.doesNotMatch(deps, /docRevision,/);
  assert.match(controller, /advanceTimer = window.setTimeout\(triggerNextStep, 0\)/);
});
