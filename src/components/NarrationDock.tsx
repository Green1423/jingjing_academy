import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CircleAlert, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, RefreshCw, Sparkles, Square, Volume2 } from 'lucide-react';
import { AskUserCard } from '@/components/AskUserCard';
import { CommandApprovalCard } from '@/components/CommandApprovalCard';
import { InlineMath } from '@/components/MathMarkdown';
import { getActiveStage } from '@/utils/stepFlow';
import { useAcademyStore } from '@/store/useAcademyStore';
import { useViewportProfile } from '@/hooks/useViewportProfile';
import {
  narrationBeatsFromFocus,
  narrationBeatsSource,
  narrationTargetSignature,
  normalizeCompanionRichText,
  splitNarrationSegments,
} from '@/utils/narration';
import { NARRATION_TTS_SEGMENT_MAX_CHARS, containsMathFormula } from '@/utils/ttsReadScript';

interface NarrationDockProps {
  bubble: string | null;
  isThinking: boolean;
  pending?: boolean;
  className?: string;
  /** Completed Step opened the continuation-topic chooser in this dock. */
  extensionOpen?: boolean;
  extensionSuggestions?: string[];
  onSelectExtension?: (suggestion: string) => void;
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
  extensionOpen = false,
  extensionSuggestions = [],
  onSelectExtension,
}) => {
  const bySentence = useAcademyStore(s => getActiveStage(s.doc, s.activeSessionId) === 'slide');
  const speakNarration = useAcademyStore((s) => s.speakNarration);
  const prepareNarrationBeats = useAcademyStore((s) => s.prepareNarrationBeats);
  const showToast = useAcademyStore((s) => s.showToast);
  const setNarrationPageAnchor = useAcademyStore((s) => s.setNarrationPageAnchor);
  const setNarrationResumeAnchor = useAcademyStore((s) => s.setNarrationResumeAnchor);
  const stopSpeaking = useAcademyStore((s) => s.stopSpeaking);
  const { isCompact, isUltraShort } = useViewportProfile();
  const [userCollapsed, setUserCollapsed] = useState<boolean | null>(null);
  const isTtsSpeaking = useAcademyStore((s) => s.isTtsSpeaking);
  const autoAdvanceStep = useAcademyStore((s) => s.autoAdvanceStep);
  const pendingApproval = useAcademyStore((s) => s.pendingApproval);
  const autoAdvanceNarrationPage = useAcademyStore((s) => s.autoAdvanceNarrationPage);
  const narrationRead = useAcademyStore((s) => s.narrationRead);
  const ttsPlayback = useAcademyStore((s) => s.ttsPlayback);
  const focusBeats = useAcademyStore((s) => s.focusBeats);
  const focusTargetCardId = useAcademyStore((s) => s.focusTargetCardId);
  const focusPose = useAcademyStore((s) => s.focusPose);
  const readConfigKey = useAcademyStore(
    (s) =>
      `${s.config.ttsScriptProvider}/${s.config.ttsScriptModel}/${s.config.ttsScriptReasoningEffort}`,
  );
  const stepMode = useAcademyStore((s) => s.stepMode);
  const fallbackBeat = useMemo(
    () =>
      bubble
        ? { bubble, pose: focusPose, targetCardId: focusTargetCardId }
        : null,
    [bubble, focusPose, focusTargetCardId],
  );
  // Multiple stage_point_and_say calls in ONE Step are ordered beats. The
  // fallback keeps restored/legacy single-bubble Steps working unchanged.
  const beats = useMemo(
    () =>
      focusBeats.length > 0
        ? focusBeats
        : narrationBeatsFromFocus(null, fallbackBeat),
    [focusBeats, fallbackBeat],
  );
  const expectedSource = useMemo(() => narrationBeatsSource(beats), [beats]);
  const expectedTargets = useMemo(
    () =>
      narrationTargetSignature(
        beats.flatMap((beat) =>
          splitNarrationSegments(
            normalizeCompanionRichText(beat.bubble),
            NARRATION_TTS_SEGMENT_MAX_CHARS,
            bySentence,
          ).map(() => ({ targetCardId: beat.targetCardId ?? null })),
        ),
      ),
    [beats, bySentence],
  );
  const hasNarration = Boolean(bubble) || beats.length > 0;
  const hasFormula = useMemo(
    () => beats.some((beat) => containsMathFormula(beat.bubble)),
    [beats],
  );
  const [regenerating, setRegenerating] = useState(false);
  const readState =
    narrationRead?.source === expectedSource &&
    narrationRead.targetSignature === expectedTargets &&
    narrationRead.signature === readConfigKey
      ? narrationRead
      : null;
  const readyPages = readState?.ready ? readState.pages : null;
  // Display always consumes original Markdown pages. Conversion only fills the
  // TTS-only speechPages table; it must never overwrite the lesson script.
  const pages = useMemo(
    () =>
      readyPages ??
      beats.flatMap((beat) =>
        splitNarrationSegments(
          normalizeCompanionRichText(beat.bubble),
          NARRATION_TTS_SEGMENT_MAX_CHARS,
        ).map((text) => ({ text, targetCardId: beat.targetCardId ?? null })),
      ),
    [readyPages, expectedSource, beats, bySentence],
  );
  const [pageIndex, setPageIndex] = useState(() => {
    const anchor = useAcademyStore.getState().narrationResumeAnchor;
    return anchor && anchor.source === expectedSource ? Math.max(0, anchor.pageIndex) : 0;
  });
  const prevExpectedSourceRef = useRef(expectedSource);
  const safePageIndex = Math.min(pageIndex, Math.max(0, pages.length - 1));
  const textRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // Short boards scroll the text and pager together. Other phones scroll just the body.
    if (textRef.current) textRef.current.scrollTop = 0;
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [safePageIndex]);
  const currentRich = pages[safePageIndex]?.text ?? '';
  const playbackMatches = ttsPlayback?.source === expectedSource;
  const playingThisNarration = Boolean(isTtsSpeaking && playbackMatches && ttsPlayback?.active);

  useEffect(() => {
    if (prevExpectedSourceRef.current === expectedSource) return;
    prevExpectedSourceRef.current = expectedSource;
    const anchor = useAcademyStore.getState().narrationResumeAnchor;
    setPageIndex(anchor && anchor.source === expectedSource ? Math.max(0, anchor.pageIndex) : 0);
  }, [expectedSource]);

  useEffect(() => {
    if (!expectedSource || pages.length === 0) return;
    setNarrationResumeAnchor(expectedSource, safePageIndex);
  }, [expectedSource, safePageIndex, pages.length, setNarrationResumeAnchor]);

  // Eagerly convert every authoritative beat into the same read-script/pages
  // used by display and TTS, even when auto-read is off.
  useEffect(() => {
    if (!expectedSource || beats.length === 0) return;
    void prepareNarrationBeats(beats).catch(() => undefined);
  }, [expectedSource, readConfigKey, prepareNarrationBeats]);

  useEffect(() => {
    if (!expectedSource || pages.length === 0) return;
    setNarrationPageAnchor(pages[safePageIndex]?.targetCardId ?? null);
  }, [safePageIndex, pages, expectedSource, setNarrationPageAnchor]);

  // During audio playback the visible page follows the actual segment being
  // spoken. No estimated display timer can run ahead of or lag behind the voice.
  useEffect(() => {
    if (!playbackMatches || !ttsPlayback) return;
    setPageIndex(() => {
      const max = Math.max(0, pages.length - 1);
      return Math.min(Math.max(0, ttsPlayback.segmentIndex), max);
    });
  }, [playbackMatches, ttsPlayback?.segmentIndex, pages.length]);

  // Timed "自动播放" without synthesized voice (or after TTS falls back to
  // reading-time mode): follow the controller's page timeline over the exact
  // same original display pages. Never compete with real audio progress.
  useEffect(() => {
    if (!autoAdvanceStep || autoAdvanceNarrationPage === null || playingThisNarration) return;
    const max = Math.max(0, pages.length - 1);
    setPageIndex(Math.min(Math.max(0, autoAdvanceNarrationPage), max));
  }, [autoAdvanceStep, autoAdvanceNarrationPage, playingThisNarration, pages.length]);

  const jumpToPage = (next: number) => {
    const max = Math.max(0, pages.length - 1);
    const target = Math.min(max, Math.max(0, next));
    setPageIndex(target);
    setNarrationPageAnchor(pages[target]?.targetCardId ?? null);
    if (playbackMatches && ttsPlayback?.active) {
      // Seeking while playing restarts the same audio queue at the visible
      // segment, whose anchor is defined by the identical page table.
      void speakNarration(beats, target);
    }
  };

  const regenerateReadScript = async () => {
    if (regenerating || !hasFormula) return;
    setRegenerating(true);
    const wasSpeaking = playingThisNarration;
    if (wasSpeaking) stopSpeaking();
    try {
      const next = await prepareNarrationBeats(beats, { regenerate: true });
      showToast(
        next?.ready
          ? wasSpeaking
            ? '已重新生成口语读稿，旧播放已停止，可重新播放'
            : '已重新生成口语读稿，展示讲稿保持不变'
          : '重新生成口语读稿未完成，请重试',
      );
    } catch (error) {
      showToast(`重新生成口语读稿失败：${String(error)}`);
    } finally {
      setRegenerating(false);
    }
  };

  const showExtensionTopics = extensionOpen && extensionSuggestions.length > 0 && Boolean(onSelectExtension);
  const showApprovalInBubble = Boolean(pendingApproval) && !pending;
  const canCollapseBody = hasNarration && !isThinking && !pending && !showApprovalInBubble && !extensionOpen && isCompact;
  const readFailed = !isThinking && !readState?.ready && readState?.failed;
  const bodyCollapsed = canCollapseBody && (userCollapsed ?? (isUltraShort && !playingThisNarration));
  if (!pending && !showApprovalInBubble && !isThinking && !hasNarration && !showExtensionTopics) return null;

  // In the completed-Step continuation view only the exploration choices
  // belong here. The old lesson's transcript, read-aloud control, pagination,
  // and "小鲸鱼讲稿" label stay out of this transient page.
  if (extensionOpen && showExtensionTopics && !pending && !showApprovalInBubble) {
    return (
      <div
        data-testid="narration-dock"
        data-extension-only="true"
        aria-live="polite"
        onClick={(event) => event.stopPropagation()}
        className={`no-print jj-modal-pop w-full pointer-events-auto ${className}`}
      >
        <div
          data-testid="narration-extension-suggestions"
          className={`flex w-full flex-wrap items-center gap-1.5 px-4 py-3 md:px-5 md:py-3.5 ${
            stepMode ? 'border-t border-[var(--md-sys-color-outline-variant)]/70' : ''
          }`}
        >
          {extensionSuggestions.map((suggestion, index) => (
            <button
              key={`${index}:${suggestion}`}
              type="button"
              data-testid="narration-extension-suggestion"
              onClick={() => onSelectExtension?.(suggestion)}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--md-sys-color-primary)]/35 bg-[var(--md-sys-color-primary-container)] px-3 py-1.5 text-jj-11-5 font-medium text-[var(--md-sys-color-on-primary-container)] shadow-sm transition-colors hover:bg-[var(--md-sys-color-primary)] hover:text-[var(--md-sys-color-on-primary)]"
            >
              <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>继续延伸：{suggestion}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="narration-dock"
      data-read-state={readState ? (readState.ready ? 'ready' : readState.failed ? 'failed' : 'loading') : 'none'}
      aria-live="polite"
      onClick={(event) => event.stopPropagation()}
      className={`no-print jj-modal-pop w-full pointer-events-auto ${className}`}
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
      ) : showApprovalInBubble ? (
        <div
          data-testid="bubble-approval-window"
          className={`w-full p-2.5 md:p-3 ${
            stepMode
              ? 'border-t border-[var(--md-sys-color-outline-variant)]/70'
              : ''
          }`}
        >
          <CommandApprovalCard variant="bubble" />
        </div>
      ) : (
        <div
          className={`flex w-full items-start gap-2 md:gap-3 px-3 py-2 md:px-5 md:py-3.5 text-[var(--md-sys-color-on-surface)] jj-narration-row ${
            bodyCollapsed ? 'items-center py-1.5 md:py-1.5' : ''
          } ${
            stepMode
              ? 'border-t border-[var(--md-sys-color-outline-variant)]/70'
              : ''
          }`}
        >
          <span className={`px-2 py-0.5 rounded-full text-jj-10-5 font-medium inline-flex items-center gap-1 shrink-0 ${readFailed
            ? 'bg-[var(--md-sys-color-error-container)] text-[var(--md-sys-color-on-error-container)]'
            : 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'} ${bodyCollapsed ? '' : 'mt-0.5'}`}>
            {readFailed && <CircleAlert className="size-3 shrink-0" aria-hidden="true" />}
            {isThinking ? '思考中…' : readState && !readState.ready ? (readState.failed ? '读稿生成失败' : '正在准备语音…') : '小鲸鱼讲稿'}
          </span>
          <div ref={textRef} className="jj-narration-text flex-1 min-w-0 text-jj-13 leading-relaxed">
            {bodyCollapsed ? (
              <button
                type="button"
                onClick={() => setUserCollapsed(false)}
                className="block w-full truncate text-left text-jj-12 text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]"
                title="点击展开完整讲稿"
              >
                <InlineMath text={currentRich} className="truncate" />
              </button>
            ) : (
              <div ref={bodyRef} className={isCompact ? 'jj-narration-body max-h-[24dvh] overflow-y-auto overscroll-contain pr-1' : ''}>
                {hasNarration ? (
                  <span key={safePageIndex} className="block animate-jj-text-in">
                    <InlineMath text={currentRich} className="whitespace-pre-wrap break-words" />
                  </span>
                ) : (
                  <span className="text-[var(--md-sys-color-primary)]">
                    正在组织这段讲解...
                  </span>
                )}
              </div>
            )}
            {!bodyCollapsed && showExtensionTopics && (
              <div
                data-testid="narration-extension-suggestions"
                className="mt-2.5 flex flex-wrap items-center gap-1.5"
              >
                {extensionSuggestions.map((suggestion, index) => (
                  <button
                    key={`${index}:${suggestion}`}
                    type="button"
                    data-testid="narration-extension-suggestion"
                    onClick={() => onSelectExtension?.(suggestion)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[var(--md-sys-color-primary)]/35 bg-[var(--md-sys-color-primary-container)] px-3 py-1.5 text-jj-11-5 font-medium text-[var(--md-sys-color-on-primary-container)] shadow-sm transition-colors hover:bg-[var(--md-sys-color-primary)] hover:text-[var(--md-sys-color-on-primary)]"
                  >
                    <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>继续延伸：{suggestion}</span>
                  </button>
                ))}
              </div>
            )}
            {!bodyCollapsed && pages.length > 1 && (
              <div className="mt-1.5 flex items-center justify-end gap-1.5 text-jj-10 text-[var(--md-sys-color-on-surface-variant)]">
                <button
                  type="button"
                  data-testid="companion-page-prev"
                  aria-label="上一段讲解"
                  title="上一段讲解"
                  disabled={safePageIndex === 0}
                  onClick={() => jumpToPage(safePageIndex - 1)}
                  className="inline-grid place-items-center size-8 shrink-0 rounded-full border border-[var(--md-sys-color-outline)] bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface)] enabled:hover:bg-[var(--md-sys-color-surface-container-highest)] disabled:opacity-60 transition-colors"
                >
                  <ChevronLeft size={18} />
                </button>
                <span data-testid="companion-page-indicator" className="tabular-nums">
                  {safePageIndex + 1} / {pages.length}
                </span>
                <button
                  type="button"
                  data-testid="companion-page-next"
                  aria-label="下一段讲解"
                  title="下一段讲解"
                  disabled={safePageIndex >= pages.length - 1}
                  onClick={() => jumpToPage(safePageIndex + 1)}
                  className="inline-grid place-items-center size-8 shrink-0 rounded-full border border-[var(--md-sys-color-outline)] bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface)] enabled:hover:bg-[var(--md-sys-color-surface-container-highest)] disabled:opacity-60 transition-colors"
                >
                  <ChevronRight size={18} />
                </button>
                <span className="ml-0.5">分段</span>
              </div>
            )}
          </div>
          {hasNarration && (
            <div className="jj-narration-actions flex items-center gap-0.5 md:gap-1 shrink-0">
              {bodyCollapsed && pages.length > 1 && (
                <span
                  data-testid="companion-page-indicator"
                  className="mr-0.5 text-jj-10 tabular-nums text-[var(--md-sys-color-on-surface-variant)]"
                >
                  {safePageIndex + 1}/{pages.length}
                </span>
              )}
              {hasFormula && !isThinking && !bodyCollapsed && (
                <button
                  type="button"
                  data-testid="narration-regenerate"
                  aria-label="重新生成口语读稿"
                  aria-busy={regenerating || (Boolean(readState) && !readState?.ready && !readState?.failed)}
                  disabled={regenerating || (Boolean(readState) && !readState?.ready && !readState?.failed)}
                  onClick={() => void regenerateReadScript()}
                  className="p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-primary)] hover:bg-[var(--md-sys-color-surface-container-highest)] disabled:cursor-wait disabled:opacity-55 transition-colors"
                  title={
                    regenerating
                      ? '正在重新生成含公式段落的口语读稿…'
                      : readState?.failed
                        ? readState.error || '读稿生成失败，点击重试生成口语读稿'
                        : '重新生成口语读稿（仅含公式段落调用AI，不扩写短句、不改展示讲稿）'
                  }
                >
                  <RefreshCw className={`w-4 h-4 ${regenerating || (Boolean(readState) && !readState?.ready && !readState?.failed) ? 'animate-spin' : readState?.failed ? 'text-[var(--md-sys-color-error)]' : ''}`} />
                  <span className="sr-only">重新生成口语读稿</span>
                </button>
              )}
              <button
                type="button"
                data-testid="narration-play"
                aria-label={playingThisNarration ? '正在播放语音' : '开始播放语音'}
                aria-pressed={playingThisNarration}
                disabled={playingThisNarration || regenerating}
                onClick={() => void speakNarration(beats, safePageIndex)}
                className="p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-primary)] hover:bg-[var(--md-sys-color-surface-container-highest)] transition-colors"
                title={playingThisNarration ? '正在播放语音' : regenerating ? '正在重新生成读稿…' : '开始播放语音（独立于自动播放开关，不改变该设置）'}
              >
                <Volume2 className={`w-4 h-4 ${playingThisNarration ? 'jj-live-pulse text-[var(--md-sys-color-primary)]' : ''}`} />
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
              {canCollapseBody && (
                <button
                  type="button"
                  data-testid="narration-collapse-toggle"
                  aria-label={bodyCollapsed ? '展开讲稿正文' : '收起讲稿正文'}
                  aria-expanded={!bodyCollapsed}
                  onClick={() => setUserCollapsed(!bodyCollapsed)}
                  title={bodyCollapsed ? '展开讲稿正文' : '收起讲稿以腾出舞台空间'}
                  className="p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-primary)] hover:bg-[var(--md-sys-color-surface-container-highest)] transition-colors"
                >
                  {bodyCollapsed ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
