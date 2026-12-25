import { selectedMathSource } from '@/utils/mathSelection';
import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAcademyStore } from '@/store/useAcademyStore';
import { DeferredDialog, LoadingStatus, NotebookTransferStatus } from '@/components/LoadingStatus';
import { closeLab, useLabStore } from '@/store/interactiveLab';
import { Sidebar } from '@/components/Sidebar';
import { TopBar } from '@/components/TopBar';
import { TelemetryBar } from '@/components/TelemetryBar';
import { AppContextMenu } from '@/components/AppContextMenu';
import { NotificationHost } from '@/components/NotificationHost';
import { ConfirmActionHost } from '@/components/ConfirmActionHost';
import { isMainlineWithBranches } from '@/utils/mainlineHall';
import { useGlobalShortcuts } from '@/hooks/useGlobalShortcuts';
import { getViewportProfile, useNarrowViewport } from '@/hooks/useViewportProfile';

const InteractiveLabView = lazy(() => import('@/components/InteractiveLabView'));

const SessionView = lazy(() =>
  import('@/components/SessionView').then((m) => ({ default: m.SessionView })),
);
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
const KeyboardShortcutsModal = lazy(() =>
  import('@/components/KeyboardShortcutsModal').then((m) => ({ default: m.KeyboardShortcutsModal })),
);

function WorkspaceDialogs({ shortcutsOpen, onShortcutsChange }: {
  shortcutsOpen: boolean; onShortcutsChange: (open: boolean) => void;
}) {
  const lab = useLabStore(s => s.selection);
  const { card, create, socratic, material, settings, book } = useAcademyStore(useShallow(s => ({
    card: Boolean(s.editingCardId), create: s.createModalOpen, socratic: s.socraticModalOpen,
    material: Boolean(s.viewingMaterialId), settings: s.settingsOpen, book: s.doc.id,
  })));
  useEffect(() => {
    if (lab && lab.notebookId !== book) closeLab();
  }, [book, lab]);
  return (
    <>
      {lab && lab.notebookId === book && (
        <DeferredDialog active label="正在加载实验室">
          <InteractiveLabView key={book + '/' + (lab.labId ?? '')} {...lab} />
        </DeferredDialog>
      )}
      <DeferredDialog active={card} label="正在加载卡片编辑器"><NoteEditorModal /></DeferredDialog>
      <DeferredDialog key={book} active={create} retain label="正在加载新建窗口"><CreateResourceModal /></DeferredDialog>
      <DeferredDialog active={socratic} retain label="正在加载问题"><SocraticQuestionModal /></DeferredDialog>
      <DeferredDialog active={material} label="正在加载资料"><MaterialViewerModal /></DeferredDialog>
      <DeferredDialog active={settings} retain label="正在加载设置"><SettingsView /></DeferredDialog>
      <DeferredDialog active={shortcutsOpen} retain label="正在加载快捷键">
        <KeyboardShortcutsModal open={shortcutsOpen} onOpenChange={onShortcutsChange} />
      </DeferredDialog>
      <Suspense fallback={null}><OnboardingTour /></Suspense>
    </>
  );
}

export const App: React.FC = () => {
  const { bootstrap,
    viewMode,
    stageActive,
    checkDueSchedules,
  } = useAcademyStore(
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
        checkDueSchedules: s.checkDueSchedules,
      };
    }),
  );
  const sidebarOpen = useAcademyStore((s) => s.sidebarOpen);
  const isNarrow = useNarrowViewport();
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const toggleShortcuts = useCallback(() => setShortcutsOpen((open) => !open), []);
  useGlobalShortcuts(toggleShortcuts);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);
  useEffect(() => {
    // Auto-collapse persistent sidebar when rotating/resizing into phone or 2.17:1 landscape phone.
    let wasPhoneLike = getViewportProfile().isPhoneLike;
    const onResize = () => {
      const next = getViewportProfile().isPhoneLike;
      if (next && !wasPhoneLike) {
        const s = useAcademyStore.getState();
        if (s.sidebarOpen) s.setSidebarOpen(false);
      }
      wasPhoneLike = next;
    };
    window.addEventListener('resize', onResize, { passive: true });
    window.addEventListener('orientationchange', onResize, { passive: true });
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);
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
    <div onCopy={event => {
      if (event.defaultPrevented || (event.target instanceof Element &&
        event.target.closest('input, textarea, [contenteditable="true"]'))) return;
      const text = selectedMathSource(window.getSelection(), event.clipboardData);
      if (text === null) return;
      event.clipboardData.setData('text/plain', text);
      event.preventDefault();
    }} className="jj-safe-area-frame w-full h-[100dvh] flex overflow-hidden bg-[var(--md-sys-color-surface)] text-[var(--md-sys-color-on-surface)]">
      {/* Gemini-Style Collapsible Sidebar (Desktop persistent / Mobile modal drawer) */}
      <Sidebar />

      {/* Main Column */}
      <div inert={isNarrow && sidebarOpen} className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        <TopBar />

        <div key={viewMode} className="flex-1 flex min-h-0 overflow-hidden relative ui-view-enter">
          <Suspense fallback={<LoadingStatus label="正在加载界面" />}>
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

        {/* Bottom TelemetryBar only when a full-screen teaching stage is active (otherwise UnifiedComposer renders it directly beneath the input!) */}
        {stageActive && <TelemetryBar />}
      </div>

      <NotificationHost />
      <WorkspaceDialogs shortcutsOpen={shortcutsOpen} onShortcutsChange={setShortcutsOpen} />
      <NotebookTransferStatus />
      <AppContextMenu />

      <ConfirmActionHost />
    </div>
  );
};

export default App;
