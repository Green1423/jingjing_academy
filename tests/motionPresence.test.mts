import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { resolvePresenceState } from '../src/utils/motion.ts';

test('presence defers open styling for one painted frame instead of hard-cutting entry', () => {
  assert.equal(resolvePresenceState(false, false), 'closed');
  assert.equal(resolvePresenceState(false, true), 'closed');
  assert.equal(resolvePresenceState(true, false), 'closed');
  assert.equal(resolvePresenceState(true, true), 'open');
  const motion = fs.readFileSync(new URL('../src/utils/motion.ts', import.meta.url), 'utf8');
  const hook = motion.slice(motion.indexOf('export function usePresence('), motion.indexOf('export function resolvePresenceState('));
  assert.match(hook, /const \[entered, setEntered\] = useState\(open\);/);
  assert.match(hook, /window\.requestAnimationFrame\(\(\) => setEntered\(true\)\)/);
  assert.match(hook, /return \(\) => window\.cancelAnimationFrame\(frame\);/);
  assert.match(hook, /setEntered\(false\);/);
  assert.match(motion, /return open && entered \? 'open' : 'closed';/);
});
