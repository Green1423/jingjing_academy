import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { StickyNote } from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import type { SlideBlock, SlideBlockContent } from '@/types/models';
import { slideReadiness } from '@/utils/slideReadiness';
import { type MarqueeRect } from '@/components/StageMarqueeOverlay';
import { captureSlideRegionPng } from '@/utils/stageCapture';
import { exportArtifactWithDialog } from '@/api/kernel';

import { SLIDE_THEMES, getRevealSteps, type SlideThemeId } from '@/components/slide/slidePresets';
import {
  cloneSlideBlock,
  cloneSlideFrame,
  createSlideBlock,
  createSlideFrame,
} from '@/components/slide/slideDeckFactory';
import {
  useEditorCanvasScale,
  usePresentationCanvasScale,
} from '@/components/slide/useSlideCanvasScale';
import { useSlidePlaybackSync } from '@/components/slide/useSlidePlaybackSync';
import { useSlideKeyboardShortcuts } from '@/components/slide/useSlideKeyboardShortcuts';
import { useSlideBlockDrag } from '@/components/slide/useSlideBlockDrag';
import { SlideEditorToolbar } from '@/components/slide/SlideEditorToolbar';
import { SlideOverview } from '@/components/slide/SlideOverview';
import { SlideFrameStrip } from '@/components/slide/SlideFrameStrip';
import { SlideStage } from '@/components/slide/SlideStage';
import { SlideInspector } from '@/components/slide/SlideInspector';
import { SlidePresentOverlay } from '@/components/slide/SlidePresentOverlay';
import { usePresence } from '@/utils/motion';
import {
  createSlideChartBlock,
  createSlideFlowchartBlock,
} from '@/components/slide/slideDiagramBlocks';
import { ChartBuilderModal } from '@/components/diagram/ChartBuilderModal';
import type { ChartSpec } from '@/utils/chartTemplates';
import type { FlowchartNodeKind } from '@/utils/flowchartCatalog';
import { onStageMenuAction } from '@/components/contextmenu/stageMenuBus';

/**
 * Full-featured 16:9 (1920x1080 logical) Study Slide Studio — orchestration layer.
 * - Zero auto-layout: strictly respects exact coordinates designed by AI (`slide_create_deck`) or user.
 * - Full direct manipulation: drag-to-move, resize handles (SE/E/S), layer order, exact X/Y/W/H inputs.
 * - Complete editors for Text/LaTeX, Callout (4 tones + Markdown), Table (cells/rows/cols), Image (URL/upload).
 * - Auto-follows AI's `focusTargetCardId` across frames during page-by-page explanation.
 * - Fullscreen Presentation Playback mode with step reveal & keyboard controls.
 *
 * State, derived values and document operations live here; rendering is delegated to
 * the focused modules in `./slide/` (toolbar, frame strip, stage, inspector, overview,
 * presentation overlay) and their hooks (`useSlide*`).
 */
export const SlideEditorView: React.FC = () => {
  const { slideDeck,
    steps,
    pinTags,
    stepMode,
    isRunning,
    focusTargetCardId,
    focusPose,
    focusBubble,
    isThinking,
    mutateDocument,
    undoDocument,
    redoDocument,
    setChatDrawerOpen,
    deletePinTag,
    selectedSlideBlockId,
    setSelectedSlideBlockId,
    speakText,
    showToast, } = useAcademyStore(
    useShallow((s) => ({ slideDeck: s.doc.slideDeck, steps: s.doc.steps, pinTags: s.doc.pinTags, stepMode: s.stepMode, isRunning: s.isRunning, focusTargetCardId: s.focusTargetCardId, focusPose: s.focusPose, focusBubble: s.focusBubble, isThinking: s.isThinking, mutateDocument: s.mutateDocument, undoDocument: s.undoDocument, redoDocument: s.redoDocument, setChatDrawerOpen: s.setChatDrawerOpen, deletePinTag: s.deletePinTag, selectedSlideBlockId: s.selectedSlideBlockId, setSelectedSlideBlockId: s.setSelectedSlideBlockId, speakText: s.speakText, showToast: s.showToast })),
  );

  const [frameIdx, setFrameIdx] = useState(0);
  const [selectedBlockId, setSelectedBlockIdState] = useState<string | null>(null);
  const setSelectedBlockId = useCallback(
    (id: string | null) => {
      setSelectedBlockIdState(id);
      setSelectedSlideBlockId(id);
    },
    [setSelectedSlideBlockId],
  );
  useEffect(() => {
    if (selectedSlideBlockId !== selectedBlockId) {
      setSelectedBlockIdState(selectedSlideBlockId);
    }
  }, [selectedSlideBlockId]);
  const [previewStep, setPreviewStep] = useState<number | null>(null);
  const [expandedPinId, setExpandedPinId] = useState<string | null>(null);
  const [slideTheme, setSlideTheme] = useState<SlideThemeId>('paper');
  const [showGridGuides, setShowGridGuides] = useState(false);
  const [overviewMode, setOverviewMode] = useState(false);
  const [showPresentNotes, setShowPresentNotes] = useState(false);
  const [presenting, setPresenting] = useState(false);
  const [presentRevealIdx, setPresentRevealIdx] = useState(0);
  const [chartBuilderOpen, setChartBuilderOpen] = useState(false);
  const manualExitPresentRef = useRef(false);
  const isExplainingActive = stepMode;
  const presentPresence = usePresence(presenting);

  const stageHostRef = useRef<HTMLDivElement>(null);
  const stageBoxRef = useRef<HTMLDivElement>(null);
  const presentHostRef = useRef<HTMLDivElement>(null);

  const frames = slideDeck.frames;
  const safeFrameIdx = Math.min(frameIdx, Math.max(0, frames.length - 1));
  const activeFrame = frames[safeFrameIdx];
  const selectedBlock = activeFrame?.blocks.find((b) => b.id === selectedBlockId) ?? null;
  const theme = SLIDE_THEMES[slideTheme];
  const readiness = useMemo(() => slideReadiness({ slideDeck, steps }), [slideDeck, steps]);

  // AI focus-following, auto presentation entry, reveal-step sync and frame-index clamping.
  useSlidePlaybackSync({
    frames,
    frameIdx,
    safeFrameIdx,
    setFrameIdx,
    focusTargetCardId,
    focusBubble,
    stepMode,
    isRunning,
    presenting,
    activeFrame,
    setPresenting,
    setPresentRevealIdx,
    manualExitPresentRef,
    slideReady: readiness.ready,
  });

  // Proportional ResizeObservers for the editor canvas and the fullscreen presentation overlay.
  const { scale } = useEditorCanvasScale(stageHostRef);
  const presentScale = usePresentationCanvasScale(presentHostRef, presentPresence.mounted && Boolean(activeFrame), stepMode);

  const activeRevealSteps = useMemo(() => getRevealSteps(activeFrame), [activeFrame]);

  const updateActiveFrameBlocks = useCallback(
    (fn: (blocks: SlideBlock[]) => SlideBlock[]) => {
      mutateDocument((d) => ({
        ...d,
        slideDeck: {
          ...d.slideDeck,
          frames: d.slideDeck.frames.map((f, i) =>
            i === safeFrameIdx ? { ...f, blocks: fn(f.blocks) } : f,
          ),
        },
      }));
    },
    [mutateDocument, safeFrameIdx],
  );

  const slideShortcutActionsRef = useRef({
    startPresent: () => {},
    toggleOverview: () => {},
    duplicateCurrent: () => {},
    addNew: () => {},
  });

  // Keyboard shortcuts: presentation controls + editor navigation/deletion.
  useSlideKeyboardShortcuts({
    presenting,
    presentRevealIdx,
    activeRevealSteps,
    safeFrameIdx,
    frames,
    selectedBlockId,
    setPresenting,
    setPresentRevealIdx,
    setFrameIdx,
    setSelectedBlockId,
    undoDocument,
    redoDocument,
    updateActiveFrameBlocks,
    onStartPresent: () => slideShortcutActionsRef.current.startPresent(),
    onToggleOverview: () => slideShortcutActionsRef.current.toggleOverview(),
    onDuplicateFrame: () => slideShortcutActionsRef.current.duplicateCurrent(),
    onAddFrame: () => slideShortcutActionsRef.current.addNew(),
    shortcutsSuspended: chartBuilderOpen,
  });

  // Pointer drag & resize handling for blocks on the active frame.
  const { dragState, setDragState, preview } = useSlideBlockDrag(
    scale, presenting || overviewMode ? undefined : activeFrame, updateActiveFrameBlocks,
  );

  const focusedBlock =
    activeFrame?.blocks.find((b) => b.id === focusTargetCardId) ??
    (activeFrame && activeFrame.blocks.length > 0 ? activeFrame.blocks[0] : null);

  const resolveSlideCapture = useCallback(
    (rect: MarqueeRect, hostRect: DOMRect) => {
      const boxRect = stageBoxRef.current?.getBoundingClientRect();
      const ox = boxRect ? boxRect.left - hostRect.left : 0;
      const oy = boxRect ? boxRect.top - hostRect.top : 0;

      let left = Math.min(rect.x1, rect.x2);
      let top = Math.min(rect.y1, rect.y2);
      let right = Math.max(rect.x1, rect.x2);
      let bottom = Math.max(rect.y1, rect.y2);
      if (right - left < 16 && bottom - top < 16) {
        left = Math.max(0, left - 90);
        top = Math.max(0, top - 60);
        right = Math.min(hostRect.width, right + 90);
        bottom = Math.min(hostRect.height, bottom + 60);
      }

      const sx1 = Math.max(0, (left - ox) / Math.max(scale, 0.05));
      const sy1 = Math.max(0, (top - oy) / Math.max(scale, 0.05));
      const sx2 = Math.min(1920, (right - ox) / Math.max(scale, 0.05));
      const sy2 = Math.min(1080, (bottom - oy) / Math.max(scale, 0.05));

      const snapshotDataUrl = captureSlideRegionPng(
        {
          x: Math.min(sx1, sx2),
          y: Math.min(sy1, sy2),
          w: Math.max(240, Math.abs(sx2 - sx1)),
          h: Math.max(160, Math.abs(sy2 - sy1)),
        },
        activeFrame,
      );

      const popoverW = Math.min(340, Math.max(260, hostRect.width - 24));
      return {
        screenX: Math.max(12, Math.min(hostRect.width - popoverW - 12, right + 12)),
        screenY: Math.max(12, Math.min(hostRect.height - 270 - 12, top)),
        flowPinX: Math.round(Math.max(40, Math.min(1820, sx2 - 16))),
        flowPinY: Math.round(Math.max(30, Math.min(1000, sy1 + 12))),
        snapshotDataUrl,
      };
    },
    [activeFrame, scale],
  );

  const addBlock = (kind: SlideBlockContent['kind']) => {
    const newBlock = createSlideBlock(kind, activeFrame?.blocks.length ?? 0);
    updateActiveFrameBlocks((bs) => [...bs, newBlock]);
    setSelectedBlockId(newBlock.id);
  };

  const handleInsertFlowchart = (kind: FlowchartNodeKind) => {
    const newBlock = createSlideFlowchartBlock(activeFrame?.blocks ?? [], kind);
    updateActiveFrameBlocks((bs) => [...bs, newBlock]);
    setSelectedBlockId(newBlock.id);
  };

  const handleInsertChart = (spec: ChartSpec) => {
    const newBlock = createSlideChartBlock(activeFrame?.blocks ?? [], spec);
    updateActiveFrameBlocks((bs) => [...bs, newBlock]);
    setSelectedBlockId(newBlock.id);
    setChartBuilderOpen(false);
  };

  const duplicateSelectedBlock = () => {
    if (!selectedBlock) return;
    const copy = cloneSlideBlock(selectedBlock);
    updateActiveFrameBlocks((bs) => [...bs, copy]);
    setSelectedBlockId(copy.id);
  };

  const bringBlockToFront = () => {
    if (!selectedBlockId) return;
    updateActiveFrameBlocks((bs) => {
      const target = bs.find((b) => b.id === selectedBlockId);
      if (!target) return bs;
      return [...bs.filter((b) => b.id !== selectedBlockId), target];
    });
  };

  const addFrame = () => {
    const newFrame = createSlideFrame(frames.length);
    mutateDocument((d) => ({
      ...d,
      slideDeck: {
        ...d.slideDeck,
        frames: [...d.slideDeck.frames, newFrame],
      },
    }));
    setFrameIdx(frames.length);
    setSelectedBlockId(null);
  };

  const duplicateFrame = (idx: number) => {
    const src = frames[idx];
    if (!src) return;
    const cloned = cloneSlideFrame(src);
    mutateDocument((d) => {
      const next = [...d.slideDeck.frames];
      next.splice(idx + 1, 0, cloned);
      return { ...d, slideDeck: { ...d.slideDeck, frames: next } };
    });
    setFrameIdx(idx + 1);
    setSelectedBlockId(null);
  };

  const moveFrame = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= frames.length) return;
    mutateDocument((d) => {
      const next = [...d.slideDeck.frames];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return { ...d, slideDeck: { ...d.slideDeck, frames: next } };
    });
    setFrameIdx(target);
  };

  const deleteFrame = (idx: number) => {
    if (frames.length <= 1) {
      showToast('至少需要保留 1 页幻灯片');
      return;
    }
    mutateDocument((d) => ({
      ...d,
      slideDeck: {
        ...d.slideDeck,
        frames: d.slideDeck.frames.filter((_, i) => i !== idx),
      },
    }));
    setFrameIdx(Math.max(0, idx - 1));
    setSelectedBlockId(null);
  };

  const handleImageUpload = (file: File | null) => {
    if (!file || !selectedBlock || selectedBlock.content.kind !== 'image') return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      updateActiveFrameBlocks((bs) =>
        bs.map((b) =>
          b.id === selectedBlock.id && b.content.kind === 'image'
            ? { ...b, content: { ...b.content, src: dataUrl } }
            : b,
        ),
      );
      showToast(`已嵌入图片：${file.name}`);
    };
    reader.readAsDataURL(file);
  };

  const handleExport = async (fmt: 'pptx' | 'pdf') => {
    try {
      const res = await exportArtifactWithDialog(
        fmt,
        slideDeck.title.replace(/[^\w\u4e00-\u9fa5-]+/g, '_'),
      );
      if (res) showToast(`Slide 已导出：${res}`);
    } catch (e) {
      showToast(`导出失败：${String(e)}`);
    }
  };

  const maxRevealInFrame = Math.max(0, ...activeRevealSteps);

  slideShortcutActionsRef.current = {
    startPresent: () => {
      setOverviewMode(false);
      setPresentRevealIdx(0);
      setPresenting(true);
    },
    toggleOverview: () => setOverviewMode((v) => !v),
    duplicateCurrent: () => duplicateFrame(safeFrameIdx),
    addNew: () => addFrame(),
  };

  useEffect(() => {
    return onStageMenuAction((action) => {
      switch (action.type) {
        case 'slide:toggle-overview':
          setOverviewMode((v) => !v);
          return;
        case 'slide:start-present':
          setOverviewMode(false);
          setPresentRevealIdx(0);
          setPresenting(true);
          return;
        case 'slide:duplicate-current':
          duplicateFrame(safeFrameIdx);
          return;
        default:
          return;
      }
    });
  }, [safeFrameIdx, duplicateFrame]);

  return (
    <div className="w-full h-full flex flex-col overflow-hidden bg-[var(--md-sys-color-surface)]">
      <SlideEditorToolbar
        onAddBlock={addBlock}
        onOpenChartBuilder={() => setChartBuilderOpen(true)}
        onInsertFlowchart={handleInsertFlowchart}
        showGridGuides={showGridGuides}
        onToggleGridGuides={() => setShowGridGuides((v) => !v)}
        overviewMode={overviewMode}
        onToggleOverview={() => setOverviewMode((v) => !v)}
        slideTheme={slideTheme}
        onSelectTheme={setSlideTheme}
        maxRevealInFrame={maxRevealInFrame}
        previewStep={previewStep}
        onAdvancePreview={() =>
          setPreviewStep((p) => (p === null ? 1 : p >= maxRevealInFrame ? null : p + 1))
        }
        onStartPresent={() => {
          setPresentRevealIdx(activeRevealSteps.length > 0 ? 0 : 0);
          setPresenting(true);
        }}
        onExport={handleExport}
      />

      {/* Slide 备课提示：只有整套 Slide 与每页讲稿都就绪后，Step 模式才允许开讲 / 自动进入放映 */}
      {stepMode && !readiness.ready && (
        <div className="no-print flex items-center justify-center gap-1.5 px-3 py-1.5 text-jj-11-5 font-medium bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-tertiary)] border-b border-[var(--md-sys-color-outline-variant)] shrink-0">
          <StickyNote className="w-3.5 h-3.5 shrink-0" />
          <span className="text-center leading-snug">{readiness.hint}</span>
        </div>
      )}

      {/* 3-Pane Slide Studio or Slide Grid Overview */}
      {overviewMode ? (
        <SlideOverview
          deckTitle={slideDeck.title}
          frames={frames}
          safeFrameIdx={safeFrameIdx}
          theme={theme}
          slideTheme={slideTheme}
          onOpenFrame={(idx) => {
            setFrameIdx(idx);
            setSelectedBlockId(null);
            setOverviewMode(false);
          }}
          onClose={() => setOverviewMode(false)}
          onAddFrame={addFrame}
        />
      ) : (
        <div className="jj-slide-layout flex-1 flex flex-col md:flex-row min-h-0 overflow-hidden">
          <SlideFrameStrip
            frames={frames}
            safeFrameIdx={safeFrameIdx}
            theme={theme}
            slideTheme={slideTheme}
            onSelectFrame={(idx) => {
              setFrameIdx(idx);
              setSelectedBlockId(null);
              setPreviewStep(null);
            }}
            onMoveFrame={moveFrame}
            onDuplicateFrame={duplicateFrame}
            onDeleteFrame={deleteFrame}
            onAddFrame={addFrame}
          />

          <SlideStage
            stageHostRef={stageHostRef}
            stageBoxRef={stageBoxRef}
            activeFrame={preview ?? activeFrame}
            frames={frames}
            safeFrameIdx={safeFrameIdx}
            deckTitle={slideDeck.title}
            theme={theme}
            slideTheme={slideTheme}
            scale={scale}
            showGridGuides={showGridGuides}
            presenting={presenting}
            isExplainingActive={isExplainingActive}
            isThinking={isThinking}
            focusPose={focusPose}
            focusedBlock={focusedBlock}
            selectedBlockId={selectedBlockId}
            previewStep={previewStep}
            dragState={dragState}
            pinTags={pinTags ?? []}
            expandedPinId={expandedPinId}
            onBackgroundClick={() => {
              setExpandedPinId(null);
              setSelectedBlockId(null);
            }}
            onSelectBlock={setSelectedBlockId}
            onDragStateChange={setDragState}
            onQuickSwitchFrame={(idx) => {
              setFrameIdx(idx);
              setSelectedBlockId(null);
            }}
            onTogglePin={(id) => setExpandedPinId((cur) => (cur === id ? null : id))}
            onDeletePin={(id) => {
              if (expandedPinId === id) setExpandedPinId(null);
              deletePinTag(id);
            }}
            onPinCreated={(id) => setExpandedPinId(id)}
            onSpeak={(text) => void speakText(text)}
            onOpenChat={() => setChatDrawerOpen(true)}
            onResolveCapture={resolveSlideCapture}
          />

          <SlideInspector
            selectedBlock={selectedBlock}
            activeFrame={activeFrame}
            framesCount={frames.length}
            safeFrameIdx={safeFrameIdx}
            deckTitle={slideDeck.title}
            slideTheme={slideTheme}
            onSelectTheme={setSlideTheme}
            updateActiveFrameBlocks={updateActiveFrameBlocks}
            onSelectBlock={setSelectedBlockId}
            onBringToFront={bringBlockToFront}
            onDuplicateBlock={duplicateSelectedBlock}
            onImageUpload={handleImageUpload}
            mutateDocument={mutateDocument}
          />
        </div>
      )}

      {/* Fullscreen Presentation Playback Overlay (auto-launched during Slide explanation!) */}
      {presentPresence.mounted && activeFrame && (
        <SlidePresentOverlay
          presenceState={presentPresence.state}
          presentHostRef={presentHostRef}
          frames={frames}
          activeFrame={activeFrame}
          safeFrameIdx={safeFrameIdx}
          deckTitle={slideDeck.title}
          theme={theme}
          slideTheme={slideTheme}
          presentScale={presentScale}
          activeRevealSteps={activeRevealSteps}
          presentRevealIdx={presentRevealIdx}
          setPresentRevealIdx={setPresentRevealIdx}
          setFrameIdx={setFrameIdx}
          setPresenting={setPresenting}
          manualExitPresentRef={manualExitPresentRef}
          focusedBlock={focusedBlock}
          isExplainingActive={isExplainingActive}
          isThinking={isThinking}
          focusPose={focusPose}
          stepMode={stepMode}
          showPresentNotes={showPresentNotes}
          onTogglePresentNotes={() => setShowPresentNotes((v) => !v)}
          onOpenChat={() => setChatDrawerOpen(true)}
        />
      )}

      <ChartBuilderModal
        open={chartBuilderOpen}
        onOpenChange={setChartBuilderOpen}
        onInsert={handleInsertChart}
      />
    </div>
  );
};
