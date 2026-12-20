export interface ScheduleTimeFields {
  enabled: boolean;
  nextRunAt: string;
  intervalMinutes?: number | null;
}

export function scheduleTimestamp(value: string | null | undefined): number | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

export function isScheduleDue(schedule: ScheduleTimeFields, nowMs: number): boolean {
  if (!schedule.enabled) return false;
  const next = scheduleTimestamp(schedule.nextRunAt);
  return next !== null && next <= nowMs;
}

/** Invalid enabled timestamps are repaired to one interval from now, never
 * silently treated as an immediately due task or left permanently dead. */
export function repairedNextRunAt(schedule: ScheduleTimeFields, nowMs: number): string | null {
  if (!schedule.enabled || scheduleTimestamp(schedule.nextRunAt) !== null) return null;
  const minutes = Number.isFinite(schedule.intervalMinutes) && (schedule.intervalMinutes ?? 0) > 0
    ? Math.min(Math.max(schedule.intervalMinutes ?? 1440, 1), 7 * 24 * 60)
    : 24 * 60;
  return new Date(nowMs + minutes * 60_000).toISOString();
}

export function selectDueSchedule<T extends ScheduleTimeFields>(
  schedules: readonly T[] | undefined,
  nowMs: number,
): T | null {
  return (schedules ?? []).find((schedule) => isScheduleDue(schedule, nowMs)) ?? null;
}
