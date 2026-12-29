import { useMemo, type CSSProperties } from 'react';
import { ArrowRight, Bot } from 'lucide-react';
import type { TopicProgress } from '@/types/models';
import { InlineMath } from '@/components/MathMarkdown';
import { useCountUpMany } from '@/utils/motion';
import { summarizeProgress } from '@/utils/progress';

interface ProgressSectionProps {
  topics: TopicProgress[] | undefined;
  teachingRequirements?: string | null;
  conciergeRunning: boolean;
  onInitialize: () => void;
  onStartTopic: (topic: TopicProgress) => void;
}

/** "你的进度": empty-state CTA, donut chart, topic bars and legend. */
export function ProgressSection({
  topics,
  teachingRequirements,
  conciergeRunning,
  onInitialize,
  onStartTopic,
}: ProgressSectionProps) {
  const progress = useMemo(() => summarizeProgress(topics), [topics]);
  const [shownPct, shownStrong, shownNeedsWork, shownRemaining] = useCountUpMany(
    [progress.pct, progress.strong, progress.needsWork, progress.notStarted],
    700,
  ).map(Math.round);

  // Donut SVG geometry (matching reference screenshot)
  const size = 210;
  const strokeWidth = 9;
  const radius = (size - strokeWidth * 2 - 20) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const circumference = 2 * Math.PI * radius;

  const safeTotal = Math.max(progress.total, 1);
  const strongFrac = progress.strong / safeTotal;
  const needsFrac = progress.needsWork / safeTotal;
  const strongLen = circumference * strongFrac;
  const needsLen = circumference * needsFrac;

  // Badge anchor angles (starting from top -90deg)
  const strongMidAngle = -Math.PI / 2 + Math.PI * strongFrac;
  const strongBadgeX = cx + radius * Math.cos(strongMidAngle);
  const strongBadgeY = cy + radius * Math.sin(strongMidAngle);
  const needsMidAngle = -Math.PI / 2 + Math.PI * (2 * strongFrac + needsFrac);
  const needsBadgeX = cx + radius * Math.cos(needsMidAngle);
  const needsBadgeY = cy + radius * Math.sin(needsMidAngle);

  const remMidAngle =
    -Math.PI / 2 + 2 * Math.PI * (strongFrac + needsFrac + (1 - strongFrac - needsFrac) / 2);
  const remBadgeX = cx + radius * Math.cos(remMidAngle);
  const remBadgeY = cy + radius * Math.sin(remMidAngle);

  return (
    <section className="space-y-3">
      <h2 className="text-sm font-medium text-[var(--md-sys-color-on-surface)]">你的进度</h2>

      {(topics ?? []).length === 0 ? (
        <div className="rounded-3xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] p-6 text-center space-y-3">
          <p className="text-sm font-medium text-[var(--md-sys-color-on-surface)]">还没有课程与进度</p>
          <div className="pt-1">
            <button
              type="button"
              disabled={conciergeRunning}
              onClick={onInitialize}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-medium bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] hover:opacity-90 disabled:opacity-50"
            >
              <Bot className="w-3.5 h-3.5" />
              <span>{conciergeRunning ? '正在初始化...' : '初始化首页'}</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="@container rounded-3xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] p-4 sm:p-5 md:p-7 space-y-4 sm:space-y-5">
          <div className="grid grid-cols-1 @lg:grid-cols-[200px_minmax(0,1fr)] items-center gap-5 @lg:gap-8">
            {/* Donut Ring (fluid on phones and narrow panes) */}
            <div className="relative mx-auto w-[min(210px,60vw)] max-w-[210px] aspect-square flex items-center justify-center">
              <svg className="w-full h-full" viewBox={`0 0 ${size} ${size}`}>
                {/* Base track (尚未开始) */}
                <circle
                  cx={cx}
                  cy={cy}
                  r={radius}
                  fill="none"
                  stroke="var(--md-sys-color-outline)"
                  strokeWidth={strokeWidth}
                />
                {/* Strong arc */}
                {strongLen > 0 && (
                  <circle
                    key={`strong-${progress.pct}`}
                    className="jj-arc-draw"
                    style={{ '--c': `${circumference}px`, '--arc': `${strongLen}px` } as CSSProperties}
                    cx={cx}
                    cy={cy}
                    r={radius}
                    fill="none"
                    stroke="var(--md-sys-color-primary)"
                    strokeWidth={strokeWidth}
                    strokeDasharray={`${strongLen} ${circumference}`}
                    strokeLinecap="round"
                    transform={`rotate(-90 ${cx} ${cy})`}
                  />
                )}
                {/* Needs-work arc */}
                {needsLen > 0 && (
                  <circle
                    key={`needs-${progress.pct}-${progress.needsWork}`}
                    className="jj-arc-draw jj-arc-draw-pink"
                    style={{ '--c': `${circumference}px`, '--arc': `${needsLen}px` } as CSSProperties}
                    cx={cx}
                    cy={cy}
                    r={radius}
                    fill="none"
                    stroke="var(--md-sys-color-error)"
                    strokeWidth={strokeWidth}
                    strokeDasharray={`${needsLen} ${circumference}`}
                    strokeDashoffset={-strongLen}
                    strokeLinecap="round"
                    transform={`rotate(-90 ${cx} ${cy})`}
                  />
                )}
              </svg>

              {/* Center percentage label */}
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                <span className="text-jj-11-5 text-[var(--md-sys-color-on-surface-variant)]">
                  整体学习进度
                </span>
                <span className="text-3xl font-semibold tracking-tight mt-0.5 tabular-nums">
                  {shownPct}%
                </span>
              </div>

              {/* Floating count pills matching screenshot */}
              {progress.strong > 0 && (
                <span
                  style={{ left: `${(strongBadgeX / size) * 100}%`, top: `${(strongBadgeY / size) * 100}%` }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 min-w-[26px] h-[22px] px-1.5 rounded-full bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] text-jj-11 font-semibold flex items-center justify-center shadow-md"
                >
                  {shownStrong}
                </span>
              )}
              {progress.notStarted > 0 && (
                <span
                  style={{ left: `${(remBadgeX / size) * 100}%`, top: `${(remBadgeY / size) * 100}%` }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 min-w-[26px] h-[22px] px-1.5 rounded-full bg-[var(--md-sys-color-surface-container-highest)] border border-[var(--md-sys-color-outline)] text-[var(--md-sys-color-on-surface)] text-jj-11 font-semibold flex items-center justify-center shadow-md"
                >
                  {shownRemaining}
                </span>
              )}
              {progress.needsWork > 0 && (
                <span
                  style={{ left: `${(needsBadgeX / size) * 100}%`, top: `${(needsBadgeY / size) * 100}%` }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 min-w-[26px] h-[22px] px-1.5 rounded-full bg-[var(--md-sys-color-error)] text-[var(--md-sys-color-on-error)] text-jj-11 font-semibold flex items-center justify-center shadow-md"
                >
                  {shownNeedsWork}
                </span>
              )}
            </div>

            {/* Right Topic Progress Bars */}
            <div className="space-y-4 min-w-0">
              {(topics ?? []).map((topic, topicIndex) => {
                const ratio = Math.max(0, Math.min(100, Math.round((topic.completed / Math.max(topic.total, 1)) * 100)));
                const barColor =
                  topic.status === 'strong'
                    ? 'bg-[var(--md-sys-color-primary)]'
                    : topic.status === 'needs-work'
                      ? 'bg-[var(--md-sys-color-error)]'
                      : 'bg-[var(--md-sys-color-outline)]';
                const topicReq = topic.teachingRequirements?.trim();
                return (
                  <button
                    key={topic.id}
                    type="button"
                    data-ctx-topic-id={topic.id}
                    data-ctx-topic-title={topic.title}
                    onClick={() => onStartTopic(topic)}
                    className="w-full text-left group space-y-1.5 hover:opacity-95 transition-opacity"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-jj-13-5 min-w-0 font-medium wrap-anywhere group-hover:text-[var(--md-sys-color-primary)] transition-colors">
                        <InlineMath text={topic.title} />
                      </span>
                      <ArrowRight className="w-4 h-4 text-[var(--md-sys-color-on-surface-variant)] group-hover:translate-x-0.5 transition-transform shrink-0" />
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-[var(--md-sys-color-surface-container-highest)] overflow-hidden">
                      <div
                        style={{
                          scale: `${ratio / 100} 1`,
                          animationDelay: `${Math.min(topicIndex, 8) * 40}ms`,
                        }}
                        className={`jj-progress-fill h-full w-full rounded-full ${barColor}`}
                      />
                    </div>
                    <div className="flex items-center gap-2 text-jj-11 text-[var(--md-sys-color-on-surface-variant)] min-w-0">
                      <span className="tabular-nums shrink-0">
                        {topic.completed} / {topic.total}
                      </span>
                      {topicReq && (
                        <span
                          title={`教学需求：${topicReq}`}
                          className="truncate min-w-0"
                        >
                          · 教学需求：{topicReq}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {teachingRequirements?.trim() && (
            <div
              title={`通用教学需求：${teachingRequirements.trim()}`}
              className="rounded-2xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] px-3.5 py-2 text-jj-11-5 text-[var(--md-sys-color-on-surface-variant)] line-clamp-2"
            >
              <span className="font-medium text-[var(--md-sys-color-on-surface)]">教务处教学需求：</span>
              <span>{teachingRequirements.trim()}</span>
            </div>
          )}

          {/* Legend */}
          <div className="flex items-center justify-center gap-5 pt-1 text-jj-11-5 text-[var(--md-sys-color-on-surface-variant)]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[var(--md-sys-color-primary)]" />
              <span>强项</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[var(--md-sys-color-error)]" />
              <span>待提升领域</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[var(--md-sys-color-outline)]" />
              <span>尚未开始</span>
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
