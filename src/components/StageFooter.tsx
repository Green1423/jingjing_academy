import React from 'react';
import { NarrationDock } from '@/components/NarrationDock';
import { StepControlBar } from '@/components/StepControlBar';
import { useAcademyStore } from '@/store/useAcademyStore';

/**
 * The single bottom footer shared by every teaching stage.
 * Top row: Step controls. Bottom row: the lecturer's fixed narration text.
 * Because it is a real flex footer (not two unrelated overlays), the stage
 * gives up its height once and the two rows can never cover each other.
 */
export const StageFooter: React.FC = () => {
  const stepMode = useAcademyStore((s) => s.stepMode);
  const handoverActive = useAcademyStore((s) => s.handoverActive);
  const config = useAcademyStore((s) => s.config);
  const isRunning = useAcademyStore((s) => s.isRunning);
  const isThinking = useAcademyStore((s) => s.isThinking);
  const socraticModalOpen = useAcademyStore((s) => s.socraticModalOpen);
  const pendingQuestion = useAcademyStore((s) => s.pendingQuestion);
  const focusBubble = useAcademyStore((s) => s.focusBubble);
  const hasSocratic = (handoverActive || config.teachingMode === 'socratic-drill') &&
    !isRunning && !socraticModalOpen;
  const hasNarration = Boolean(pendingQuestion || focusBubble || isThinking);
  if (!stepMode && !hasSocratic && !hasNarration) return null;

  return (
    <footer
      data-testid="stage-footer"
      className="no-print relative z-[60] w-full shrink-0 border-t border-[var(--md-sys-color-outline-variant)]/70 bg-[var(--md-sys-color-surface-container-lowest)]/95 px-2 md:px-4 py-2 md:py-3"
    >
      <div className="mx-auto flex w-full max-w-[880px] flex-col items-center gap-2">
        <StepControlBar embedded />
        <NarrationDock
          bubble={focusBubble}
          isThinking={isThinking}
          pending={Boolean(pendingQuestion)}
        />
      </div>
    </footer>
  );
};
