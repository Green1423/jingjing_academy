import React, { useEffect, useMemo, useState } from 'react';
import { Square, Volume2 } from 'lucide-react';
import { AskUserCard } from '@/components/AskUserCard';
import { InlineMath } from '@/components/MathMarkdown';
import { useAcademyStore } from '@/store/useAcademyStore';
import { normalizeCompanionRichText, splitNarrationSegments, stripCompanionTags } from '@/utils/narration';
import { NARRATION_TTS_SEGMENT_MAX_CHARS } from '@/utils/ttsReadScript';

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
  const prepareNarrationRead = useAcademyStore((s) => s.prepareNarrationRead);
  const stopSpeaking = useAcademyStore((s) => s.stopSpeaking);
  const isTtsSpeaking = useAcademyStore((s) => s.isTtsSpeaking);
  const narrationRead = useAcademyStore((s) => s.narrationRead);
  const ttsPlayback = useAcademyStore((s) => s.ttsPlayback);
  const readConfigKey = useAcademyStore(
    (s) =>
      `${s.config.ttsScriptProvider}/${s.config.ttsScriptModel}/${s.config.ttsScriptReasoningEffort}`,
  );
  const stepMode = useAcademyStore((s) => s.stepMode);
  const originalRich = bubble ? normalizeCompanionRichText(bubble) : '';
  const speechBubble = bubble ? stripCompanionTags(bubble).trim() : '';
  const readState =
    narrationRead?.source === speechBubble &&
    narrationRead.signature === readConfigKey
      ? narrationRead
      : null;
  const displayText = readState?.ready ? readState.text : originalRich;
  // The on-screen pages and the TTS queue use the SAME read-script and limit.
  const segments = useMemo(
    () => splitNarrationSegments(displayText, NARRATION_TTS_SEGMENT_MAX_CHARS),
    [displayText],
  );
  const [pageIndex, setPageIndex] = useState(0);
  const safePageIndex = Math.min(pageIndex, Math.max(0, segments.length - 1));
  const currentRich = segments[safePageIndex] ?? '';
  const playbackMatches = ttsPlayback?.source === speechBubble;
  const playingThisNarration = isTtsSpeaking && playbackMatches && ttsPlayback?.active;

  useEffect(() => {
    setPageIndex(0);
  }, [speechBubble]);

  // Eagerly turn every visible narration into the same read-script used by TTS,
  // even when auto-read is off. The store is in memory only; source stays original.
  useEffect(() => {
    if (!speechBubble) return;
    void prepareNarrationRead(speechBubble);
  }, [speechBubble, readConfigKey, prepareNarrationRead]);

  // During audio playback the visible page follows the actual segment being
  // spoken. No estimated display timer can run ahead of or lag behind the voice.
  useEffect(() => {
    if (!playbackMatches || !ttsPlayback) return;
    setPageIndex(() => {
      const max = Math.max(0, segments.length - 1);
      return Math.min(Math.max(0, ttsPlayback.segmentIndex), max);
    });
  }, [playbackMatches, ttsPlayback?.segmentIndex, segments.length]);

  const jumpToPage = (next: number) => {
    const max = Math.max(0, segments.length - 1);
    const target = Math.min(max, Math.max(0, next));
    setPageIndex(target);
    if (playbackMatches && ttsPlayback?.active) {
      // Seeking while playing restarts the same audio queue at the visible segment.
      void speakText(speechBubble, target);
    }
  };

  if (!pending && !isThinking && !bubble) return null;

  return (
    <div
      data-testid="narration-dock"
      data-read-state={readState ? (readState.ready ? 'ready' : 'loading') : 'none'}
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
            {isThinking ? 'Thinking...' : readState && !readState.ready ? '正在准备读稿…' : '小鲸鱼讲稿'}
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
                  onClick={() => jumpToPage(safePageIndex - 1)}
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
                  onClick={() => jumpToPage(safePageIndex + 1)}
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
                onClick={() => void speakText(speechBubble, safePageIndex)}
                className="p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-primary)] hover:bg-[var(--md-sys-color-surface-container-highest)] transition-colors"
                title="开始播放语音（独立于自动播放开关，不改变该设置）"
              >
                <Volume2 className={`w-4 h-4 ${playingThisNarration ? 'animate-pulse text-[var(--md-sys-color-primary)]' : ''}`} />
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
