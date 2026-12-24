import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { sessionSubtreeIds } from '../src/utils/sessionBranches.ts';
import { mergeIncomingSessions } from '../src/utils/conciergeSessionMerge.ts';

const read = (file: string) => fs.readFileSync(new URL('../src/' + file, import.meta.url), 'utf8');

test('deleting a mainline includes unordered grandchildren and terminates on legacy cycles', () => {
  const rows = [
    { id: 'question', viewState: { branchParentSessionId: 'lesson' } },
    { id: 'unrelated' },
    { id: 'lesson', viewState: { branchParentSessionId: 'root' } },
    { id: 'root' },
  ];
  assert.deepEqual([...sessionSubtreeIds(rows, 'root')], ['root', 'lesson', 'question']);
  assert.deepEqual([...sessionSubtreeIds(rows, 'lesson')], ['lesson', 'question']);
  const cycle = [...rows, { id: 'root', viewState: { branchParentSessionId: 'question' } }];
  assert.equal(sessionSubtreeIds(cycle, 'root').size, 3);
});

test('concierge merge keeps live edits and ignores deletions and duplicate creations', () => {
  const current = [{ id: 'keep', title: 'edited' }];
  const incoming = ['removed', 'keep', 'created', 'created'].map(id => ({ id, title: 'AI' }));
  const result = mergeIncomingSessions(current, incoming, new Set(['removed', 'keep']));
  assert.deepEqual(result, [current[0], incoming[2]]);
  assert.equal(result[0], current[0]);
  assert.equal(current.length, 1);
});

test('background export is read-only and import never saves the outgoing book after switching', () => {
  const transfer = read('store/actions/notebookTransferActions.ts');
  assert.match(transfer, /loadNotebook\(id, \{ snapshotOnly: true \}\)/);
  const start = transfer.indexOf('const imported = await api.importNotebookFromFile(file)');
  assert.ok(start >= 0, 'picker and drop must share the same import flow');
  const afterImport = transfer.slice(start);
  assert.doesNotMatch(afterImport, /(?:selectNotebook|saveDocument)\(/);
  assert.match(afterImport, /resetTransientNotebookState\('hub'\)/);
});

test('stopping during read script backoff invalidates preparation without a pending IPC', () => {
  const speech = read('store/actions/speechActions.ts');
  const stop = speech.slice(speech.indexOf('stopSpeaking: () =>'), speech.indexOf('persistNarrationTtsScripts: ('));
  assert.match(stop, /narrationPrepareSeq \+= 1;\s*activePrepare = null;\s*if \(pendingReadRequests\.length/);
  assert.match(stop, /source: interruptedSource,\s*outcome: 'cancelled'/);
});

test('automatic next waits for the edited document before registering a shadow turn', () => {
  const controller = read('components/StepAutoController.tsx');
  assert.match(controller, /await api\.flushDocumentSaves\(\);[\s\S]*?beforeArm\.doc\.revision !== st\.doc\.revision[\s\S]*?await armNextPrefetch[\s\S]*?void latest\.sendPrompt/);
});
