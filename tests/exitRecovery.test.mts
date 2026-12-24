import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { createStore } from 'zustand/vanilla';

const source = new URL('../src/', import.meta.url);
const hooks = registerHooks({
  resolve(id, context, next) {
    if (id.startsWith('@/')) return next(new URL(id.slice(2) + '.ts', source).href, context);
    if (id.startsWith('.') && !id.endsWith('.ts') && context.parentURL?.startsWith(source.href)) {
      return next(id + '.ts', context);
    }
    return next(id, context);
  },
});
const { createSessionActions } = await import('../src/store/actions/sessionActions.ts');
const { createSendPromptAction } = await import('../src/store/actions/sendPromptAction.ts');
const { createConciergeActions } = await import('../src/store/actions/conciergeActions.ts');
const { createStepActions } = await import('../src/store/actions/stepActions.ts');
const { createRetryActions } = await import('../src/store/actions/retryActions.ts');
const { emptyNotebookDocument, createEmptySessionStageData } = await import('../src/store/documentHelpers.ts');
const { flushDocumentSaves } = await import('../src/api/kernel.ts');
hooks.deregister();

function fixture(doc = {
  ...emptyNotebookDocument(), ...createEmptySessionStageData('lesson', '测试'),
  id: 'book', activeSessionId: 'lesson', revision: 2,
  sessions: ['lesson', 'other'].map(id => ({ id, title: id, messages: [], activeStage: 'none' })),
}) {
  return createStore<any>((set, get) => ({
    doc, activeSessionId: 'lesson', viewMode: 'session', chatItems: [],
    runningTurns: {}, streamingMsgByTurn: {}, thinkingTurns: {}, focusBubbleByTurn: {},
    config: {}, lessonNextSuggestions: [], handoverQuestions: [], focusBeats: [],
    ...createRetryActions({ set, get }), ...createSessionActions({ set, get }),
    ...createSendPromptAction({ set, get }), ...createConciergeActions({ set, get }),
    ...createStepActions({ set, get }), stopSpeaking() {}, refreshSessionTelemetry() {},
    async updateConfigPartial() {}, showToast() {},
  }));
}

function host(context) {
  let disk;
  const calls: any[] = [];
  const handlers = new Map();
  globalThis.window = { __TAURI_INTERNALS__: {
    transformCallback: () => 1,
    invoke: async (cmd, args) => {
      calls.push({ cmd, args });
      if (handlers.has(cmd)) return handlers.get(cmd)(args);
      if (cmd === 'save_document') disk = structuredClone(args.document);
      if (cmd === 'save_turn_progress') {
        const threads = args.concierge ? disk.conciergeSessions : disk.sessions;
        const row = threads.find(thread => thread.id === args.sessionId)?.messages.find(item => item.id === args.assistant.id);
        if (row?.turnRecovery?.attemptId === args.attemptId) {
          const marker = row.turnRecovery;
          Object.assign(row, structuredClone(args.assistant), { turnRecovery: args.stopped ? undefined : marker });
        }
      }
    },
  } } as any;
  context.after(async () => { await flushDocumentSaves(); delete globalThis.window; });
  return { calls, handlers, disk: () => structuredClone(disk) };
}

test('background checkpoint follows its notebook, a manual Stop settles tools and prevents recovery', async context => {
  const { handlers, disk } = host(context);
  const first = fixture();
  const started = Promise.withResolvers<any>();
  const release = Promise.withResolvers<number>();
  handlers.set('run_agent_turn', args => { started.resolve(args); return release.promise; });
  const run = first.getState().sendPrompt('继续');
  const args = await started.promise;
  first.setState({ doc: { ...first.getState().doc, id: 'other-book' }, activeSessionId: null });
  args.onEvent.onmessage({ type: 'text-delta', delta: '在后台写入' });
  args.onEvent.onmessage({ type: 'tool-started', id: 'tool1', name: 'read' });
  await new Promise(resolve => setTimeout(resolve, 500));
  assert.equal(disk().sessions[0].messages[1].text, '在后台写入');
  await first.getState().stopGeneration('session:book:lesson');
  release.resolve(2);
  await run;
  const stopped = disk();
  assert.equal(stopped.sessions[0].messages[1].timeline.at(-1).pending, false);
  const reopened = fixture(stopped);
  await reopened.getState().openSession('lesson');
  assert.ok(!reopened.getState().retryPrompt);
});

test('Stop during initial save wins and failed persistence never starts a model request', async context => {
  const { handlers, calls } = host(context);
  const store = fixture();
  const release = Promise.withResolvers<void>();
  handlers.set('save_document', () => release.promise);
  const sending = store.getState().sendPrompt('继续');
  await store.getState().stopGeneration();
  release.resolve();
  await sending;
  assert.ok(!store.getState().isRunning && !store.getState().chatItems.at(-1).turnRecovery);
  await flushDocumentSaves();
  handlers.set('save_document', () => { throw Error('disk full'); });
  context.mock.method(console, 'error', () => {});
  await store.getState().sendPrompt('再试');
  assert.ok(!store.getState().isRunning && store.getState().retryPrompt);
  assert.ok(!calls.some(call => call.cmd === 'run_agent_turn'));
});

test('a committed Step, a different thread or a newer question cannot replay an old Next', async context => {
  const { handlers, disk, calls } = host(context);
  const first = fixture();
  handlers.set('run_agent_turn', () => { throw Error('网络中断'); });
  await first.getState().sendPrompt('下一步', true, null, undefined, undefined, true);
  await flushDocumentSaves();
  const paused = disk();
  const second = fixture(paused);
  await second.getState().openSession('other');
  assert.ok(!second.getState().retryPrompt);
  second.setState({ autoAdvanceStep: true });
  await second.getState().openSession('lesson');
  assert.equal(second.getState().autoAdvanceStep, false);
  const previous = second.getState().retryPrompt;
  assert.equal(previous.label, '继续下一步讲解');
  const committed = structuredClone(paused);
  committed.sessions[0].stageData = { ...createEmptySessionStageData('lesson', '测试'),
    steps: [{ stepIndex: 1, focus: {}, cards: [], edges: [] }] };
  const third = fixture(committed);
  third.setState({ viewMode: 'hub', activeSessionId: null });
  await third.getState().openSession('lesson');
  assert.ok(!third.getState().retryPrompt);
  handlers.set('run_agent_turn', args => {
    args.onEvent.onmessage({ type: 'turn-finished' });
    return 1;
  });
  await second.getState().sendPrompt('新问题');
  await previous.run();
  assert.equal(calls.filter(call => call.cmd === 'run_agent_turn').length, 2);
});

test('explicit notebook initialization can recover, automatic system sync stays silent', async context => {
  const { handlers, disk, calls } = host(context);
  const first = fixture();
  handlers.set('run_concierge_turn', () => { throw Error('断开'); });
  first.setState({ viewMode: 'hub', activeSessionId: null });
  await first.getState().triggerSystemConciergeSync('为首页规划', { openInHub: true, userDisplayText: '初始化' });
  await flushDocumentSaves();
  const second = fixture(disk());
  second.getState().openConciergeSession('concierge-system');
  assert.ok(second.getState().retryPrompt);
  await second.getState().triggerSystemConciergeSync('同步学习进度');
  await flushDocumentSaves();
  assert.equal(calls.filter(call => call.cmd === 'run_concierge_turn').length, 2);
  const third = fixture(disk());
  third.getState().openConciergeSession('concierge-system');
  assert.ok(third.getState().retryPrompt);
  const fresh = fixture();
  await fresh.getState().triggerSystemConciergeSync('同步学习进度');
  await flushDocumentSaves();
  const automatic = fixture(disk());
  automatic.getState().openConciergeSession('concierge-system');
  assert.ok(!automatic.getState().retryPrompt);
});

for (const concierge of [false, true]) {
  const command = concierge ? 'run_concierge_turn' : 'run_agent_turn';
  const rows = doc => concierge ? doc.conciergeSessions.find(thread => thread.id === 'concierge-academic').messages
    : doc.sessions[0].messages;
  const open = async store => {
    if (concierge) {
      store.setState({ viewMode: 'hub', activeSessionId: null });
      store.getState().openConciergeSession('concierge-academic');
    } else await store.getState().openSession('lesson');
  };
  test(command + ' keeps thinking attempts separate across exit, stream error and retry', async context => {
    const { handlers, disk } = host(context);
    const first = fixture();
    if (concierge) await open(first);
    handlers.set(command, args => {
      args.onEvent.onmessage({ type: 'reasoning-delta', delta: '第一段' });
      args.onEvent.onmessage({ type: 'error', message: '离线' });
      return 2;
    });
    if (concierge) await first.getState().sendConciergePrompt('问题');
    else await first.getState().sendPrompt('问题');
    await flushDocumentSaves();
    const interrupted = disk();
    const failed = rows(interrupted)[1];
    assert.deepEqual(failed.timeline.map(entry => entry.kind), ['reasoning', 'failure']);
    failed.timeline.pop();
    delete failed.isError;
    const reopened = fixture(interrupted);
    await open(reopened);
    const contexts = [];
    const snapshots = [];
    handlers.set(command, args => {
      contexts.push(args.retryContext);
      snapshots.push(rows(disk())[1]);
      args.onEvent.onmessage({ type: 'reasoning-delta', delta: '第二段' });
      args.onEvent.onmessage({ type: 'error', message: '网络超时' });
      args.onEvent.onmessage({ type: 'turn-finished' });
      return 3;
    });
    await reopened.getState().retryLastAction();
    await flushDocumentSaves();
    const retry = fixture(disk());
    await open(retry);
    handlers.set(command, args => {
      contexts.push(args.retryContext);
      snapshots.push(rows(disk())[1]);
      args.onEvent.onmessage({ type: 'reasoning-delta', delta: '第三段' });
      args.onEvent.onmessage({ type: 'reasoning-delta', delta: '完成' });
      args.onEvent.onmessage({ type: 'text-delta', delta: '最终' });
      args.onEvent.onmessage({ type: 'retry-reminder', text: '上次回复在思考时中断。' });
      args.onEvent.onmessage({ type: 'text-delta', delta: '正文' });
      args.onEvent.onmessage({ type: 'turn-finished' });
      return 3;
    });
    await retry.getState().retryLastAction();
    await flushDocumentSaves();
    assert.equal(contexts.length, 2);
    for (const [index, payload] of contexts.entries()) {
      const snapshot = snapshots[index];
      assert.equal(snapshot.id, failed.id);
      assert.equal(snapshot.turnRecovery.attemptId, payload.attemptId);
      assert.equal(snapshot.turnRecovery.userMessageId, payload.userMessageId);
      assert.equal(snapshot.turnRecovery.preparedPrompt, '问题');
      assert.deepEqual(snapshot.timeline.at(-2), { kind: 'reasoning', text: index ? '第二段' : '第一段' });
      assert.equal(snapshot.timeline.at(-1).kind, 'failure');
      assert.equal(payload.interruptedThinking, true);
      assert.equal(payload.partialText, '');
      assert.doesNotMatch(JSON.stringify(payload), /第一段|第二段|网络超时|应用退出/);
    }
    assert.notEqual(contexts[0].attemptId, contexts[1].attemptId);
    const saved = rows(disk());
    assert.equal(saved.length, 2);
    assert.equal(saved[1].id, failed.id);
    assert.equal(saved[1].text, '最终正文');
    assert.equal(saved[1].reasoning, '第一段\n\n第二段\n\n第三段完成');
    assert.deepEqual(saved[1].timeline, [
      { kind: 'reasoning', text: '第一段' }, { kind: 'failure', text: '应用退出，回复中断。' },
      { kind: 'reasoning', text: '第二段' }, { kind: 'failure', text: '网络超时' },
      { kind: 'reasoning', text: '第三段完成' }, { kind: 'text', text: '最终' },
      { kind: 'system', text: '上次回复在思考时中断。' }, { kind: 'text', text: '正文' },
    ]);
  });
  test(command + ' saves before launch, restores one interrupted pair and retries in place', async context => {
    const { calls, handlers, disk } = host(context);
    const first = fixture();
    if (concierge) await open(first);
    const image = { mediaType: 'image/png', base64Data: 'YWJj' };
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<number>();
    handlers.set(command, args => {
      args.onEvent.onmessage({ type: 'text-delta', delta: '前半段' });
      args.onEvent.onmessage({ type: 'tool-started', id: 'tool1', name: 'read' });
      started.resolve();
      return release.promise;
    });
    const run = concierge ? first.getState().sendConciergePrompt('问题')
      : first.getState().sendPrompt('问题', false, 4, [image]);
    await started.promise;
    assert.equal(calls[0].cmd, 'save_document');
    const initial = disk();
    assert.equal(rows(initial)[0].text, '问题');
    const ids = rows(initial).map(row => row.id);
    await new Promise(resolve => setTimeout(resolve, 1350));
    await flushDocumentSaves();
    const interrupted = disk();
    assert.equal(rows(interrupted)[1].text, '前半段');
    release.resolve(2);
    await run;
    const emptyRestart = fixture(initial);
    await open(emptyRestart);
    assert.ok(emptyRestart.getState().retryPrompt);
    const reopened = fixture(interrupted);
    await open(reopened);
    await open(reopened);
    assert.equal(calls.filter(call => call.cmd === command).length, 1);
    const assistant = rows(reopened.getState().doc)[1];
    assert.equal(assistant.text, '前半段');
    assert.deepEqual(assistant.timeline.filter(entry => entry.kind === 'failure'), [
      { kind: 'failure', text: '应用退出，回复中断。' },
    ]);
    assert.equal(assistant.timeline.find(entry => entry.kind === 'tool').pending, false);
    handlers.set(command, args => {
      args.onEvent.onmessage({ type: 'tool-started', id: 'tool2', name: 'read' });
      args.onEvent.onmessage({ type: 'tool-finished', outcome: {
        toolCallId: 'tool2', toolName: 'read', content: '资料', isError: false,
      } });
      args.onEvent.onmessage({ type: 'retry-reminder', text: '上次回复中断。' });
      args.onEvent.onmessage({ type: 'text-delta', delta: '后半段' });
      args.onEvent.onmessage({ type: 'turn-finished' });
      return 5;
    });
    await reopened.getState().retryLastAction();
    await flushDocumentSaves();
    const retry = calls.filter(call => call.cmd === command).at(-1).args;
    assert.equal(retry.retry, true);
    assert.equal(retry.assistantMsgId, ids[1]);
    assert.equal(retry.retryContext.partialText, '前半段');
    if (!concierge) {
      assert.deepEqual(retry.images, [image]);
      assert.equal(retry.branchParentStep, 4);
    }
    assert.equal(rows(disk())[1].text, '前半段后半段');
    assert.deepEqual(rows(disk())[1].timeline.map(entry => entry.kind),
      ['text', 'tool', 'failure', 'tool', 'system', 'text']);
    assert.deepEqual(rows(disk()).filter(row => row.role !== 'tool').map(row => row.id), ids);
    const done = fixture(disk());
    await open(done);
    assert.ok(!done.getState().retryPrompt);
  });
}
