import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';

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
const { createBranchActions } = await import('../src/store/actions/branchActions.ts');
const { buildTeachingBranchSession } = await import('../src/utils/teachingBranches.ts');
hooks.deregister();

function makeBranchStore() {
  const makeBranch = (id: string, title: string) =>
    buildTeachingBranchSession(
      {
        kind: 'teaching-branch-created',
        sessionId: id,
        title,
        task: `完成${title}`,
        courseArrangement: '第一阶段课程安排',
        initialPrompt: `请完成「${title}」`,
      },
      'main',
      'a-1',
    );

  const started: string[] = [];
  const gates = new Map<string, PromiseWithResolvers<void>>();
  const toasts: string[] = [];

  let state: any = {
    viewMode: 'session',
    activeSessionId: 'main',
    runningTurns: {},
    prefillChat: null,
    config: { teachingMode: 'general-chat', selectiveSkills: [] },
    doc: {
      id: 'nb-parallel',
      title: 'GPT 语入门',
      revision: 1,
      sessions: [
        {
          id: 'main',
          title: '第一阶段主线',
          teachingMode: 'general-chat',
          activeStage: 'none',
          messages: [],
          viewState: {},
          updatedAt: '2026-12-30T00:00:00Z',
        },
        makeBranch('br-1', '第1章'),
        makeBranch('br-2', '第2章'),
        makeBranch('br-3', '第3章'),
      ],
    },
    showToast: (msg: string) => toasts.push(msg),
    stopSpeaking: () => {},
    openSession: async (sessionId: string) => {
      state = { ...state, activeSessionId: sessionId };
    },
    updateConfigPartial: async (patch: any) => {
      state = { ...state, config: { ...state.config, ...patch } };
    },
    sendPrompt: async (
      _prompt: string,
      _isNextStep?: boolean,
      _branchStep?: number | null,
      _images?: unknown,
      _attachments?: unknown,
      _requireStepCommit?: boolean,
      targetSessionId?: string | null,
    ) => {
      const sid = targetSessionId!;
      started.push(sid);
      const gate = Promise.withResolvers<void>();
      gates.set(sid, gate);
      state = {
        ...state,
        runningTurns: { ...state.runningTurns, [`session:nb-parallel:${sid}`]: true },
      };
      await gate.promise;
      const nextRunning = { ...state.runningTurns };
      delete nextRunning[`session:nb-parallel:${sid}`];
      state = {
        ...state,
        runningTurns: nextRunning,
        doc: {
          ...state.doc,
          sessions: state.doc.sessions.map((s: any) =>
            s.id === sid
              ? {
                  ...s,
                  messages: [
                    ...s.messages,
                    { id: `a-${sid}`, role: 'assistant', text: `${sid} 完成`, createdAt: '2026-12-30T00:00:01Z' },
                  ],
                }
              : s,
          ),
        },
      };
    },
  };

  const set = (updater: any) => {
    const patch = typeof updater === 'function' ? updater(state) : updater;
    state = { ...state, ...patch };
  };
  const get = () => state;
  const actions = createBranchActions({ set: set as any, get: get as any });
  state = { ...state, ...actions };
  return { get, started, gates, toasts };
}

test('multiple teaching branches run concurrently in the background without serial blocking', async () => {
  const { get, started, gates, toasts } = makeBranchStore();

  // Launch all 3 queued branches in parallel while staying on the mainline.
  get().startAllQueuedTeachingBranches('main');
  await Promise.resolve();
  await Promise.resolve();

  // All 3 must be in-flight simultaneously before any single branch completes.
  assert.deepEqual(started, ['br-1', 'br-2', 'br-3']);
  assert.equal(get().activeSessionId, 'main');
  assert.ok(toasts.some((t) => t.includes('并行启动 3 条支线')));

  // Duplicate start calls on already-running branches must be no-ops.
  get().startTeachingBranchInBackground('br-1');
  await Promise.resolve();
  assert.equal(started.length, 3);

  // Finish out of order (br-2 -> br-3 -> br-1) and verify all settle to `done`.
  for (const sid of ['br-2', 'br-3', 'br-1']) {
    gates.get(sid)!.resolve();
    await new Promise((r) => setTimeout(r, 5));
  }

  for (const sid of ['br-1', 'br-2', 'br-3']) {
    const sess = get().doc.sessions.find((s: any) => s.id === sid);
    assert.equal(sess.viewState.branchProduction, 'done', `${sid} should settle to done`);
  }
});

test('branch UI exposes background parallel launch controls on links and MainlineHall', () => {
  const branchActions = fs.readFileSync(
    new URL('../src/store/actions/branchActions.ts', import.meta.url),
    'utf8',
  );
  assert.doesNotMatch(branchActions, /productionTail/);
  assert.match(branchActions, /producingBranches/);

  const links = fs.readFileSync(
    new URL('../src/components/TeachingBranchLinks.tsx', import.meta.url),
    'utf8',
  );
  assert.match(links, /data-testid="teaching-branch-start-bg"/);
  assert.match(links, /startTeachingBranchInBackground/);

  const hall = fs.readFileSync(
    new URL('../src/components/MainlineHall.tsx', import.meta.url),
    'utf8',
  );
  assert.match(hall, /data-testid="hall-start-all-bg"/);
  assert.match(hall, /data-testid="hall-branch-start-bg"/);
  assert.match(hall, /startAllQueuedTeachingBranches/);
});
