import React, { useEffect, useState } from 'react';
import { NarrationDock } from '@/components/NarrationDock';
import { StepControlBar } from '@/components/StepControlBar';
import { useAcademyStore } from '@/store/useAcademyStore';
import { isStepCompletedNow } from '@/utils/stepFlow';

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
  const pendingApproval = useAcademyStore((s) => s.pendingApproval);
  const focusBubble = useAcademyStore((s) => s.focusBubble);
  const steps = useAcademyStore((s) => s.doc.steps);
  const activeStepIndex = useAcademyStore((s) => s.activeStepIndex);
  const lessonCompleted = useAcademyStore((s) => s.lessonCompleted);
  const lessonNextSuggestions = useAcademyStore((s) => s.lessonNextSuggestions);
  const activeSessionId = useAcademyStore((s) => s.activeSessionId);
  // Extension chooser is transient view state, never persisted into a Step or
  // another session. It only exists for the completed final Step.
  const [extensionOpen, setExtensionOpen] = useState(false);
  const isCompletedNow = isStepCompletedNow({ steps }, activeStepIndex, lessonCompleted);
  const activeSnap = steps.find((step) => step.stepIndex === activeStepIndex);
  const extensionSuggestions =
    activeSnap?.nextSuggestions && activeSnap.nextSuggestions.length > 0
      ? activeSnap.nextSuggestions
      : lessonNextSuggestions;
  useEffect(() => {
    setExtensionOpen(false);
  }, [isCompletedNow, stepMode, activeSessionId, activeStepIndex]);
  useEffect(() => {
    if (!isCompletedNow || extensionSuggestions.length === 0) setExtensionOpen(false);
  }, [isCompletedNow, extensionSuggestions.length]);
  const handleSelectExtension = (suggestion: string) => {
    setExtensionOpen(false);
    const store = useAcademyStore.getState();
    if (store.stepMode && store.activeStepIndex > 0) void store.sendStepFollowup(suggestion);
    else void store.sendPrompt(suggestion, false, null);
  };
  const hasSocratic = (handoverActive || config.teachingMode === 'socratic-drill') &&
    !isRunning && !socraticModalOpen;
  if (!stepMode && !hasSocratic && !pendingQuestion && !pendingApproval) return null;

  return (
    <footer
      data-testid="stage-footer"
      className="jj-stage-footer no-print relative z-[60] w-full shrink-0 px-2 md:px-4 py-1.5 md:py-2.5"
    >
      <div className="w-full">
        <div className="jj-stage-footer-shell flex w-full flex-col overflow-hidden rounded-2xl md:rounded-3xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-high)]/95 shadow-2xl">
          <StepControlBar
            embedded
            extensionOpen={extensionOpen}
            onOpenExtension={() => setExtensionOpen(true)}
            onCloseExtension={() => setExtensionOpen(false)}
          />
          {(stepMode || pendingQuestion || pendingApproval) && (
            <NarrationDock
              bubble={stepMode ? focusBubble : null}
              isThinking={stepMode && isThinking}
              pending={Boolean(pendingQuestion)}
              extensionOpen={extensionOpen && isCompletedNow}
              extensionSuggestions={extensionSuggestions}
              onSelectExtension={handleSelectExtension}
            />
          )}
        </div>
      </div>
    </footer>
  );
};
