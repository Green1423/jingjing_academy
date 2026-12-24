import { visiblePage } from '@/utils/slideLayers';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { shouldIgnoreStageShortcut } from '@/utils/stageShortcuts';
import { slideStepIds } from '@/utils/slideSteps';
import { normalizeCompanionRichText, slideSentenceAt, slideSentences, splitNarrationSegments, stripCompanionTags } from '@/utils/narration';
import { NARRATION_TTS_SEGMENT_MAX_CHARS } from '@/utils/ttsReadScript';
import { createSlidePlayer } from './slidePlayer';
import type { SlidePresentOverlayProps } from './SlidePresentOverlay';

export function useSlidePresentation(p: SlidePresentOverlayProps) {
  const { activeFrame: frame, safeFrameIdx: index, groups, mode, stepMode, focusTargetCardId,
    stepNarration, presenceState = 'open' } = p;
  const root = useRef<HTMLDivElement>(null);
  const player = useRef<ReturnType<typeof createSlidePlayer> | null>(null);
  const lastPage = useRef(index);
  const outgoing = useRef<{ index: number; visible: Set<string> } | null>(null);
  const [replay, setReplay] = useState(0);
  const [{ count, sentence }, setProgress] = useState({ count: 0, sentence: 0 });
  const sentences = useMemo(() => slideSentences(stepNarration), [stepNarration]);
  const manualSource = useRef('');
  const read = useAcademyStore(s => s.narrationRead);
  const playback = useAcademyStore(s => s.ttsPlayback);
  const anchor = useAcademyStore(s => stepMode ? s.narrationResumeAnchor : null);
  const speaking = Boolean(playback?.active && playback.source === manualSource.current);
  const stopOwnVoice = () => {
    const st = useAcademyStore.getState();
    if (st.ttsPlayback?.active && st.ttsPlayback.source === manualSource.current) st.stopSpeaking();
    manualSource.current = '';
  };
  // Store snapshots can replace all frame references mid-sentence. Only restart on a changed plan.
  const plan = useMemo(() => JSON.stringify([frame.id, stepNarration, groups, frame.blocks.map(b => b.id)]),
    [frame, stepNarration, groups]);
  useLayoutEffect(() => {
    if (presenceState !== 'open' || !root.current) return;
    player.current = createSlidePlayer(root.current, groups, mode, lastPage.current > index,
      (count, sentence) => setProgress({ count, sentence }));
    lastPage.current = index;
    return () => {
      if (player.current) {
        outgoing.current = { index, visible: player.current.visibleBlockIds() };
        player.current.dispose();
      }
      player.current = null;
      stopOwnVoice();
    };
  }, [plan, index, replay, mode, presenceState]);

  useEffect(() => {
    if (stepMode && mode === 'show' && !frame.animations && groups.length) {
      player.current?.legacyFocus(focusTargetCardId);
    }
  }, [plan, index, replay, stepMode, focusTargetCardId, presenceState, mode]);

  useEffect(() => {
    if (!sentences.length || mode !== 'show') return;
    const voice = playback?.active && (stepMode || speaking) ? playback : null;
    const source = voice?.source ?? anchor?.source;
    const page = voice?.segmentIndex ?? anchor?.pageIndex;
    if (!source || page === undefined) return;
    // The original lecture text remains usable when speech preparation is pending or fails.
    const visible = read?.source === source && read.pages.length ? read.pages : null;
    const target = visible?.[page]?.targetCardId;
    if (stepMode && target && target !== frame.id && !frame.blocks.some(b => b.id === target)) return;
    const pages = visible?.map(p => p.text) ??
      splitNarrationSegments(normalizeCompanionRichText(source), NARRATION_TTS_SEGMENT_MAX_CHARS, true);
    const n = slideSentenceAt(sentences, pages, page);
    if (n) player.current?.seek(n);
  }, [sentences, mode, playback, anchor, speaking, read, plan, index, replay, presenceState, stepMode]);

  function speak() {
    if (speaking) return stopOwnVoice();
    if (!stepNarration) return;
    manualSource.current = stripCompanionTags(stepNarration);
    const from = sentences.slice(0, Math.max(0, sentence - 1))
      .reduce((n, s) => n + splitNarrationSegments(s, NARRATION_TTS_SEGMENT_MAX_CHARS).length, 0);
    void useAcademyStore.getState().speakText(stepNarration, from);
  }
  function exit() {
    // Esc only suppresses automatic reopening during this same lecture.
    p.manualExitPresentRef.current = stepMode;
    p.setPresenting(false);
  }
  function goToPage(page: number) {
    if (stepMode) {
      const { doc, jumpToStep } = useAcademyStore.getState();
      const step = slideStepIds(p.frames, doc.steps).indexOf(p.frames[page].id);
      if (step >= 0) {
        jumpToStep(doc.steps[step].stepIndex);
        return;
      }
    }
    p.setFrameIdx(page);
  }
  function changePage(direction: 1 | -1) {
    const page = stepMode ? index + direction : visiblePage(p.frames, index + direction, direction);
    if (page >= 0 && page < p.frames.length) goToPage(page);
  }
  function next(keyboard = false) {
    if (mode === 'preview') return;
    if (player.current?.next(mode === 'show' && !stepMode && !speaking)) return;
    if (mode === 'show' && (!stepMode || keyboard)) changePage(1);
  }
  function previous() {
    if (mode === 'preview') return;
    if (player.current?.back()) return;
    if (mode === 'show') changePage(-1);
  }
  useEffect(() => {
    if (presenceState !== 'open') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (shouldIgnoreStageShortcut(e)) return;
      if (e.key === 'Escape') exit();
      else if (['ArrowRight', ' ', 'Enter', 'PageDown'].includes(e.key)) next(true);
      else if (['ArrowLeft', 'PageUp'].includes(e.key)) previous();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });
  return { root, outgoing, replayId: replay, count, sentence, sentences, speak, speaking, exit, next: () => next(), previous,
    seek(n: number) { stopOwnVoice(); player.current?.seek(n); },
    replay: () => setReplay(r => r + 1),
    object(id: string) { player.current?.object(id); },
    recorded: player.current?.clicks.length ?? 0,
    save() { if (player.current?.clicks.length) p.onRecord(player.current.clicks); exit(); },
  };
}
