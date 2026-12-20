import { useMemo, type CSSProperties } from 'react';
import { ArrowRight, Bot } from 'lucide-react';
import type { TopicProgress } from '@/types/models';
import { PROGRESS_COLORS } from '@/theme/palette';
import { InlineMath } from '@/components/MathMarkdown';
import { useCountUp } from '@/utils/motion';
import { summarizeProgress } from '@/utils/progress';

interface ProgressSectionProps {
  topics: TopicProgress[] | undefined;
  conciergeRunning: boolean;
  onInitialize: () => void;
  onStartTopic: (title: string) => void;
}

/** "你的进度": empty-state CTA, donut chart, topic bars and legend. */
export function ProgressSection({
  topics,
  conciergeRunning,
  onInitialize,
  onStartTopic,
}: ProgressSectionProps) {
  const progress = useMemo(() => summarizeProgress(topics), [topics]);
  const shownPct = Math.round(useCountUp(progress.pct, 700));
  const shownStrong = Math.round(useCountUp(progress.strong, 700));
  const shownNeedsWork = Math.round(useCountUp(progress.needsWork, 700));
  const shownRemaining = Math.round(useCountUp(progress.notStarted, 700));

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
        <div className="rounded-3xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] p-5 md:p-7 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-[220px_minmax(0,1fr)] items-center gap-6 md:gap-8">
            {/* Donut Ring */}
            <div className="relative mx-auto w-[210px] h-[210px] flex items-center justify-center">
              <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
                {/* Base track (尚未开始) */}
                <circle
                  cx={cx}
                  cy={cy}
                  r={radius}
                  fill="none"
                  stroke="var(--md-sys-color-outline-variant)"
                  strokeWidth={strokeWidth}
                />
                {/* Strong arc (Blue) */}
                {strongLen > 0 && (
                  <circle
                    key={`strong-${progress.pct}`}
                    className="jj-arc-draw"
                    style={{ '--c': `${circumference}px`, '--arc': `${strongLen}px` } as CSSProperties}
                    cx={cx}
                    cy={cy}
                    r={radius}
                    fill="none"
                    stroke={PROGRESS_COLORS.strong}
                    strokeWidth={strokeWidth}
                    strokeDasharray={`${strongLen} ${circumference}`}
                    strokeLinecap="round"
                    transform={`rotate(-90 ${cx} ${cy})`}
                  />
                )}
                {/* Needs-work arc (Pink) */}
                {needsLen > 0 && (
                  <circle
                    key={`needs-${progress.pct}-${progress.needsWork}`}
                    className="jj-arc-draw jj-arc-draw-pink"
                    style={{ '--c': `${circumference}px`, '--arc': `${needsLen}px` } as CSSProperties}
                    cx={cx}
                    cy={cy}
                    r={radius}
                    fill="none"
                    stroke={PROGRESS_COLORS.needsWork}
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
                  style={{ left: strongBadgeX, top: strongBadgeY }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 min-w-[26px] h-[22px] px-1.5 rounded-full bg-jj-blue text-[var(--md-sys-color-inverse-on-surface)] text-jj-11 font-semibold flex items-center justify-center shadow-md"
                >
                  {shownStrong}
                </span>
              )}
              {progress.notStarted > 0 && (
                <span
                  style={{ left: remBadgeX, top: remBadgeY }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 min-w-[26px] h-[22px] px-1.5 rounded-full bg-jj-graphite border border-white/15 text-[var(--md-sys-color-inverse-on-surface)] text-jj-11 font-semibold flex items-center justify-center shadow-md"
                >
                  {shownRemaining}
                </span>
              )}
              {progress.needsWork > 0 && (
                <span
                  style={{ left: needsBadgeX, top: needsBadgeY }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 min-w-[26px] h-[22px] px-1.5 rounded-full bg-jj-pink text-[var(--md-sys-color-inverse-on-surface)] text-jj-11 font-semibold flex items-center justify-center shadow-md"
                >
                  {shownNeedsWork}
                </span>
              )}
            </div>

            {/* Right Topic Progress Bars */}
            <div className="space-y-4 min-w-0">
              {(topics ?? []).map((topic, topicIndex) => {
                const ratio = Math.min(100, Math.round((topic.completed / Math.max(topic.total, 1)) * 100));
                const barColor =
                  topic.status === 'strong'
                    ? 'bg-jj-blue'
                    : topic.status === 'needs-work'
                      ? 'bg-jj-pink'
                      : 'bg-[var(--md-sys-color-outline-variant)]';
                return (
                  <button
                    key={topic.id}
                    type="button"
                    data-ctx-topic-title={topic.title}
                    onClick={() => onStartTopic(topic.title)}
                    className="w-full text-left group space-y-1.5 hover:opacity-95 transition-opacity"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-jj-13-5 font-medium truncate group-hover:text-[var(--md-sys-color-primary)] transition-colors">
                        <InlineMath text={topic.title} />
                      </span>
                      <ArrowRight className="w-4 h-4 text-[var(--md-sys-color-on-surface-variant)] group-hover:translate-x-0.5 transition-transform shrink-0" />
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-[var(--md-sys-color-surface-container-highest)] overflow-hidden">
                      <div
                        style={{
                          width: `${ratio}%`,
                          animationDelay: `${Math.min(topicIndex, 8) * 40}ms`,
                        }}
                        className={`jj-progress-fill h-full rounded-full transition-[width] ${barColor}`}
                      />
                    </div>
                    <div className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)] tabular-nums">
                      {topic.completed > 0 ? `${topic.completed} / ${topic.total}` : topic.total}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Legend */}
          <div className="flex items-center justify-center gap-5 pt-1 text-jj-11-5 text-[var(--md-sys-color-on-surface-variant)]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-jj-blue" />
              <span>强项</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-jj-pink" />
              <span>待提升领域</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[var(--md-sys-color-outline-variant)]" />
              <span>尚未开始</span>
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
