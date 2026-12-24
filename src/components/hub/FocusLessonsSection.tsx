import type { FocusLesson } from '@/types/models';
import { InlineMath } from '@/components/MathMarkdown';

interface FocusLessonsSectionProps {
  lessons: FocusLesson[] | undefined;
  onStartLesson: (lesson: FocusLesson) => void;
}

/** "重点课程" cards that dispatch a new teaching session for the chosen lesson. */
export function FocusLessonsSection({ lessons, onStartLesson }: FocusLessonsSectionProps) {
  if ((lessons ?? []).length === 0) return null;
  return (
    <section className="space-y-3">
      <h2 className="text-sm font-medium text-[var(--md-sys-color-on-surface)]">重点课程</h2>
      <div className="ui-stagger grid grid-cols-1 sm:grid-cols-3 gap-3">
        {(lessons ?? []).map((lesson) => (
          <button
            key={lesson.id}
            type="button"
            data-ctx-focus-lesson-id={lesson.id}
            onClick={() => onStartLesson(lesson)}
            className="jj-card-lift min-w-0 wrap-anywhere text-left p-4 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] hover:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-primary)]/45 space-y-1.5 group"
          >
            <div className="text-jj-11-5 italic text-[var(--md-sys-color-on-surface-variant)] truncate">
              <InlineMath text={lesson.category} />
            </div>
            <div className="text-jj-15 font-semibold group-hover:text-[var(--md-sys-color-primary)] transition-colors">
              <InlineMath text={lesson.title} />
            </div>
          </button>
        ))}
      </div>
    </section>
  );
}
