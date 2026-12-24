import assert from 'node:assert/strict';
import test from 'node:test';
import { createStore } from 'zustand/vanilla';
import { createRetryActions } from '../src/store/actions/retryActions.ts';
import type { AcademyStore } from '../src/store/types.ts';

function fixture() {
  const store = createStore<AcademyStore>((set, get) => ({
    doc: { id: 'one' },
    toastMessage: null, retryPrompt: null, retryBusy: false,
    isRunning: false, conciergeRunning: false, isTtsSpeaking: false,
    ...createRetryActions({ set, get }),
  } as AcademyStore));
  return { get: store.getState, set: store.setState, ...store.getState() };
}

test('retry consumes the banner and its error before calling the action, including the second TTS failure', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { get, showToast, offerRetry, retryLastAction } = fixture();
  const finish = Promise.withResolvers<void>();
  let calls = 0;
  showToast('TTS API 回退本地朗读');
  const retry = offerRetry('重试语音朗读（TTS）', async () => {
    calls++;
    assert.equal(get().retryPrompt, null);
    assert.equal(get().toastMessage, null);
    assert.equal(get().retryBusy, true);
    await finish.promise;
  });
  showToast('TTS 合成失败，且当前设备 WebView 不支持系统朗读', retry.id);
  const pending = retryLastAction(retry.id);
  assert.equal(get().retryPrompt, null);
  assert.equal(get().toastMessage, null);
  assert.equal(get().retryBusy, true);
  await retryLastAction(retry.id);
  assert.equal(calls, 1);
  finish.resolve();
  await pending;
  assert.equal(get().retryBusy, false);
  assert.equal(get().retryPrompt, null);
});

test('same-text failure gets a fresh id and a full toast lifetime, even after a stale double tap', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { get, showToast, offerRetry, retryLastAction } = fixture();
  const chat = { turnKey: 's', assistantId: 'a' };
  let calls = 0;
  const fail = () => {
    showToast('请求失败');
    return offerRetry('重新发送这条消息', async () => {
      if (++calls === 1) fail();
    }, chat);
  };
  const original = fail();
  t.mock.timers.tick(3100);
  await retryLastAction(original.id);
  const next = get().retryPrompt!;
  assert.notEqual(next.id, original.id);
  assert.deepEqual(next.chat, chat);
  await retryLastAction(original.id);
  assert.equal(calls, 1);
  t.mock.timers.tick(3199);
  assert.equal(get().toastMessage, '请求失败');
  t.mock.timers.tick(1);
  assert.equal(get().toastMessage, null);
  assert.equal(get().retryPrompt, next);
  await retryLastAction(next.id);
  assert.equal(calls, 2);
  assert.equal(get().retryPrompt, null);
});

test('blocked retries keep both notices and subsequent clipboard confirmations stay independent', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { get, set, showToast, offerRetry, retryLastAction, clearRetry } = fixture();
  let calls = 0;
  showToast('识别失败');
  const retry = offerRetry('重新转写语音', async () => { calls++; });
  for (const lock of ['isRunning', 'conciergeRunning', 'isTtsSpeaking', 'retryBusy']) {
    set({ [lock]: true });
    await retryLastAction(retry.id);
    assert.equal(get().retryPrompt, retry);
    assert.equal(get().toastMessage, '识别失败');
    set({ [lock]: false });
  }
  assert.equal(calls, 0);
  showToast('已复制');
  await retryLastAction(retry.id);
  assert.equal(calls, 1);
  assert.equal(get().toastMessage, '已复制');
  const unrelated = offerRetry('重试先前操作', async () => {});
  await retryLastAction(unrelated.id);
  assert.equal(get().toastMessage, '已复制');
  offerRetry('另一操作', async () => {});
  clearRetry();
  assert.equal(get().retryPrompt, null);
  assert.equal(get().toastMessage, '已复制');
});

test('unexpected failures restore a fresh action unless dismissed, superseded or reset', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(console, 'warn', () => {});
  for (const reason of ['throw', 'dismiss', 'newer', 'reset']) {
    const { get, set, showToast, offerRetry, retryLastAction, clearRetry } = fixture();
    const pause = Promise.withResolvers<void>();
    const chat = { turnKey: 's', assistantId: 'a' };
    const retry = offerRetry('继续下一步讲解', () => pause.promise, chat);
    const pending = retryLastAction(retry.id);
    if (reason === 'dismiss') clearRetry();
    if (reason === 'reset') set({ retryBusy: false, retryPrompt: null });
    if (reason === 'newer') {
      showToast('模型刷新失败');
      offerRetry('刷新模型列表', async () => {});
      showToast('迟到的旧错误', retry.id);
    }
    pause.reject(new Error('network'));
    await pending;
    assert.equal(get().retryBusy, false);
    if (reason === 'throw') {
      assert.notEqual(get().retryPrompt?.id, retry.id);
      assert.equal(get().retryPrompt?.run, retry.run);
      assert.deepEqual(get().retryPrompt?.chat, chat);
      assert.match(get().toastMessage!, /失败/);
    } else if (reason === 'newer') {
      assert.equal(get().retryPrompt?.label, '刷新模型列表');
      assert.equal(get().toastMessage, '模型刷新失败');
    } else {
      assert.equal(get().retryPrompt, null);
      assert.equal(get().toastMessage, null);
    }
  }
});

test('settling a previous notebook retry cannot unlock another retry', async () => {
  const { get, set, offerRetry, retryLastAction } = fixture();
  const old = Promise.withResolvers<void>(), current = Promise.withResolvers<void>();
  const first = retryLastAction(offerRetry('old', () => old.promise).id);
  set({ retryBusy: false, retryPrompt: null, doc: { ...get().doc, id: 'two' } });
  const second = retryLastAction(offerRetry('new', () => current.promise).id);
  old.resolve();
  await first;
  assert.equal(get().retryBusy, true);
  current.resolve();
  await second;
  assert.equal(get().retryBusy, false);
});
