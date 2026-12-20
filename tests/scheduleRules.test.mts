import assert from 'node:assert/strict';
import test from 'node:test';

import {
  isScheduleDue,
  repairedNextRunAt,
  scheduleTimestamp,
  selectDueSchedule,
} from '../src/utils/scheduleRules.ts';

test('invalid schedule dates are neither due nor silently discarded', () => {
  const now = Date.parse('2026-12-20T03:00:00Z');
  const invalid = { id: 'bad', enabled: true, nextRunAt: 'not-a-date', intervalMinutes: 30 };
  assert.equal(scheduleTimestamp(invalid.nextRunAt), null);
  assert.equal(isScheduleDue(invalid, now), false);
  const repaired = repairedNextRunAt(invalid, now);
  assert.equal(repaired, '2026-12-20T03:30:00.000Z');
  assert.equal(isScheduleDue({ ...invalid, nextRunAt: repaired! }, now), false);
});

test('disabled or malformed non-positive intervals use deterministic repair without touching valid schedules', () => {
  const now = Date.parse('2026-12-20T03:00:00Z');
  const invalid = { enabled: true, nextRunAt: 'NaN', intervalMinutes: -5 };
  assert.equal(repairedNextRunAt(invalid, now), '2026-12-21T03:00:00.000Z');
  assert.equal(repairedNextRunAt({ ...invalid, enabled: false }, now), null);
  assert.equal(repairedNextRunAt({ ...invalid, nextRunAt: '2026-12-20T04:00:00Z' }, now), null);
});

test('selectDueSchedule picks an actual enabled due entry and skips invalid or future entries', () => {
  const now = Date.parse('2026-12-20T03:00:00Z');
  const due = selectDueSchedule([
    { id: 'bad', enabled: true, nextRunAt: 'oops' },
    { id: 'disabled', enabled: false, nextRunAt: '2026-12-20T02:00:00Z' },
    { id: 'future', enabled: true, nextRunAt: '2026-12-20T04:00:00Z' },
    { id: 'due', enabled: true, nextRunAt: '2026-12-20T02:59:00Z' },
  ], now);
  assert.equal(due?.id, 'due');
  assert.equal(selectDueSchedule([], now), null);
});
