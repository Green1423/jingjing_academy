import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { mergeIncomingSessions } from '../src/utils/conciergeSessionMerge.ts';

test('Rust-created sessions are added to the live document without replacing local rows', () => {
  const local = [{ id: 'local-1', title: '保留本地内容' }, { id: 'local-2', title: '第二' }];
  const incoming = [{ id: 'sess-rust', title: 'Rust创建' }, { id: 'local-1', title: '旧快照标题' }];
  const merged = mergeIncomingSessions(local, incoming);
  assert.deepEqual(merged.map((row) => row.id), ['local-1', 'local-2', 'sess-rust']);
  assert.equal(merged[0], local[0]);
  assert.equal(merged[0].title, '保留本地内容');
  assert.equal(merged[2], incoming[0]);
  const stable = mergeIncomingSessions(local, incoming.slice(1));
  assert.notEqual(stable, local);
  assert.equal(stable[0], local[0]);
});

test('Concierge forwards Rust effect.sessionId and startNewSession adopts it instead of minting a duplicate', () => {
  const con = fs.readFileSync(new URL('../src/store/actions/conciergeActions.ts', import.meta.url), 'utf8');
  const actions = fs.readFileSync(new URL('../src/store/actions/sessionActions.ts', import.meta.url), 'utf8');
  const types = fs.readFileSync(new URL('../src/store/types.ts', import.meta.url), 'utf8');
  assert.equal((con.match(/sessions: mergeIncomingSessions\(s\.doc\.sessions, incoming\.sessions, initialIds\)/g) ?? []).length, 2);
  assert.match(con, /sessionId: ev\.effect\.sessionId,/);
  assert.match(con, /sessionId: target\.sessionId,/);
  assert.match(types, /sessionId\?: string;/);
  assert.match(actions, /const existingSession = opts\?\.sessionId\s*\? \(flushed\.sessions \?\? \[\]\)\.find\(\(session\) => session\.id === opts\.sessionId\)\s*: undefined;/);
  assert.match(actions, /const id = existingSession\?\.id \?\? `sess-\$\{Date\.now\(\)\.toString\(36\)\}`;/);
  assert.match(actions, /existingSession\?\.stageData \?\? createEmptySessionStageData\(id, title\)/);
  assert.match(actions, /sessions: \[newSession, \.\.\.\(flushed\.sessions \?\? \[\]\)\.filter\(\(session\) => session\.id !== id\)\]/);
});
