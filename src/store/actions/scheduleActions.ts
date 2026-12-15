/** 学习计划动作：新增/启停/删除/立即触发/到期检查与稍后提醒。（自 useAcademyStore.ts 原样拆分，动作体保持原逻辑） */
import type { StudySchedule } from '@/types/models';
import type { AcademyStore } from '../types';
import type { StoreActionContext } from '../actionContext';

export const createScheduleActions = ({ set, get }: StoreActionContext): Pick<
  AcademyStore,
  | 'addStudySchedule'
  | 'toggleStudySchedule'
  | 'deleteStudySchedule'
  | 'triggerStudyScheduleNow'
  | 'checkDueSchedules'
  | 'dismissDueSchedule'
> => ({
  addStudySchedule: (sched) => {
    const item: StudySchedule = {
      ...sched,
      id: `sched-${Date.now().toString(36)}`,
      lastRunAt: null,
      createdAt: new Date().toISOString(),
    };
    get().mutateDocument((d) => ({
      ...d,
      schedules: [item, ...(d.schedules ?? [])],
    }));
    get().showToast(`已添加定时抽查「${item.title}」`);
  },

  toggleStudySchedule: (id) => {
    get().mutateDocument((d) => ({
      ...d,
      schedules: (d.schedules ?? []).map((s) =>
        s.id === id ? { ...s, enabled: !s.enabled } : s,
      ),
    }));
  },

  deleteStudySchedule: (id) => {
    get().mutateDocument((d) => ({
      ...d,
      schedules: (d.schedules ?? []).filter((s) => s.id !== id),
    }));
    if (get().dueSchedule?.id === id) {
      set({ dueSchedule: null });
    }
  },

  triggerStudyScheduleNow: async (id) => {
    const sched = (get().doc.schedules ?? []).find((s) => s.id === id);
    if (!sched) return;
    const now = new Date();
    const nextRun = sched.intervalMinutes
      ? new Date(now.getTime() + sched.intervalMinutes * 60_000).toISOString()
      : new Date(now.getTime() + 24 * 60 * 60_000).toISOString();
    get().mutateDocument((d) => ({
      ...d,
      schedules: (d.schedules ?? []).map((s) =>
        s.id === id
          ? {
              ...s,
              lastRunAt: now.toISOString(),
              nextRunAt: nextRun,
              enabled: Boolean(s.intervalMinutes),
            }
          : s,
      ),
    }));
    set({ dueSchedule: null });
    if (sched.kind === 'quiz') {
      // 命题老师 / 原学习会话负责出卷，试卷直接进入试题集，不新建学习会话。
      await get().generateExamForSchedule(id);
      return;
    }
    await get().startNewSession(sched.prompt, `抽查 · ${sched.title}`);
  },

  checkDueSchedules: () => {
    if (get().dueSchedule) return;
    const nowMs = Date.now();
    const due = (get().doc.schedules ?? []).find(
      (s) => s.enabled && new Date(s.nextRunAt).getTime() <= nowMs,
    );
    if (due) {
      set({ dueSchedule: due });
    }
  },

  dismissDueSchedule: () => {
    const due = get().dueSchedule;
    set({ dueSchedule: null });
    if (due) {
      // Snooze 15 minutes
      const snooze = new Date(Date.now() + 15 * 60_000).toISOString();
      get().mutateDocument((d) => ({
        ...d,
        schedules: (d.schedules ?? []).map((s) =>
          s.id === due.id ? { ...s, nextRunAt: snooze } : s,
        ),
      }));
    }
  },
});
