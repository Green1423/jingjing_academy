import React, { useEffect, useMemo, useState } from 'react';
import { Square, Volume2 } from 'lucide-react';
import { AskUserCard } from '@/components/AskUserCard';
import { InlineMath } from '@/components/MathMarkdown';
import { useAcademyStore } from '@/store/useAcademyStore';
import { estimateNarrationMs } from '@/utils/audio';
import { normalizeCompanionRichText, splitNarrationSegments, stripCompanionTags } from '@/utils/narration';

interface NarrationDockProps {
  bubble: string | null;
  isThinking: boolean;
  pending?: boolean;
  className?: string;
}

/**
 * The lower narration half of the shared StageFooter. The speaking text no
 * longer travels with the whale: it shares one rounded panel with the Step
 * rail, while CompanionPointer instances move next to the visually focused object.
 */
export const NarrationDock: React.FC<NarrationDockProps> = ({
  bubble,
  isThinking,
  pending = false,
  className = '',
}) => {
  const speakText = useAcademyStore((s) => s.speakText);
  const stopSpeaking = useAcademyStore((s) => s.stopSpeaking);
  const isTtsSpeaking = useAcademyStore((s) => s.isTtsSpeaking);
  const speechConfig = useAcademyStore((s) => s.speechConfig);
  const stepMode = useAcademyStore((s) => s.stepMode);
  const richBubble = bubble ? normalizeCompanionRichText(bubble) : '';
  const speechBubble = bubble ? stripCompanionTags(bubble) : '';
  const segments = useMemo(() => splitNarrationSegments(richBubble, 72), [richBubble]);
  const [pageIndex, setPageIndex] = useState(0);
  const safePageIndex = Math.min(pageIndex, Math.max(0, segments.length - 1));
  const currentRich = segments[safePageIndex] ?? '';
  const currentSpeech = stripCompanionTags(currentRich);

  useEffect(() => {
    setPageIndex(0);
  }, [richBubble]);

  useEffect(() => {
    if (
      !speechConfig.autoReadStepBubble ||
      isThinking ||
      pending ||
      segments.length <= 1 ||
      speechBubble.length === 0
    ) {
      return;
    }
    const ms = Math.max(2800, estimateNarrationMs(currentSpeech || stripCompanionTags(speechBubble)));
    const timer = window.setTimeout(() => {
      setPageIndex((value) => Math.min(segments.length - 1, value + 1));
    }, ms);
    return () => window.clearTimeout(timer);
  }, [currentSpeech, isThinking, pending, segments.length, speechBubble, speechConfig.autoReadStepBubble]);

  if (!pending && !isThinking && !bubble) return null;

  return (
    <div
      data-testid="narration-dock"
      aria-live="polite"
      onClick={(event) => event.stopPropagation()}
      className={`no-print ui-motion-pop w-full pointer-events-auto ${className}`}
    >
      {pending ? (
        <div
          className={`w-full ${
            stepMode
              ? 'border-t border-[var(--md-sys-color-outline-variant)]/70'
              : ''
          }`}
        >
          <AskUserCard variant="floating" />
        </div>
      ) : (
        <div
          className={`flex w-full items-start gap-3 px-4 py-3 text-[var(--md-sys-color-on-surface)] md:px-5 md:py-4 ${
            stepMode
              ? 'border-t border-[var(--md-sys-color-outline-variant)]/70'
              : ''
          }`}
        >
          <span className="px-2 py-0.5 mt-0.5 rounded-full text-jj-10-5 font-medium bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] shrink-0">
            {isThinking ? 'Thinking...' : '小鲸鱼讲稿'}
          </span>
          <div className="flex-1 min-w-0 text-jj-13 leading-relaxed">
            {bubble ? (
              <InlineMath text={currentRich} className="whitespace-pre-wrap break-words" />
            ) : (
              <span className="text-[var(--md-sys-color-primary)]">
                正在组织这段讲解...
              </span>
            )}
            {segments.length > 1 && (
              <div className="mt-1.5 flex items-center justify-end gap-1.5 text-jj-10 text-[var(--md-sys-color-on-surface-variant)]">
                <button
                  type="button"
                  data-testid="companion-page-prev"
                  aria-label="上一段讲解"
                  disabled={safePageIndex === 0}
                  onClick={() => setPageIndex(Math.max(0, safePageIndex - 1))}
                  className="w-6 h-6 rounded-full border border-[var(--md-sys-color-outline-variant)] hover:bg-[var(--md-sys-color-surface-container-highest)] disabled:opacity-35 transition-colors"
                >
                  ‹
                </button>
                <span data-testid="companion-page-indicator" className="tabular-nums">
                  {safePageIndex + 1} / {segments.length}
                </span>
                <button
                  type="button"
                  data-testid="companion-page-next"
                  aria-label="下一段讲解"
                  disabled={safePageIndex >= segments.length - 1}
                  onClick={() => setPageIndex(Math.min(segments.length - 1, safePageIndex + 1))}
                  className="w-6 h-6 rounded-full border border-[var(--md-sys-color-outline-variant)] hover:bg-[var(--md-sys-color-surface-container-highest)] disabled:opacity-35 transition-colors"
                >
                  ›
                </button>
                <span className="ml-0.5">分段</span>
              </div>
            )}
          </div>
          {bubble && (
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                data-testid="narration-play"
                aria-label="开始播放语音"
                onClick={() => void speakText(speechBubble || currentSpeech)}
                className="p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-primary)] hover:bg-[var(--md-sys-color-surface-container-highest)] transition-colors"
                title="开始播放语音（独立于自动播放开关，不改变该设置）"
              >
                <Volume2 className={`w-4 h-4 ${isTtsSpeaking ? 'animate-pulse text-[var(--md-sys-color-primary)]' : ''}`} />
                <span className="sr-only">开始播放语音</span>
              </button>
              {isTtsSpeaking && (
                <button
                  type="button"
                  data-testid="narration-stop"
                  aria-label="停止播放语音"
                  onClick={() => stopSpeaking()}
                  className="p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-error)] hover:bg-[var(--md-sys-color-surface-container-highest)] transition-colors"
                  title="停止当前语音（不会修改自动播放开关）"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span className="sr-only">停止播放语音</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
