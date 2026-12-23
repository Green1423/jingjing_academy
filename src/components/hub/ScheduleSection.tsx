import { AlarmClock, CalendarClock, Play, Plus, Trash2 } from 'lucide-react';
import type { StudySchedule } from '@/types/models';
import type { ScheduleTaskKind, StudyScheduleForm } from './useStudyScheduleForm';
import { formatNextRun } from './helpers';
import { InlineMath } from '@/components/MathMarkdown';

interface ScheduleSectionProps {
  notebookTitle: string;
  schedules: StudySchedule[];
  form: StudyScheduleForm;
  onTriggerNow: (scheduleId: string) => void;
  onToggle: (scheduleId: string) => void;
  onDelete: (scheduleId: string) => void;
}

/** "学习任务与定时抽查": inline add form plus the scheduled-task cards. */
export function ScheduleSection({
  notebookTitle,
  schedules,
  form,
  onTriggerNow,
  onToggle,
  onDelete,
}: ScheduleSectionProps) {
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CalendarClock className="w-4 h-4 text-[var(--md-sys-color-tertiary)]" />
          <h2 className="text-sm font-medium text-[var(--md-sys-color-on-surface)]">
            学习任务与定时抽查
          </h2>
          {schedules.length > 0 && (
            <span className="text-jj-11 px-2 py-0.5 rounded-full bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)]">
              {schedules.length}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={form.toggleAddingTask}
          className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs bg-[var(--md-sys-color-surface-container-low)] hover:bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)] transition-colors"
        >
          <Plus className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />
          <span>{form.addingTask ? '收起' : '新增学习任务'}</span>
        </button>
      </div>

      {form.addingTask && (
        <form
          onSubmit={form.handleAddLearningTask}
          className="p-4 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-primary)]/45 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs animate-fade-in-up"
        >
          <input
            type="text"
            value={form.taskTitle}
            onChange={(e) => form.setTaskTitle(e.target.value)}
            placeholder="任务名称（如：特征值概念晚间抽查）*"
            className="px-3 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
          />
          <input
            type="text"
            value={form.taskTopic}
            onChange={(e) => form.setTaskTopic(e.target.value)}
            placeholder={`抽查知识点（默认：${notebookTitle}）`}
            className="px-3 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
          />
          <div className="sm:col-span-2 grid grid-cols-3 gap-2">
            <select
              value={form.taskKind}
              onChange={(e) => form.setTaskKind(e.target.value as ScheduleTaskKind)}
              className="px-2.5 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)]"
            >
              <option value="quiz">互动小测卷</option>
              <option value="flashcard-review">词卡背诵复习</option>
              <option value="socratic-check">苏格拉底抽查</option>
            </select>
            <select
              value={form.taskDelayMins}
              onChange={(e) => form.setTaskDelayMins(Number(e.target.value))}
              className="px-2.5 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)]"
            >
              <option value={15}>15 分钟后提醒</option>
              <option value={30}>30 分钟后提醒</option>
              <option value={60}>1 小时后提醒</option>
              <option value={180}>3 小时后提醒</option>
              <option value={1440}>明天此时提醒</option>
            </select>
            <select
              value={form.taskRepeatMins}
              onChange={(e) => form.setTaskRepeatMins(Number(e.target.value))}
              className="px-2.5 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)]"
            >
              <option value={0}>单次任务</option>
              <option value={120}>每 2 小时循环</option>
              <option value={1440}>每天循环</option>
              <option value={4320}>每 3 天循环</option>
            </select>
          </div>
          <div className="sm:col-span-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={form.cancelAddingTask}
              className="jj-btn-sm px-3.5 rounded-full text-[var(--md-sys-color-on-surface-variant)]"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={!form.taskTitle.trim()}
              className="jj-btn-sm px-4 rounded-full font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] disabled:opacity-40"
            >
              添加任务
            </button>
          </div>
        </form>
      )}

      {schedules.length === 0 ? (
        <div className="rounded-2xl bg-[var(--md-sys-color-surface-container-low)]/70 border border-dashed border-[var(--md-sys-color-outline-variant)] p-5 flex items-center justify-between gap-3 flex-wrap text-xs text-[var(--md-sys-color-on-surface-variant)]">
          <div className="flex items-center gap-2.5">
            <AlarmClock className="w-4 h-4 text-[var(--md-sys-color-tertiary)] shrink-0" />
            <span>暂无学习任务或定时抽查。可点右上角「新增学习任务」，或在下方对话框直接让学习管家为你制定抽查与复习计划。</span>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {schedules.map((s) => (
            <div
              key={s.id}
              data-ctx-schedule-id={s.id}
              className={`p-3.5 rounded-2xl border transition flex flex-col justify-between gap-2.5 ${
                s.enabled
                  ? 'bg-[var(--md-sys-color-surface-container-low)] border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-primary)]/40'
                  : 'bg-[var(--md-sys-color-surface-container-low)]/40 border-transparent opacity-60'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
            <div className="text-jj-13-5 font-semibold truncate">
              <InlineMath text={s.title} />
            </div>
                  <div className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)] truncate mt-0.5">
              <InlineMath text={s.topic} /> · <InlineMath text={s.scheduleLabel} />
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded-full text-jj-10-5 font-mono bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-tertiary)] shrink-0">
                  {s.enabled ? formatNextRun(s.nextRunAt) : '已暂停'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--md-sys-color-outline-variant)]/50">
                <button
                  type="button"
                  onClick={() => onTriggerNow(s.id)}
                  className="jj-btn-sm inline-flex items-center gap-1 px-3 rounded-full text-jj-11 font-medium bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] hover:opacity-90"
                >
                  <Play className="w-3 h-3" />
                  <span>立即开始</span>
                </button>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onToggle(s.id)}
                    className="jj-btn-sm px-2.5 rounded-full text-jj-11 bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)]"
                  >
                    {s.enabled ? '暂停' : '启用'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(s.id)}
                    className="jj-btn-sm jj-btn-icon p-1 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-error)]"
                    title="删除任务"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
