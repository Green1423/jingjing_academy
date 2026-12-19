import { Check } from 'lucide-react';
import type { AcademyStore } from '@/store/types';
import type { FlashcardDeck } from '@/types/models';
import { InlineMath } from '@/components/MathMarkdown';
import type { FlashcardDeckUpdater, FlashcardReviewStats } from './flashcardLogic';

interface ReviewPlanViewProps {
  deck: FlashcardDeck;
  stats: FlashcardReviewStats;
  updateDeck: FlashcardDeckUpdater;
  addStudySchedule: AcademyStore['addStudySchedule'];
}

/** Spaced-repetition review plan: stats, 7-day forecast, goal config & schedule sync. */
export function ReviewPlanView({ deck, stats, updateDeck, addStudySchedule }: ReviewPlanViewProps) {
  return (
    <div className="max-w-2xl mx-auto space-y-5 pb-14">
      <div className="grid grid-cols-3 gap-3">
        <div className="p-4 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)]">
          <div className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">今日待复习</div>
          <div className="text-2xl font-bold text-[var(--md-sys-color-primary)] mt-1 tabular-nums">
            {stats.dueToday}
          </div>
        </div>
        <div className="p-4 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)]">
          <div className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">已彻底掌握</div>
          <div className="text-2xl font-bold text-[var(--md-sys-color-mastery)] mt-1 tabular-nums">
            {stats.mastered}
          </div>
        </div>
        <div className="p-4 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)]">
          <div className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">强化巩固中</div>
          <div className="text-2xl font-bold text-[var(--md-sys-color-tertiary)] mt-1 tabular-nums">
            {stats.learning}
          </div>
        </div>
      </div>

      {/* 7-Day Forecast Bar Chart */}
      <div className="p-5 rounded-3xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] space-y-3">
          <div className="text-xs font-semibold">未来 7 天复习安排</div>
        <div className="grid grid-cols-7 gap-2 items-end h-28 pt-2">
          {stats.forecast.map((f) => {
            const maxVal = Math.max(...stats.forecast.map((x) => x.count), 1);
            const hPct = Math.max(8, Math.round((f.count / maxVal) * 100));
            return (
              <div key={f.day} className="flex flex-col items-center gap-1 h-full justify-end">
                <span className="text-jj-10 font-mono text-[var(--md-sys-color-on-surface-variant)]">
                  {f.count}
                </span>
                <div
                  style={{ height: `${hPct}%` }}
                  className={`w-full rounded-t-lg transition ${
                    f.day === 0
                      ? 'bg-[var(--md-sys-color-primary)]'
                      : 'bg-[var(--md-sys-color-primary)]/45'
                  }`}
                />
                <span className="text-jj-10 text-[var(--md-sys-color-on-surface-variant)]">
                  {f.day === 0 ? '今天' : `+${f.day}天`}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Editable Daily Plan + Sync to Study Concierge Schedule */}
      <div className="p-5 rounded-3xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] space-y-4 text-xs">
        <div className="font-semibold text-sm">每日复习目标配置</div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="space-y-1">
            <span className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">
              每日新学卡片数
            </span>
            <input
              type="number"
              min={1}
              max={200}
              value={deck.reviewPlan.dailyNewLimit}
              onChange={(e) =>
                updateDeck((d) => ({
                  ...d,
                  reviewPlan: {
                    ...d.reviewPlan,
                    dailyNewLimit: Math.max(1, Number(e.target.value) || 10),
                  },
                }))
              }
              className="w-full px-3 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none"
            />
          </label>
          <label className="space-y-1">
            <span className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">
              每日复习上限
            </span>
            <input
              type="number"
              min={5}
              max={400}
              value={deck.reviewPlan.dailyReviewLimit}
              onChange={(e) =>
                updateDeck((d) => ({
                  ...d,
                  reviewPlan: {
                    ...d.reviewPlan,
                    dailyReviewLimit: Math.max(5, Number(e.target.value) || 20),
                  },
                }))
              }
              className="w-full px-3 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none"
            />
          </label>
          <label className="space-y-1">
            <span className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">
              每日提醒时间
            </span>
            <input
              type="time"
              value={deck.reviewPlan.reminderTime ?? '20:30'}
              onChange={(e) =>
                updateDeck((d) => ({
                  ...d,
                  reviewPlan: { ...d.reviewPlan, reminderTime: e.target.value },
                }))
              }
              className="w-full px-3 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none"
            />
          </label>
        </div>
        {deck.reviewPlan.strategyNote && (
          <p className="text-jj-11-5 text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
            复习策略：<InlineMath text={deck.reviewPlan.strategyNote} />
          </p>
        )}
        <button
          type="button"
          onClick={() => {
            addStudySchedule({
              title: `${deck.title} · 每日词卡复习`,
              topic: deck.title,
              prompt: `请打开知识小卡模式带我复习《${deck.title}》，重点考我薄弱词条的释义和拼写！`,
              kind: 'flashcard-review',
              scheduleLabel: `每天 ${deck.reviewPlan.reminderTime ?? '20:30'} 复习`,
              intervalMinutes: 1440,
              nextRunAt: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
              enabled: true,
            });
          }}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] hover:opacity-90"
        >
          <Check className="w-3.5 h-3.5" />
          <span>同步到学习管家定时抽查</span>
        </button>
      </div>
    </div>
  );
}
