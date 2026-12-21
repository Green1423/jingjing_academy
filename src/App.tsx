import React, { Suspense, lazy, useEffect, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { AlarmClock, Play, X } from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { Sidebar } from '@/components/Sidebar';
import { TopBar } from '@/components/TopBar';
import { TelemetryBar } from '@/components/TelemetryBar';
import { SessionView } from '@/components/SessionView';
import { AppContextMenu } from '@/components/AppContextMenu';
import { RetryBanner } from '@/components/RetryBanner';
import { ConfirmActionHost } from '@/components/ConfirmActionHost';
import { usePresence } from '@/utils/motion';
import { isMainlineWithBranches } from '@/utils/mainlineHall';

const MaterialViewerModal = lazy(() =>
  import('@/components/MaterialViewerModal').then((m) => ({ default: m.MaterialViewerModal })),
);
const NotebookHubView = lazy(() =>
  import('@/components/NotebookHubView').then((m) => ({ default: m.NotebookHubView })),
);
const SettingsView = lazy(() =>
  import('@/components/SettingsView').then((m) => ({ default: m.SettingsView })),
);
const NewNotebookView = lazy(() =>
  import('@/components/NewNotebookView').then((m) => ({ default: m.NewNotebookView })),
);
const ExamBankView = lazy(() =>
  import('@/components/ExamBankView').then((m) => ({ default: m.ExamBankView })),
);
const WrongBookView = lazy(() =>
  import('@/components/WrongBookView').then((m) => ({ default: m.WrongBookView })),
);
const NoteEditorModal = lazy(() =>
  import('@/components/NoteEditorModal').then((m) => ({ default: m.NoteEditorModal })),
);
const CreateResourceModal = lazy(() =>
  import('@/components/CreateResourceModal').then((m) => ({ default: m.CreateResourceModal })),
);
const SocraticQuestionModal = lazy(() =>
  import('@/components/SocraticQuestionModal').then((m) => ({ default: m.SocraticQuestionModal })),
);
const OnboardingTour = lazy(() =>
  import('@/components/OnboardingTour').then((m) => ({ default: m.OnboardingTour })),
);

export const App: React.FC = () => {
  const { bootstrap,
    viewMode,
    stageActive,
    toastMessage,
    dueSchedule,
    checkDueSchedules,
    triggerStudyScheduleNow,
    dismissDueSchedule, } = useAcademyStore(
    useShallow((s) => {
      // Keep the shell subscribed to derived booleans, not the whole document:
      // streaming deltas replace doc every frame even though this component
      // only needs to know whether the hall is visible and whether a stage
      // owns the bottom telemetry strip.
      const session = s.viewMode === 'session'
        ? (s.doc.sessions ?? []).find((item) => item.id === s.activeSessionId) ?? null
        : null;
      const hallVisible = Boolean(
        session && s.viewMode === 'session' && s.mainlineHallOpen
        && isMainlineWithBranches(s.doc, session.id),
      );
      return {
        bootstrap: s.bootstrap,
        viewMode: s.viewMode,
        stageActive: Boolean(session && session.activeStage !== 'none') && !hallVisible,
        toastMessage: s.toastMessage,
        dueSchedule: s.dueSchedule,
        checkDueSchedules: s.checkDueSchedules,
        triggerStudyScheduleNow: s.triggerStudyScheduleNow,
        dismissDueSchedule: s.dismissDueSchedule,
      };
    }),
  );
  const toastPresence = usePresence(Boolean(toastMessage), 140);
  const lastToastRef = useRef<string | null>(null);
  if (toastMessage) lastToastRef.current = toastMessage;
  const visibleToast = toastMessage ?? lastToastRef.current;

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);
  useEffect(() => {
    // Warm the eight poses once so narration pose swaps never flash a blank frame.
    for (const pose of ['explaining', 'thinking', 'caution', 'celebrating', 'idle', 'writing', 'handover', 'curious']) {
      const image = new Image();
      image.src = `/sprites/${pose}.webp`;
    }
  }, []);

  // Poll scheduled check-ins every 30s so Study Concierge reminders fire on time
  useEffect(() => {
    checkDueSchedules();
    const timer = window.setInterval(checkDueSchedules, 30_000);
    return () => window.clearInterval(timer);
  }, [checkDueSchedules]);

  return (
    <div className="jj-safe-area-frame w-full h-[100dvh] flex overflow-hidden bg-[var(--md-sys-color-surface)] text-[var(--md-sys-color-on-surface)]">
      {/* Gemini-Style Collapsible Sidebar (Desktop persistent / Mobile modal drawer) */}
      <Sidebar />

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        <TopBar />

        <div key={viewMode} className="flex-1 flex min-h-0 overflow-hidden relative ui-view-enter">
          <Suspense fallback={null}>
            {viewMode === 'new-notebook' ? (
              <NewNotebookView />
            ) : viewMode === 'hub' ? (
              <NotebookHubView />
            ) : viewMode === 'exam-bank' ? (
              <ExamBankView />
            ) : viewMode === 'wrong-book' ? (
              <WrongBookView />
            ) : (
              <SessionView />
            )}
          </Suspense>
        </div>

        {/* Flow-layout retry bar (never overlaps the composer) */}
        <RetryBanner />

        {/* Bottom TelemetryBar only when a full-screen teaching stage is active (otherwise UnifiedComposer renders it directly beneath the input!) */}
        {stageActive && <TelemetryBar />}
      </div>

      {/* Focused Modals & Context Menu (Heavy modals dynamically loaded via Suspense) */}
      <Suspense fallback={null}>
        <NoteEditorModal />
        <CreateResourceModal />
        <SocraticQuestionModal />
        <MaterialViewerModal />
        <SettingsView />
        {/* First-launch whale-girl tour; loaded only after the app shell paints. */}
        <OnboardingTour />
      </Suspense>
      <AppContextMenu />

      {/* Due Study Schedule Reminder Toast Card */}
      {dueSchedule && (
        <div className="no-print fixed top-16 right-4 z-[68] w-[min(340px,92vw)] p-4 rounded-2xl bg-[var(--md-sys-color-surface-container-high)]/95 border border-[var(--md-sys-color-tertiary)]/55 shadow-2xl space-y-2.5 animate-fade-in-up">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="w-7 h-7 rounded-xl bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-tertiary)] flex items-center justify-center shrink-0">
                <AlarmClock className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="text-xs font-semibold truncate">定时抽查到点啦！</div>
                <div className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)] truncate">
                  {dueSchedule.title}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={dismissDueSchedule}
              className="p-1 rounded-full hover:bg-white/10"
              title="15 分钟后再提醒"
              aria-label="15 分钟后再提醒"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={dismissDueSchedule}
              className="px-3 py-1 rounded-full text-jj-11 bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-highest)]"
            >
              稍后提醒
            </button>
            <button
              type="button"
              onClick={() => void triggerStudyScheduleNow(dueSchedule.id)}
              className="inline-flex items-center gap-1 px-3.5 py-1 rounded-full text-jj-11 font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]"
            >
              <Play className="w-3 h-3" />
              <span>立即抽查</span>
            </button>
          </div>
        </div>
      )}

      {/* Subtle M3 Snackbar Toast — 常驻的单一 live region，让读屏器能播报随后出现的 toast 文案 */}
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="no-print pointer-events-none fixed top-16 left-1/2 -translate-x-1/2 max-w-[90vw] z-[70]"
      >
        {toastPresence.mounted && visibleToast && (
          <div data-state={toastPresence.state} className="jj-toast px-4 py-2 rounded-full bg-[var(--md-sys-color-surface-container-highest)]/95 text-[var(--md-sys-color-on-surface)] text-xs shadow-2xl border border-[var(--md-sys-color-outline-variant)] text-center">
            {visibleToast}
          </div>
        )}
      </div>

      <ConfirmActionHost />
    </div>
  );
};

export default App;
