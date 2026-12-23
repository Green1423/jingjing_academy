import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import '@xyflow/react/dist/style.css';
import { useShallow } from 'zustand/react/shallow';
import { ChartColumnBig } from 'lucide-react';
import {
  ReactFlow,
  Controls,
  MiniMap,
  useReactFlow,
  ReactFlowProvider,
} from '@xyflow/react';
import { useAcademyStore } from '@/store/useAcademyStore';
import type { CanvasCard } from '@/types/models';
import type { MarqueeRect } from '@/components/StageMarqueeOverlay';
import { CanvasOverlays } from '@/components/canvas/CanvasOverlays';
import { CanvasToolbar } from '@/components/canvas/CanvasToolbar';
import { EdgeLabelEditor } from '@/components/canvas/EdgeLabelEditor';
import { nodeTypes } from '@/components/canvas/nodeTypes';
import { buildCanvasNodes } from '@/components/canvas/canvasFlow';
import { resolveCanvasCapture } from '@/components/canvas/canvasCapture';
import { onStageMenuAction } from '@/components/contextmenu/stageMenuBus';
import { getViewportProfile, miniMapStyle, useCompactViewport } from '@/hooks/useViewportProfile';
import { useCanvasAutoLayout } from '@/components/canvas/useCanvasAutoLayout';
import { useCanvasCamera } from '@/components/canvas/useCanvasCamera';
import { useCanvasCardCreation } from '@/components/canvas/useCanvasCardCreation';
import { useCanvasConnections } from '@/components/canvas/useCanvasConnections';
import { useCanvasFlowNodes } from '@/components/canvas/useCanvasFlowNodes';
import { handleDocumentHistoryShortcut, shouldIgnoreStageShortcut } from '@/utils/stageShortcuts';
import { useCanvasInk } from '@/components/canvas/useCanvasInk';
import { useFreshIds, usePanelPresence } from '@/utils/motion';
import { InsertMathImageModal } from '@/components/canvas/InsertMathImageModal';
import {
  collectSessionMathFiles,
  collectSessionMathImages,
  mathFilesByName,
} from '@/utils/sessionMathImages';
import { useCanvasSearch } from '@/components/canvas/useCanvasSearch';
import { CANVAS_FLOW_COLORS } from '@/theme/palette';
import { ChartBuilderModal } from '@/components/diagram/ChartBuilderModal';
import type { InkToolConfig } from '@/components/InkAnnotationStudio';
import type { ChartSpec } from '@/utils/chartTemplates';

const CanvasInner: React.FC = () => {
  const activeSession = useAcademyStore(useShallow(s => {
    const session = s.doc.sessions?.find(item => item.id === s.doc.activeSessionId);
    if (!session) return null;
    const { id, title, activeStage, stageData } = session;
    return { id, title, activeStage, stageData };
  }));
  const {
    docId,
    docActiveSessionId,
    cards,
    docEdges,
    steps,
    stageFileActiveIds,
    stageFileActiveNames,
    mathBoard,
    stageFiles,
    pinTags,
    paperTheme,
    paperPattern,
    docInkStrokes,
    activeSessionId,
    activeStepIndex,
    stepMode,
    chatDrawerOpen,
    isRunning,
    handoverActive,
    pendingQuestion,
    focusTargetCardId,
    focusPose,
    focusBubble,
    isThinking,
    mutateDocument,
    setPaperBackground,
    undoDocument,
    redoDocument,
    autoLayoutCanvas,
    selectedCardId,
    editingCardId,
    setSelectedCardId,
    setEditingCardId,
    toggleCardDigestion,
    setActiveTab,
    setChatDrawerOpen,
    setZoomPct,
    deletePinTag,
    convertPinToNoteCard,
    speakText,
    showToast,
    openCreateModal,
    insertMathBoardReferenceIntoCurrentSession,
  } = useAcademyStore(
    useShallow((s) => ({
      docId: s.doc.id,
      docActiveSessionId: s.doc.activeSessionId,
      cards: s.doc.cards,
      docEdges: s.doc.edges,
      steps: s.doc.steps,
      stageFileActiveIds: s.doc.stageFileActiveIds,
      stageFileActiveNames: s.doc.stageFileActiveNames,
      mathBoard: s.doc.mathBoard,
      stageFiles: s.doc.stageFiles,
      pinTags: s.doc.pinTags,
      paperTheme: s.doc.paperTheme,
      paperPattern: s.doc.paperPattern,
      docInkStrokes: s.doc.inkStrokes,
      activeSessionId: s.activeSessionId,
      activeStepIndex: s.activeStepIndex,
      stepMode: s.stepMode,
      chatDrawerOpen: s.chatDrawerOpen,
      isRunning: s.isRunning,
      handoverActive: s.handoverActive,
      pendingQuestion: s.pendingQuestion,
      focusTargetCardId: s.focusTargetCardId,
      focusPose: s.focusPose,
      focusBubble: s.focusBubble,
      isThinking: s.isThinking,
      mutateDocument: s.mutateDocument,
      setPaperBackground: s.setPaperBackground,
      undoDocument: s.undoDocument,
      redoDocument: s.redoDocument,
      autoLayoutCanvas: s.autoLayoutCanvas,
      selectedCardId: s.selectedCardId,
      editingCardId: s.editingCardId,
      setSelectedCardId: s.setSelectedCardId,
      setEditingCardId: s.setEditingCardId,
      toggleCardDigestion: s.toggleCardDigestion,
      setActiveTab: s.setActiveTab,
      setChatDrawerOpen: s.setChatDrawerOpen,
      setZoomPct: s.setZoomPct,
      deletePinTag: s.deletePinTag,
      convertPinToNoteCard: s.convertPinToNoteCard,
      speakText: s.speakText,
      showToast: s.showToast,
      openCreateModal: s.openCreateModal,
      insertMathBoardReferenceIntoCurrentSession: s.insertMathBoardReferenceIntoCurrentSession,
    })),
  );
  // Assemble only the canvas-owned document slices so streaming message
  // updates elsewhere on `s.doc` do not re-render React Flow.
  const doc = useMemo(
    () => ({
      id: docId,
      activeSessionId: docActiveSessionId,
      cards,
      edges: docEdges,
      steps,
      sessions: activeSession ? [activeSession] : [],
      stageFileActiveIds,
      stageFileActiveNames,
      mathBoard,
      stageFiles,
      pinTags,
      paperTheme,
      paperPattern,
      inkStrokes: docInkStrokes,
    }),
    [
      docId,
      docActiveSessionId,
      cards,
      docEdges,
      steps,
      activeSession,
      stageFileActiveIds,
      stageFileActiveNames,
      mathBoard,
      stageFiles,
      pinTags,
      paperTheme,
      paperPattern,
      docInkStrokes,
    ],
  );
  const cardIds = useMemo(() => cards.map(card => card.id), [cards]);
  const freshCardIds = useFreshIds(cardIds);

  const { setCenter, fitView, screenToFlowPosition } = useReactFlow();
  const containerRef = useRef<HTMLDivElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const [expandedPinId, setExpandedPinId] = useState<string | null>(null);
  const isCompact = useCompactViewport();
  const [showMiniMap, setShowMiniMap] = useState(
    () => !getViewportProfile().isCompact,
  );
  const miniMap = usePanelPresence(showMiniMap);
  useEffect(() => {
    if (!isCompact) return;
    setShowMiniMap(false);
  }, [isCompact]);
  const [chartToolActive, setChartToolActive] = useState(false);
  const [chartAnchor, setChartAnchor] = useState<{ x: number; y: number } | null>(null);
  const [mathImageModalOpen, setMathImageModalOpen] = useState(false);

  const {
    inkConfig,
    rulerState,
    setRulerState,
    handleInkConfigChange,
    handleChangeStrokes,
    handleClearInk,
    handleCloseRuler,
  } = useCanvasInk({
    activeSession,
    cardCount: doc.cards.length,
    containerRef,
    mutateDocument,
    showToast,
  });

  // Ink toolbar changes (pen / highlighter / shape / eraser / pointer / ruler) leave chart mode.
  const handleCanvasInkConfigChange = useCallback(
    (next: InkToolConfig) => {
      setChartToolActive(false);
      handleInkConfigChange(next);
    },
    [handleInkConfigChange],
  );

  const handleActivateChartTool = useCallback(() => {
    if (chartToolActive) {
      setChartToolActive(false);
      return;
    }
    // Pointer mode makes the ink overlay pointer-events-none so empty-canvas clicks
    // reach React Flow's onPaneClick handler.
    if (inkConfig.activeTool !== 'pointer') {
      handleInkConfigChange({ ...inkConfig, activeTool: 'pointer' });
    }
    setChartToolActive(true);
  }, [chartToolActive, handleInkConfigChange, inkConfig]);

  useEffect(() => {
    if (chartToolActive && inkConfig.activeTool !== 'pointer') setChartToolActive(false);
  }, [chartToolActive, inkConfig.activeTool]);

  useEffect(() => {
    if (editingCardId) setChartToolActive(false);
  }, [editingCardId]);

  useEffect(() => {
    if (!chartToolActive || chartAnchor) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !shouldIgnoreStageShortcut(event)) setChartToolActive(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [chartToolActive, chartAnchor]);

  const measureHeights = useCallback((): Record<string, number> => {
    const heights: Record<string, number> = {};
    containerRef.current
      ?.querySelectorAll<HTMLElement>('.react-flow__node[data-id]')
      .forEach((element) => {
        const id = element.dataset.id;
        if (id && element.offsetHeight > 0) heights[id] = element.offsetHeight;
      });
    return heights;
  }, []);

  const { fitAllCards, tidyCanvas, cancelPendingTidy } = useCanvasAutoLayout({
    cards: doc.cards,
    autoLayoutCanvas,
    fitView,
    measureHeights,
  });

  const handleResizeCard = useCallback(
    (cardId: string, width: number, height: number) => {
      cancelPendingTidy();
      const nextWidth = Math.round(Math.max(260, Math.min(1400, width)));
      const nextHeight = Math.round(Math.max(140, Math.min(1400, height)));
      mutateDocument((d) => ({
        ...d,
        cards: d.cards.map((c) =>
          c.id === cardId
            ? { ...c, width: nextWidth, height: nextHeight, manualHeight: true }
            : c,
        ),
      }));
    },
    [mutateDocument, cancelPendingTidy],
  );

  const activeFocusCard = useMemo(
    () =>
      doc.cards.find((c) => c.id === focusTargetCardId) ??
      (doc.cards.length > 0 ? doc.cards[doc.cards.length - 1] : null),
    [doc.cards, focusTargetCardId],
  );

  const { searchQuery, setSearchQuery, searchMatches } = useCanvasSearch(doc.cards);
  const mathFiles = useMemo(
    () => mathFilesByName(collectSessionMathFiles(doc, doc.activeSessionId)),
    // Streaming replaces the session's messages. Only file inputs affect these cards.
    [doc.mathBoard, doc.stageFiles, doc.activeSessionId, activeSession?.title,
      activeSession?.activeStage, activeSession?.stageData?.mathBoard, activeSession?.stageData?.stageFiles,
      stageFileActiveIds?.math, stageFileActiveNames?.math, activeSession?.stageData?.stageFileActiveIds?.math,
      activeSession?.stageData?.stageFileActiveNames?.math],
  );
  const sessionMathImages = useMemo(
    () =>
      mathImageModalOpen
        ? collectSessionMathImages(doc, doc.activeSessionId)
        : [],
    [mathImageModalOpen, mathFiles],
  );

  useCanvasCamera({
    cards: doc.cards,
    searchMatches,
    focusTargetCardId,
    stepMode,
    activeSessionId,
    activeStepIndex,
    setCenter,
    fitView,
  });

  const handleOpenSubView = useCallback(
    (kind: CanvasCard['kind']) => {
      if (kind === 'mindmap') setActiveTab('mindmap');
      if (kind === 'slide-stage') setActiveTab('slide');
    },
    [setActiveTab],
  );

  const handleTogglePin = useCallback((pinId: string) => {
    setExpandedPinId((cur) => (cur === pinId ? null : pinId));
  }, []);

  const { addTypedCard, addImageFilesToCanvas, addFlowchartCard, addChartCardFromSpec } =
    useCanvasCardCreation({
      mutateDocument,
      setEditingCardId,
      showToast,
    });

  useEffect(() => {
    return onStageMenuAction((action) => {
      switch (action.type) {
        case 'canvas:fit-view':
          fitAllCards();
          return;
        case 'canvas:toggle-minimap':
          setShowMiniMap((v) => !v);
          return;
        case 'canvas:add-text':
          addTypedCard('text');
          return;
        default:
          return;
      }
    });
  }, [fitAllCards, addTypedCard]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (shouldIgnoreStageShortcut(e)) return;
      if (handleDocumentHistoryShortcut(e, undoDocument, redoDocument)) return;
      const mod = e.ctrlKey || e.metaKey;
      const lower = e.key.toLowerCase();
      if (mod && e.shiftKey && lower === 'l') {
        e.preventDefault();
        tidyCanvas();
        return;
      }
      if (mod || e.altKey) return;
      if (lower === 'f') {
        e.preventDefault();
        fitAllCards();
      } else if (lower === 'm') {
        e.preventDefault();
        setShowMiniMap((v) => !v);
      } else if (lower === 'n') {
        e.preventDefault();
        useAcademyStore.getState().addQuickNoteCard();
      } else if (lower === 't') {
        e.preventDefault();
        addTypedCard('text');
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedCardId && !editingCardId) {
        e.preventDefault();
        useAcademyStore.getState().deleteCanvasCard(selectedCardId);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [undoDocument, redoDocument, tidyCanvas, fitAllCards, addTypedCard, selectedCardId, editingCardId]);

  const closeChartBuilder = useCallback(() => {
    setChartAnchor(null);
    setChartToolActive(false);
  }, []);

  const handleInsertChartSpec = useCallback(
    (spec: ChartSpec) => {
      addChartCardFromSpec(spec, chartAnchor ?? undefined);
      closeChartBuilder();
    },
    [addChartCardFromSpec, chartAnchor, closeChartBuilder],
  );

  const { setSelectedEdgeId, selectedEdge, edges, handleConnect } = useCanvasConnections({
    doc,
    mutateDocument,
    showToast,
  });

  const derivedNodes = useMemo(
    () =>
      buildCanvasNodes({
        doc,
        selectedCardId,
        activeFocusCard,
        searchMatches,
        stepMode,
        isRunning,
        handoverActive,
        pendingQuestion,
        focusPose,
        isThinking,
        focusBubble,
        expandedPinId,
        setSelectedCardId,
        setEditingCardId,
        toggleCardDigestion,
        handleOpenSubView,
        handleTogglePin,
        speakText,
        convertPinToNoteCard,
        deletePinTag,
        setExpandedPinId,
        setChatDrawerOpen,
        onResizeCard: handleResizeCard,
        mathFiles,
        freshCardIds,
      }),
    [
      doc.cards,
      doc.steps,
      doc.pinTags,
      doc.paperTheme,
      selectedCardId,
      setSelectedCardId,
      activeFocusCard,
      searchMatches,
      stepMode,
      isRunning,
      handoverActive,
      pendingQuestion,
      expandedPinId,
      focusPose,
      isThinking,
      focusBubble,
      setEditingCardId,
      toggleCardDigestion,
      handleOpenSubView,
      handleTogglePin,
      speakText,
      convertPinToNoteCard,
      deletePinTag,
      setChatDrawerOpen,
      handleResizeCard,
      mathFiles,
      freshCardIds,
    ],
  );

  const { rfNodes, onNodesChange, onNodeDragStart, onNodeDragStop } = useCanvasFlowNodes(
    derivedNodes,
    mutateDocument,
    cancelPendingTidy,
  );

  const resolveCapture = useCallback(
    (rect: MarqueeRect, bounds: DOMRect) =>
      resolveCanvasCapture(rect, bounds, doc.cards, doc.paperTheme, screenToFlowPosition),
    [doc.cards, doc.paperTheme, screenToFlowPosition],
  );

  const inkStrokes = doc.inkStrokes ?? [];

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-full paper-${doc.paperTheme} pattern-${doc.paperPattern} transition-colors duration-300${
        chartToolActive ? ' chart-tool-armed' : ''
      }`}
    >
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        multiple
        className="sr-only"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            void addImageFilesToCanvas(e.target.files);
          }
          e.target.value = '';
        }}
      />

      <CanvasToolbar
        searchQuery={searchQuery}
        onSearchQueryChange={setSearchQuery}
        inkConfig={inkConfig}
        onInkConfigChange={handleCanvasInkConfigChange}
        inkStrokeCount={inkStrokes.length}
        onAddTypedCard={(kind) => {
          setChartToolActive(false);
          addTypedCard(kind);
        }}
        onAddImage={() => {
          setChartToolActive(false);
          imageInputRef.current?.click();
        }}
        onInsertMathImage={() => {
          setChartToolActive(false);
          setMathImageModalOpen(true);
        }}
        onInsertFlowchart={(kind) => {
          setChartToolActive(false);
          addFlowchartCard(kind);
        }}
        chartToolActive={chartToolActive}
        onActivateChartTool={handleActivateChartTool}
        onClearInk={handleClearInk}
        paperTheme={doc.paperTheme}
        paperPattern={doc.paperPattern}
        onPaperChange={setPaperBackground}
        showMiniMap={showMiniMap}
        onToggleMiniMap={() => setShowMiniMap((v) => !v)}
        onFitView={fitAllCards}
        onAutoLayout={tidyCanvas}
      />

      {selectedEdge && (
        <EdgeLabelEditor
          edge={selectedEdge}
          mutateDocument={mutateDocument}
          onClose={() => setSelectedEdgeId(null)}
        />
      )}

      <ReactFlow
        nodes={rfNodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onNodeDragStart={onNodeDragStart}
        onNodeDragStop={onNodeDragStop}
        nodeDragThreshold={1}
        onConnect={handleConnect}
        onNodeContextMenu={(_e, node) => {
          if (node.type === 'studyCard') {
            setSelectedCardId(node.id);
          }
        }}
        onEdgeClick={(_e, edge) => setSelectedEdgeId(edge.id)}
        onEdgeContextMenu={(event, edge) => {
          setSelectedEdgeId(edge.id);
          if (event.target instanceof Element) {
            event.target.setAttribute('data-ctx-edge-id', edge.id);
          }
        }}
        onPaneClick={(event) => {
          if (chartToolActive) {
            setChartAnchor(
              screenToFlowPosition({ x: event.clientX, y: event.clientY }),
            );
            return;
          }
          setExpandedPinId(null);
          setSelectedEdgeId(null);
          setSelectedCardId(null);
        }}
        onMoveEnd={(_e, vp) => setZoomPct(Math.round(vp.zoom * 100))}
        // Explicit touch contract: pane drag pans (one or multiple fingers),
        // pinch zooms, and wheel/trackpad zoom remains available on desktop.
        panOnDrag
        zoomOnPinch
        zoomOnScroll
        fitView
        fitViewOptions={{ padding: 0.22 }}
        minZoom={0.35}
        maxZoom={2}
        proOptions={{ hideAttribution: true }}
      >
        <Controls
          position="bottom-left"
          className="no-print !bg-[var(--md-sys-color-surface-container-low)] !border-[var(--md-sys-color-outline-variant)] !rounded-2xl overflow-hidden !shadow-lg"
        />
        {miniMap.mounted && (
          <div {...miniMap.props} data-panel="right" className="pointer-events-none absolute inset-0">
            <MiniMap
              style={isCompact ? miniMapStyle.compact : miniMapStyle.regular}
              position="bottom-right"
              pannable
              zoomable
              nodeBorderRadius={6}
              nodeStrokeWidth={2}
              ariaLabel="画布缩略图导航"
              nodeColor={(node) => {
                if (node.type === 'companionFocus') return 'transparent';
                if (node.type === 'pinTag') return 'var(--md-sys-color-tertiary)';
                const data = node.data as {
                  card?: CanvasCard;
                  isSelected?: boolean;
                  isFocused?: boolean;
                  isSearchMatch?: boolean;
                } | undefined;
                if (data?.isSelected || data?.isSearchMatch || data?.isFocused) {
                  return 'var(--md-sys-color-primary)';
                }
                if (data?.card?.digestion === 'internalized') {
                  return 'var(--md-sys-color-mastery)';
                }
                if (data?.card?.kind === 'mindmap' || data?.card?.kind === 'slide-stage') {
                  return 'var(--md-sys-color-secondary)';
                }
                if (data?.card?.kind === 'image') {
                  return 'var(--md-sys-color-tertiary)';
                }
                if (data?.card?.kind === 'text') {
                  return 'var(--md-sys-color-surface-container-highest)';
                }
                return CANVAS_FLOW_COLORS.minimapNode;
              }}
              nodeStrokeColor={(node) => {
                if (node.type === 'companionFocus') return 'transparent';
                if (node.type === 'pinTag') return 'var(--md-sys-color-on-tertiary-container)';
                const data = node.data as {
                  isSelected?: boolean;
                  isFocused?: boolean;
                  isSearchMatch?: boolean;
                } | undefined;
                if (data?.isSelected) return 'var(--md-sys-color-on-primary-container)';
                if (data?.isFocused || data?.isSearchMatch) return 'var(--md-sys-color-tertiary)';
                return 'var(--md-sys-color-outline-variant)';
              }}
              maskColor={
                doc.paperTheme === 'light'
                  ? CANVAS_FLOW_COLORS.minimapMaskLight
                  : CANVAS_FLOW_COLORS.minimapMask
              }
              maskStrokeColor="var(--md-sys-color-primary)"
              maskStrokeWidth={2}
              className={`jj-minimap no-print !bg-[var(--md-sys-color-surface-container-low)] !border !border-[var(--md-sys-color-outline-variant)] !rounded-2xl overflow-hidden !shadow-xl ${!stepMode && !chatDrawerOpen ? 'jj-minimap-with-companion' : ''}`}
            />
          </div>
        )}
      </ReactFlow>

      <CanvasOverlays
        key={JSON.stringify([docId, activeSessionId, stageFileActiveIds?.canvas])}
        containerRef={containerRef}
        inkStrokes={inkStrokes}
        inkConfig={inkConfig}
        rulerState={rulerState}
        onChangeStrokes={handleChangeStrokes}
        onRulerChange={setRulerState}
        onCloseRuler={handleCloseRuler}
        resolveCanvasCapture={resolveCapture}
        onPinCreated={setExpandedPinId}
        stepMode={stepMode}
      />
      {chartToolActive && chartAnchor === null && (
        <div className="no-print pointer-events-none absolute bottom-5 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-high)]/95 px-3 py-1.5 text-jj-11-5 text-[var(--md-sys-color-on-surface-variant)] shadow-lg">
          <ChartColumnBig className="h-3.5 w-3.5 text-[var(--md-sys-color-primary)]" />
          <span>点击画布空白处添加图表</span>
          <span aria-hidden="true" className="opacity-60">
            ·
          </span>
          <span>Esc 取消</span>
        </div>
      )}

      {chartAnchor !== null && (
        <ChartBuilderModal
          open
          onOpenChange={(next) => {
            if (!next) closeChartBuilder();
          }}
          onInsert={handleInsertChartSpec}
        />
      )}
      <InsertMathImageModal
        open={mathImageModalOpen}
        images={sessionMathImages}
        onClose={() => setMathImageModalOpen(false)}
        onSelect={(image) => {
          setMathImageModalOpen(false);
          insertMathBoardReferenceIntoCurrentSession(image.fileName);
        }}
        onCreateNew={() => {
          setMathImageModalOpen(false);
          openCreateModal('math', 'session');
        }}
      />
    </div>
  );
};

export const CanvasWorkspace: React.FC = () => (
  <ReactFlowProvider>
    <CanvasInner />
  </ReactFlowProvider>
);
