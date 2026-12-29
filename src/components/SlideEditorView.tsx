import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { StickyNote } from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import type { SlideBlock, SlideBlockContent, SlideFrame } from '@/types/models';
import { slideReadiness } from '@/utils/slideReadiness';
import { isStepBranchSession } from '@/utils/sessionBranches';
import { type MarqueeRect } from '@/components/StageMarqueeOverlay';
import { captureSlideRegionPng } from '@/utils/stageCapture';
import { exportArtifactWithDialog } from '@/api/kernel';

import { SLIDE_THEMES, type SlideThemeId } from '@/components/slide/slidePresets';
import {
  createSlideBlock,
  createSlideFrame,
} from '@/components/slide/slideDeckFactory';
import {
  useEditorCanvasScale,
  usePresentationCanvasScale,
} from '@/components/slide/useSlideCanvasScale';
import { useSlidePlaybackSync } from '@/components/slide/useSlidePlaybackSync';
import { useSlideAnimationEditor } from './slide/useSlideAnimationEditor';
import { getViewportProfile } from '@/hooks/useViewportProfile';
import { useSlideHome } from './slide/useSlideHome';
import { useSlideKeyboardShortcuts } from '@/components/slide/useSlideKeyboardShortcuts';
import { useSlideBlockDrag } from '@/components/slide/useSlideBlockDrag';
import { layerSelection, visiblePage, layoutSlide } from '@/utils/slideLayers';
import { animationGroups, projectedGroups, frameAnimations, cloneSlideFrame, maskAtStep, withSlideBlocks, recordedTimings } from '@/utils/slideAnimations';
import type { PlaybackMode } from './slide/slidePlayer';
import { SlideEditorToolbar, type SlideTab } from '@/components/slide/SlideEditorToolbar';
import { SlideOverview } from '@/components/slide/SlideOverview';
import { SlideFrameStrip } from '@/components/slide/SlideFrameStrip';
import { SlideStage } from '@/components/slide/SlideStage';
import { SlideInspector, type InspectorPane } from '@/components/slide/SlideInspector';
import { SlidePresentOverlay } from '@/components/slide/SlidePresentOverlay';
import { usePresence } from '@/utils/motion';
import { serializeChartFence } from '@/utils/chartMarkdown';
import { createSlideDiagramBlock } from '@/components/slide/slideDiagramBlocks';
import { ChartBuilderModal } from '@/components/diagram/ChartBuilderModal';
import type { ChartSpec } from '@/utils/chartTemplates';
import type { InsertFlowchart } from './diagram/FlowchartInsertButton';
import { onStageMenuAction } from '@/components/contextmenu/stageMenuBus';
import { removeSlide } from './slide/removeSlide';
import { reorderSlides, slideStepIds } from '@/utils/slideSteps';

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

  const lecturePageId = useAcademyStore(s => s.stepMode ? s.doc.steps[s.activeStepIndex - 1]?.slideFrameId : null);
  const inFollowup = useAcademyStore(s => s.stepMode &&
    isStepBranchSession(s.doc.sessions?.find(session => session.id === s.activeSessionId)));
  const marqueeMode = useAcademyStore(s => s.marqueeMode);
  const [frameIdx, setFrameIdxState] = useState(0);
  const [transitionPreview, setTransitionPreview] = useState(0);
  const [previewStep, setPreviewStep] = useState<number | null>(null);
  // Preview belongs to one page, including when navigation happens inside overview.
  const setFrameIdx = useCallback((idx: React.SetStateAction<number>) => {
    setFrameIdxState(idx);
    setTransitionPreview(0);
    setPreviewStep(null);
  }, []);
  const selectedBlockId = selectedSlideBlockId;
  const [group, setGroup] = useState<{ frame: string; ids: string[] }>();
  const setSelectedBlockId = useCallback((id: string | null) => {
    setGroup(undefined);
    setSelectedSlideBlockId(id);
  }, [setSelectedSlideBlockId]);
  const [expandedPinId, setExpandedPinId] = useState<string | null>(null);
  const slideTheme = slideDeck.theme === 'academic' || slideDeck.theme === 'dark' ? slideDeck.theme : 'paper';
  const setSlideTheme = (theme: SlideThemeId) => {
    if (theme !== slideTheme) mutateDocument(d => ({ ...d, slideDeck: { ...d.slideDeck, theme } }));
  };
  const [aids, setAids] = useState({ rulers: false, grid: false, guides: false, autoAlign: true });
  const [pane, setPane] = useState<InspectorPane>('properties');
  const [overviewMode, setOverviewMode] = useState(false);
  const [showStepScript, setShowStepScript] = useState(false);
  const [presenting, setPresenting] = useState(false);
  const presentationTrigger = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (presenting) return;
    const trigger = presentationTrigger.current;
    presentationTrigger.current = null;
    if (trigger?.isConnected && (document.activeElement === document.body || document.activeElement?.closest('.jj-present-overlay'))) {
      trigger.focus({ preventScroll: true });
    }
  }, [presenting]);
  const [playMode, setPlayMode] = useState<PlaybackMode>('show');
  const [tab, setTab] = useState<SlideTab>('开始');
  const [collapsed, setCollapsed] = useState(() => {
    const viewport = getViewportProfile();
    return viewport.width < 1280 || viewport.isCompact;
  });
  const [chartBuilderOpen, setChartBuilderOpen] = useState(false);
  const manualExitPresentRef = useRef(false);
  const isExplainingActive = stepMode;
  const presentPresence = usePresence(presenting);

  const stageHostRef = useRef<HTMLDivElement>(null);
  const stageBoxRef = useRef<HTMLDivElement>(null);
  const presentHostRef = useRef<HTMLDivElement>(null);

  const frames = slideDeck.frames;
  // Undo/redo and Step commands may change the order without a local navigation.
  const previousPage = useRef<{ index: number; id?: string }>({ index: -1 });
  const retained = previousPage.current.index === frameIdx && frames[frameIdx]?.id !== previousPage.current.id
    ? frames.findIndex(f => f.id === previousPage.current.id) : -1;
  const safeFrameIdx = retained >= 0 ? retained : Math.min(frameIdx, Math.max(0, frames.length - 1));
  useLayoutEffect(() => {
    previousPage.current = { index: safeFrameIdx, id: frames[safeFrameIdx]?.id };
  }, [frames, safeFrameIdx]);
  const stepNumbers = useMemo(() => {
    const numbers = new Map<string, number>();
    slideStepIds(frames, steps).forEach((id, i) => {
      if (id && !numbers.has(id)) numbers.set(id, steps[i].stepIndex);
    });
    return numbers;
  }, [frames, steps]);
  const activeFrame = frames[safeFrameIdx];
  const stepNumber = activeFrame && stepNumbers.get(activeFrame.id);
  const boundStep = stepNumber ? steps[stepNumber - 1] : undefined;
  const stepNarration = boundStep && boundStep.stepIndex === stepNumber && !boundStep.focus.handover
    ? boundStep.focus.bubble?.trim() : undefined;
  const selectedBlock = activeFrame?.blocks.find((b) => b.id === selectedBlockId && !b.locked && !b.hidden) ?? null;
  const selectedIds = useMemo(() => {
    if (!selectedBlock) return new Set<string>();
    const ids = group?.frame === activeFrame.id && group.ids.at(-1) === selectedBlock.id
      ? group.ids : [selectedBlock.id];
    return new Set(layerSelection(activeFrame.blocks, ids));
  }, [group, activeFrame, selectedBlock]);
  const selectMany = (ids: string[]) => {
    setGroup(ids.length > 1 ? { frame: activeFrame.id, ids } : undefined);
    setSelectedSlideBlockId(ids.at(-1) ?? null);
  };
  const theme = SLIDE_THEMES[slideTheme];
  const readiness = useMemo(() => slideReadiness({ slideDeck, steps }), [slideDeck, steps]);
  // A follow-up intentionally carries only the Step prefix ending at the fork.
  const slideReady = readiness.ready || (inFollowup && frames.some(f => f.id === lecturePageId));

  // AI focus-following, auto presentation entry, reveal-step sync and frame-index clamping.
  useSlidePlaybackSync({
    frames,
    frameIdx,
    safeFrameIdx,
    setFrameIdx,
    focusTargetCardId,
    lecturePageId,
    focusBubble,
    stepMode,
    isRunning,
    setPresenting,
    manualExitPresentRef,
    slideReady,
  });

  // Proportional ResizeObservers for the editor canvas and the fullscreen presentation overlay.
  const { scale, sidePager, lift } = useEditorCanvasScale(stageHostRef, !overviewMode, aids.rulers);
  const presentScale = usePresentationCanvasScale(presentHostRef, presentPresence.mounted && Boolean(activeFrame), stepMode);

  const items = useMemo(() => frameAnimations(activeFrame), [activeFrame]);
  const groups = useMemo(() => animationGroups(items, activeFrame), [items, activeFrame]);
  const playbackGroups = useMemo(() => projectedGroups(groups, activeFrame), [groups, activeFrame]);
  const maskedBlocks = useMemo(() => maskAtStep(playbackGroups, previewStep), [playbackGroups, previewStep]);
  const badges = useMemo(() => {
    const numbers = new Map<string, number>();
    items.forEach((a, i) => { if (!numbers.has(a.blockId)) numbers.set(a.blockId, i + 1); });
    return numbers;
  }, [items]);

  const updateFrame = (patch: Partial<Pick<SlideFrame, 'animations' | 'transition' | 'hidden'>>) => {
    setPreviewStep(null);
    mutateDocument(d => ({
      ...d, slideDeck: { ...d.slideDeck, frames: d.slideDeck.frames.map((f, i) =>
        i === safeFrameIdx ? { ...f, ...patch } : f) },
    }));
  };

  const animationEditor = useSlideAnimationEditor(activeFrame, items, groups, selectedIds, selectedBlock?.id,
    setSelectedBlockId, updateFrame);

  const updateActiveFrameBlocks = useCallback(
    (fn: (blocks: SlideBlock[]) => SlideBlock[]) => {
      mutateDocument((d) => ({
        ...d,
        slideDeck: {
          ...d.slideDeck,
          frames: d.slideDeck.frames.map((f, i) =>
            i === safeFrameIdx ? withSlideBlocks(f, fn(f.blocks)) : f,
          ),
        },
      }));
    },
    [mutateDocument, safeFrameIdx],
  );

  const openEditor = (panel: InspectorPane = 'properties') => {
    setPane(panel);
    setOverviewMode(false);
    setCollapsed(false);
  };
  const home = useSlideHome({ deck: slideDeck, index: safeFrameIdx, selected: selectedBlock,
    selectedIds, selectMany, select: setSelectedBlockId, edit: updateActiveFrameBlocks, mutate: mutateDocument, openEditor });

  const slideShortcutActionsRef = useRef({
    startPresent: () => {},
    toggleOverview: () => {},
    duplicateCurrent: () => {},
    addNew: () => {},
  });

  // Keyboard shortcuts: presentation controls + editor navigation/deletion.
  useSlideKeyboardShortcuts({
    home, onSearch: () => { setOverviewMode(false); setTab('开始'); home.setSearchOpen(true); },
    presenting,
    safeFrameIdx,
    frames,
    selectedBlockId: selectedBlock?.id ?? null,
    setFrameIdx,
    setSelectedBlockId,
    undoDocument,
    redoDocument,
    onStartPresent: () => slideShortcutActionsRef.current.startPresent(),
    onToggleOverview: () => slideShortcutActionsRef.current.toggleOverview(),
    onDuplicateFrame: () => slideShortcutActionsRef.current.duplicateCurrent(),
    onAddFrame: () => slideShortcutActionsRef.current.addNew(),
    shortcutsSuspended: chartBuilderOpen || marqueeMode,
  });

  // Pointer drag & resize handling for blocks on the active frame.
  const { dragState, setDragState, preview, snapLines } = useSlideBlockDrag(
    scale, presenting || overviewMode ? undefined : activeFrame, updateActiveFrameBlocks, selectedIds, aids.autoAlign,
  );

  const focusedBlock =
    activeFrame?.blocks.find(b => !b.hidden && b.id === focusTargetCardId) ??
    activeFrame?.blocks.find(b => !b.hidden) ?? null;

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

  const addBlock = (kind: Exclude<SlideBlockContent['kind'], 'callout'>) => {
    const block = createSlideBlock(kind, home.count);
    if (block.content.kind === 'image') block.content.src = '';
    home.insert(block);
  };

  const handleInsertFlowchart: InsertFlowchart = (_, markdown) => {
    home.insert(createSlideDiagramBlock(activeFrame?.blocks ?? [], markdown));
  };

  const handleInsertChart = (spec: ChartSpec) => {
    home.insert(createSlideDiagramBlock(activeFrame?.blocks ?? [], serializeChartFence(spec)));
    setChartBuilderOpen(false);
  };

  const bringBlockToFront = () => home.arrange('front');

  const selectFrame = (idx: number) => {
    setFrameIdx(idx);
    setSelectedBlockId(null);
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
    selectFrame(frames.length);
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
    selectFrame(idx + 1);
  };

  const reorderFrame = (from: number, to: number) => {
    const state = useAcademyStore.getState();
    if (from === to || !frames[from] || !frames[to] || state.doc.slideDeck.frames !== frames) return;
    if (state.isRunning || state.isThinking) {
      showToast('正在生成讲解，请稍候再调整页序');
      return;
    }
    if (!mutateDocument(doc => reorderSlides(doc, from, to))) return;
    previousPage.current.index = -1;
    const activeId = state.stepMode && state.focusTargetCardId
      ? frames.find(f => f.id === state.focusTargetCardId || f.blocks.some(b => b.id === state.focusTargetCardId))?.id
      : undefined;
    const current = lecturePageId ?? activeId;
    const position = current ? useAcademyStore.getState().doc.slideDeck.frames.findIndex(f => f.id === current) : -1;
    selectFrame(position >= 0 ? position : to);
  };

  const moveFrame = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= frames.length) return;
    reorderFrame(idx, target);
  };

  const deleteFrame = async (idx: number) => {
    if (await removeSlide(idx)) selectFrame(Math.max(0, idx - 1));
  };

  const imageReader = useRef<FileReader | null>(null);
  useEffect(() => () => imageReader.current?.abort(), [slideDeck.id, activeFrame?.id]);
  const handleImageUpload = (file: File | null, replace?: SlideBlock) => {
    if (!file) return;
    imageReader.current?.abort();
    const reader = imageReader.current = new FileReader();
    reader.onerror = () => showToast('无法读取图片，请重新选择');
    reader.onload = () => {
      if (typeof reader.result !== 'string' || !reader.result) return;
      const src = reader.result;
      if (replace) {
        updateActiveFrameBlocks(bs => bs.map(b =>
          !b.locked && b.id === replace.id && b.content.kind === 'image' ? { ...b, content: { ...b.content, src } } : b));
      } else {
        home.insert({ ...createSlideBlock('image', home.count), content: { kind: 'image', src, caption: '' } });
      }
      showToast(`已嵌入图片：${file.name}`);
    };
    reader.readAsDataURL(file);
  };

  const handleExport = async (fmt: 'pptx' | 'pdf') => {
    try {
      const safeName =
        slideDeck.title.replace(/[^\w\u4e00-\u9fa5-]+/g, '_').replace(/^_+|_+$/g, '') ||
        'slide-deck';
      const res = await exportArtifactWithDialog(fmt, safeName);
      if (res) showToast(`Slide 已导出：${res}`);
    } catch (e) {
      showToast(`导出失败：${String(e)}`);
    }
  };

  const toggleAid = (key: keyof typeof aids) => setAids(current => ({ ...current, [key]: !current[key] }));
  const toggleHidden = () => updateFrame({ hidden: !activeFrame.hidden });
  const maxRevealInFrame = playbackGroups.length;
  const startPresent = (mode: PlaybackMode, first = false) => {
    if (!frames.length) return;
    let start = first ? 0 : safeFrameIdx;
    if (mode === 'show' && !stepMode && frames[start].hidden) {
      start = visiblePage(frames, start, 1);
      if (start < 0) start = visiblePage(frames, 0, 1);
      if (start < 0) { showToast('所有幻灯片已隐藏，请先显示至少一页'); return; }
    }
    if (first || start !== safeFrameIdx) selectFrame(start);
    setTransitionPreview(0);
    setOverviewMode(false);
    setPreviewStep(null);
    setShowStepScript(false);
    setPlayMode(mode);
    // The editor becomes inert before the overlay mounts, which blurs the trigger.
    presentationTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setPresenting(true);
  };

  slideShortcutActionsRef.current = {
    startPresent: () => startPresent('show'),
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
          startPresent('show');
          return;
        case 'slide:duplicate-current':
          duplicateFrame(safeFrameIdx);
          return;
        case 'slide:command': {
          if (!activeFrame || action.frameId !== activeFrame.id || presenting) return;
          const block = activeFrame.blocks.find(b => b.id === action.blockId);
          const cmd = action.command;
          if (action.blockId && (!block || block.hidden || (!block.locked && !selectedIds.has(block.id)))) return;
          if (block?.locked && cmd.name !== 'lock' && cmd.name !== 'layers') return;
          switch (cmd.name) {
            case 'present': return startPresent('show');
            case 'hidePage': return toggleHidden();
            case 'aid': return toggleAid(cmd.key);
            case 'layout': return updateActiveFrameBlocks(bs => layoutSlide(bs, cmd.layout));
            case 'copy': return home.copy();
            case 'cut': return home.copy(true);
            case 'paste': return home.paste();
            case 'delete': return home.remove();
            case 'layers': return openEditor('layers');
            case 'order': return home.arrange(cmd.order);
            case 'lock': return home.setLayers(block?.locked ? new Set([block.id]) : selectedIds, { locked: !block?.locked });
            case 'group':
              if (selectedIds.size > 1) home.setLayers(selectedIds, { groupId: `group-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}` });
              return;
            case 'ungroup': {
              if (!block?.groupId) return;
              const members = activeFrame.blocks.filter(b => b.groupId === block.groupId);
              return home.setLayers(new Set(members.map(b => b.id)), { groupId: undefined });
            }
            case 'style': return home.patch(cmd.patch);
            case 'font': return home.setSize(home.size + cmd.delta);
            case 'edit':
            case 'geometry':
              if (!block) return;
              home.onPick(block.id);
              openEditor();
              requestAnimationFrame(() => {
                if (useAcademyStore.getState().selectedSlideBlockId !== block.id) return;
                const panel = document.querySelector('[data-inspector-mode="block"]');
                const el = panel?.querySelector<HTMLElement>(cmd.name === 'geometry' ? '[data-slide-position="x"]'
                  : '[data-diagram-edits] button,[data-edit-table],[data-edit-image],textarea');
                if (el instanceof HTMLButtonElement) el.click();
                else { el?.focus({ preventScroll: true }); el?.scrollIntoView({ block: 'nearest' }); }
              });
              return;
          }
          return;
        }
        default:
          return;
      }
    });
  }, [safeFrameIdx, duplicateFrame]);

  return (
    <>
    <div inert={presenting} aria-hidden={presenting || undefined} className="w-full h-full flex flex-col overflow-hidden bg-[var(--md-sys-color-surface)]"
      data-slide-current={safeFrameIdx} data-slide-paste={home.canPaste}
      data-slide-aids={Object.entries(aids).filter(([, enabled]) => enabled).map(([key]) => key).join(' ')}
      onContextMenu={event => {
        if (window.getSelection()?.toString() || presenting) return;
        const el = event.target as Element;
        const block = el.closest<HTMLElement>('[data-ctx-slide-block-id]');
        if (block) {
          const id = block.dataset.ctxSlideBlockId!;
          if (!selectedIds.has(id)) home.onPick(block.dataset.slideLocked === 'true' ? null : id);
        } else if (el.closest('[data-slide-page]')) home.onPick(null);
        else if (overviewMode) {
          const page = el.closest<HTMLElement>('[data-ctx-slide-frame-idx]');
          if (page) selectFrame(Number(page.dataset.ctxSlideFrameIdx));
        }
      }}>
      <SlideEditorToolbar
        home={home} deck={slideDeck}
        onReplace={deck => mutateDocument(d => ({ ...d, slideDeck: deck }))}
        onLocate={match => {
          setFrameIdx(match.frame);
          setSelectedBlockId(match.block);
          openEditor();
        }}
        tab={tab}
        onTab={next => {
          home.setSearchOpen(false);
          setTransitionPreview(0);
          setTab(next);
          if (next !== '视图') setOverviewMode(false);
        }}
        onAddFrame={addFrame}
        onDuplicate={() => duplicateFrame(safeFrameIdx)}
        canRecord={playbackGroups.some(g => g.trigger === 'click')}
        activeFrame={activeFrame}
        animationEditor={animationEditor}
        layersOpen={pane === 'layers' && !collapsed && !overviewMode}
        onToggleLayers={() => {
          if (pane === 'layers' && !collapsed && !overviewMode) setPane('properties');
          else openEditor('layers');
        }}
        onToggleHidden={toggleHidden}
        paneOpen={pane === 'effects' && !collapsed && !overviewMode}
        onTogglePane={() => {
          if (pane === 'effects' && !overviewMode && !collapsed) setPane('properties');
          else openEditor('effects');
        }}
        onShowPane={() => openEditor('effects')}
        onTransition={transition => updateFrame({ transition })}
        onPreviewTransition={() => { setPreviewStep(null); setTransitionPreview(n => n + 1); }}
        onApplyTransition={() => {
          if (!activeFrame) return;
          mutateDocument(d => ({
            ...d, slideDeck: { ...d.slideDeck, frames: d.slideDeck.frames.map(f => ({ ...f, transition: activeFrame.transition })) },
          }));
        }}
        onAddBlock={addBlock}
        onInsertImage={handleImageUpload}
        onOpenChartBuilder={() => setChartBuilderOpen(true)}
        onInsertFlowchart={handleInsertFlowchart}
        aids={aids}
        onToggleAid={toggleAid}
        overviewMode={overviewMode}
        onToggleOverview={() => setOverviewMode((v) => !v)}
        slideTheme={slideTheme}
        onSelectTheme={setSlideTheme}
        maxRevealInFrame={maxRevealInFrame}
        previewStep={previewStep}
        onAdvancePreview={() =>
          setPreviewStep((p) => (p === null ? 0 : p >= maxRevealInFrame ? null : p + 1))
        }
        onStartPresent={startPresent}
        onExport={handleExport}
      />

      {stepMode && !slideReady && (
        <div className="no-print flex items-center justify-center gap-1.5 px-3 py-1.5 text-jj-11-5 font-medium bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-tertiary)] border-b border-[var(--md-sys-color-outline-variant)] shrink-0">
          <StickyNote className="w-3.5 h-3.5 shrink-0" />
          <span className="text-center leading-snug">{readiness.hint}</span>
        </div>
      )}

      {/* 3-Pane Slide Studio or Slide Grid Overview */}
      {overviewMode ? (
        <SlideOverview
          stepNumbers={stepNumbers}
          deckTitle={slideDeck.title}
          frames={frames}
          safeFrameIdx={safeFrameIdx}
          theme={theme}
          slideTheme={slideTheme}
          onOpenFrame={(idx) => {
            selectFrame(idx);
            setOverviewMode(false);
          }}
          onClose={() => setOverviewMode(false)}
          onAddFrame={addFrame}
          onReorderFrames={reorderFrame}
        />
      ) : (
        <div className="jj-slide-layout flex-1 flex flex-col md:flex-row min-h-0 overflow-hidden">
          <SlideFrameStrip
            stepNumbers={stepNumbers}
            frames={frames}
            safeFrameIdx={safeFrameIdx}
            theme={theme}
            slideTheme={slideTheme}
            onSelectFrame={selectFrame}
            onMoveFrame={moveFrame}
            onDuplicateFrame={duplicateFrame}
            onDeleteFrame={deleteFrame}
            onAddFrame={addFrame}
            onReorderFrames={reorderFrame}
          />

          <SlideStage
            stageHostRef={stageHostRef}
            stageBoxRef={stageBoxRef}
            transitionPreview={tab === '切换' && !presenting ? transitionPreview : 0}
            activeFrame={preview ?? activeFrame}
            frames={frames}
            safeFrameIdx={safeFrameIdx}
            deckTitle={slideDeck.title}
            theme={theme}
            slideTheme={slideTheme}
            scale={scale}
            sidePager={sidePager}
            lift={lift}
            snapLines={snapLines}
            aids={aids}
            presenting={presenting}
            isExplainingActive={isExplainingActive}
            isThinking={isThinking}
            focusPose={focusPose}
            focusedBlock={focusedBlock}
            selectedIds={selectedIds}
            onSelectMany={home.selectMany}
            onSelectText={home.selectText}
            maskedBlocks={maskedBlocks}
            badges={badges}
            dragState={dragState}
            pinTags={pinTags ?? []}
            expandedPinId={expandedPinId}
            onBackgroundClick={() => setExpandedPinId(null)}
            onSelectBlock={home.onPick}
            onDragStateChange={setDragState}
            onQuickSwitchFrame={selectFrame}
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

          <SlideInspector home={home}
            pane={pane}
            stepNarration={stepNarration}
            onProperties={() => setPane('properties')}
            collapsed={collapsed}
            setCollapsed={setCollapsed}
            animationEditor={animationEditor}
            selectedBlock={selectedBlock}
            activeFrame={activeFrame}
            framesCount={frames.length}
            safeFrameIdx={safeFrameIdx}
            deckTitle={slideDeck.title}
            slideTheme={slideTheme}
            updateActiveFrameBlocks={updateActiveFrameBlocks}
            onSelectBlock={setSelectedBlockId}
            onBringToFront={bringBlockToFront}
            onDuplicateBlock={home.duplicate}
            onImageUpload={file => { if (selectedBlock) handleImageUpload(file, selectedBlock); }}
            mutateDocument={mutateDocument}
          />
        </div>
      )}

    </div>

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
          groups={playbackGroups}
          mode={playMode}
          onRecord={clicks => updateFrame({ animations: recordedTimings(items, clicks, playbackGroups) })}
          focusTargetCardId={focusTargetCardId}
          setFrameIdx={setFrameIdx}
          setPresenting={open => { setPresenting(open); if (!open) setPlayMode('show'); }}
          manualExitPresentRef={manualExitPresentRef}
          focusedBlock={focusedBlock}
          isExplainingActive={isExplainingActive}
          isThinking={isThinking}
          focusPose={focusPose}
          stepMode={stepMode}
          stepNarration={stepNarration}
          showStepScript={showStepScript}
          onToggleStepScript={() => setShowStepScript((v) => !v)}
          onOpenChat={() => setChatDrawerOpen(true)}
        />
      )}

      <ChartBuilderModal
        open={chartBuilderOpen}
        onOpenChange={setChartBuilderOpen}
        onInsert={handleInsertChart}
      />
    </>
  );
};
