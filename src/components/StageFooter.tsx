import React from 'react';
import { NarrationDock } from '@/components/NarrationDock';
import { StepControlBar } from '@/components/StepControlBar';
import { useAcademyStore } from '@/store/useAcademyStore';

/**
 * The single bottom footer shared by every teaching stage, styled like one VN
 * message panel: a top Step rail and the lecturer's narration box underneath
 * live inside the same rounded surface, separated by a hairline divider.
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
  if (!stepMode && !hasSocratic && !pendingQuestion) return null;

  return (
    <footer
      data-testid="stage-footer"
      className="no-print relative z-[60] w-full shrink-0 px-2 md:px-4 py-2 md:py-3"
    >
      <div className="w-full">
        <div className="flex w-full flex-col overflow-hidden rounded-3xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-high)]/95 shadow-2xl backdrop-blur-md">
          <StepControlBar embedded />
          {(stepMode || pendingQuestion) && (
            <NarrationDock
              bubble={stepMode ? focusBubble : null}
              isThinking={stepMode && isThinking}
              pending={Boolean(pendingQuestion)}
            />
          )}
        </div>
      </div>
    </footer>
  );
};
