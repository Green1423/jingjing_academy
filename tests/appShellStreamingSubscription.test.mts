import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

test('App shell subscribes to derived stage visibility instead of the streaming document snapshot', () => {
  const source = fs.readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const start = source.indexOf('useAcademyStore(');
  const end = source.indexOf('const toastPresence', start);
  assert.ok(start > 0 && end > start);
  const head = source.slice(start, end);
  assert.doesNotMatch(head, /\bdoc:\s*s\.doc\b/);
  assert.doesNotMatch(head, /\bhallVisible:|\bactiveSessionId:\s*s\.activeSessionId|\bmainlineHallOpen:\s*s\.mainlineHallOpen/);
  assert.match(head, /stageActive:\s*Boolean\(session && session\.activeStage !== 'none'\) && !hallVisible/);
  assert.match(head, /const hallVisible = Boolean\([\s\S]*?isMainlineWithBranches\(s\.doc, session\.id\)/);
  const body = source.slice(end);
  assert.doesNotMatch(body, /\bdoc\./);
  assert.match(body, /\{stageActive && <TelemetryBar \/>\}/);
});
