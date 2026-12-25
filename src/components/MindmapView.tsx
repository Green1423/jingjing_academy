import { flowControlLabels } from '@/utils/flowLabels';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import '@xyflow/react/dist/style.css';
import { useShallow } from 'zustand/react/shallow';
import { Controls, MiniMap, ReactFlow, ReactFlowProvider, useReactFlow, type NodeChange } from '@xyflow/react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { CANVAS_FLOW_COLORS } from '@/theme/palette';
import { useReducedMotion, usePanelContent, usePanelPresence } from '@/utils/motion';
import { StageMarqueeOverlay, type MarqueeRect } from '@/components/StageMarqueeOverlay';
import { captureMindmapRegionPng } from '@/utils/stageCapture';
import { mmNodeTypes } from './mindmap/mindmapNodeTypes';
import { MindmapInspector } from './mindmap/MindmapInspector';
import { MindmapToolbar } from './mindmap/MindmapToolbar';
import { useMindmapEditing } from './mindmap/useMindmapEditing';
import { useMindmapGraph } from './mindmap/useMindmapGraph';
import { useMindmapShortcuts } from './mindmap/useMindmapShortcuts';
import type { MindmapLayoutDir } from './mindmap/types';
import type { MindmapNode } from '@/types/models';
import { onStageMenuAction } from '@/components/contextmenu/stageMenuBus';
import { getViewportProfile, miniMapStyle, useCompactViewport } from '@/hooks/useViewportProfile';

function setMindmapCollapse(node: MindmapNode, collapseFromDepth: number, depth = 0): MindmapNode {
  return {
    ...node,
    collapsed: depth >= collapseFromDepth && node.children.length > 0 ? true : collapseFromDepth === Infinity ? false : node.collapsed,
    children: node.children.map((child) => setMindmapCollapse(child, collapseFromDepth, depth + 1)),
  };
}

const MindmapInner: React.FC = () => {
  const { mindmap,
    pinTags,
    paperTheme,
    paperPattern,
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
    undoDocument,
    redoDocument,
    deleteMindmapNode,
    deletePinTag,
    speakText,
    setChatDrawerOpen, } = useAcademyStore(
    useShallow((s) => ({ mindmap: s.doc.mindmap, pinTags: s.doc.pinTags, paperTheme: s.doc.paperTheme, paperPattern: s.doc.paperPattern, stepMode: s.stepMode, chatDrawerOpen: s.chatDrawerOpen, isRunning: s.isRunning, handoverActive: s.handoverActive, pendingQuestion: s.pendingQuestion, focusTargetCardId: s.focusTargetCardId, focusPose: s.focusPose, focusBubble: s.focusBubble, isThinking: s.isThinking, mutateDocument: s.mutateDocument, undoDocument: s.undoDocument, redoDocument: s.redoDocument, deleteMindmapNode: s.deleteMindmapNode, deletePinTag: s.deletePinTag, speakText: s.speakText, setChatDrawerOpen: s.setChatDrawerOpen })),
  );

  const {
    selectedId,
    setSelectedId,
    selectedNode,
    handleAddChild,
    handleAddSibling,
    handleToggleCollapse,
  } = useMindmapEditing(mindmap.root);

  const [expandedPinId, setExpandedPinId] = useState<string | null>(null);
  // Default to bilateral ('both') layout so branches extend left & right around the central core node
  const [layoutDir, setLayoutDir] = useState<MindmapLayoutDir>('both');
  const [searchQuery, setSearchQuery] = useState('');
  const isCompact = useCompactViewport();
  const [showMiniMap, setShowMiniMap] = useState(
    () => !getViewportProfile().isCompact,
  );
  const miniMap = usePanelPresence(showMiniMap);
  const [inspectorOpen, setInspectorOpen] = useState(
    () => !getViewportProfile().isCompact,
  );
  useEffect(() => {
    if (!isCompact) return;
    setShowMiniMap(false);
    setInspectorOpen(false);
  }, [isCompact]);
  const showInspector = selectedNode !== null && inspectorOpen;
  const inspector = usePanelContent(showInspector ? selectedNode : null);
  const inspectedNode = inspector.content;
  const { setCenter, fitView, screenToFlowPosition } = useReactFlow();
  const stageRef = useRef<HTMLDivElement>(null);
  const reducedMotion = useReducedMotion();
  const cameraDuration = reducedMotion ? 0 : 500;
  const fitDuration = reducedMotion ? 0 : 350;

  const handleFitMindmap = useCallback(
    () => void fitView({ padding: 0.24, duration: fitDuration }),
    [fitView, fitDuration],
  );
  const fitTimer = useRef<number | undefined>(undefined);
  const scheduleFit = useCallback(() => {
    window.clearTimeout(fitTimer.current);
    fitTimer.current = window.setTimeout(handleFitMindmap, 60);
  }, [handleFitMindmap]);
  useEffect(() => () => window.clearTimeout(fitTimer.current), [scheduleFit]);

  const handleCycleLayout = useCallback(() => {
    const order: MindmapLayoutDir[] = ['both', 'right', 'down'];
    setLayoutDir((cur) => order[(order.indexOf(cur) + 1) % order.length]);
    scheduleFit();
  }, [scheduleFit]);

  const handleToggleMiniMap = useCallback(() => {
    setShowMiniMap((v) => !v);
  }, []);

  useMindmapShortcuts({
    root: mindmap.root,
    selectedNodeId: selectedNode?.id ?? null,
    onAddChild: handleAddChild,
    onAddSibling: handleAddSibling,
    onSelectNode: setSelectedId,
    onDeleteNode: deleteMindmapNode,
    onToggleCollapse: handleToggleCollapse,
    onFitView: handleFitMindmap,
    onCycleLayout: handleCycleLayout,
    onToggleMiniMap: handleToggleMiniMap,
    undoDocument,
    redoDocument,
  });

  const { nodes, edges, captureList, focusNodePos, firstSearchPos } = useMindmapGraph({
    root: mindmap.root,
    pinTags,
    layoutDir,
    selectedId,
    searchQuery,
    focusTargetCardId,
    stepMode,
    isRunning,
    handoverActive,
    pendingQuestion,
    focusPose,
    isThinking,
    focusBubble,
    expandedPinId,
    setExpandedPinId,
    onSelect: setSelectedId,
    onAddChild: handleAddChild,
    onToggleCollapse: handleToggleCollapse,
    speakText,
    deletePinTag,
    setChatDrawerOpen,
  });

  // React Flow's <MiniMap> skips any userNode without `measured` dimensions.
  // Capture runtime ResizeObserver measurements via onNodesChange while keeping
  // D3 layout positions and tree state controlled by the store.
  const [measuredDims, setMeasuredDims] = useState<Record<string, { width: number; height: number }>>({});
  const onNodesChange = useCallback((changes: NodeChange[]) => {
    setMeasuredDims((prev) => {
      let next = prev;
      for (const change of changes) {
        if (
          change.type === 'dimensions'
          && change.dimensions
          && change.dimensions.width > 0
          && change.dimensions.height > 0
        ) {
          const cur = prev[change.id];
          if (!cur || cur.width !== change.dimensions.width || cur.height !== change.dimensions.height) {
            if (next === prev) next = { ...prev };
            next[change.id] = { width: change.dimensions.width, height: change.dimensions.height };
          }
        }
      }
      return next;
    });
  }, []);
  const flowNodes = useMemo(
    () => nodes.map((node) => {
      const measured = measuredDims[node.id];
      return measured ? { ...node, measured } : node;
    }),
    [nodes, measuredDims],
  );

  useEffect(() => {
    if (!firstSearchPos) return;
    void setCenter(firstSearchPos.x + 120, firstSearchPos.y + 30, { zoom: 1.0, duration: reducedMotion ? 0 : 380 });
  }, [firstSearchPos, setCenter, reducedMotion]);

  useEffect(() => {
    if (!focusTargetCardId || !focusNodePos) return;
    if (focusNodePos.id === focusTargetCardId && stepMode) {
      void setCenter(focusNodePos.x + 200, focusNodePos.y + 30, {
        zoom: 0.95,
        duration: cameraDuration,
      });
    }
  }, [focusTargetCardId, focusNodePos, stepMode, setCenter, cameraDuration]);

  useEffect(() => {
    return onStageMenuAction((action) => {
      switch (action.type) {
        case 'mindmap:fit-view':
          handleFitMindmap();
          return;
        case 'mindmap:cycle-layout':
          handleCycleLayout();
          return;
        case 'mindmap:toggle-minimap':
          setShowMiniMap((v) => !v);
          return;
        case 'mindmap:expand-all':
          mutateDocument((d) => ({
            ...d,
            mindmap: { ...d.mindmap, root: setMindmapCollapse(d.mindmap.root, Infinity) },
          }));
          scheduleFit();
          return;
        case 'mindmap:collapse-deep':
          mutateDocument((d) => ({
            ...d,
            mindmap: { ...d.mindmap, root: setMindmapCollapse(d.mindmap.root, 2) },
          }));
          scheduleFit();
          return;
        default:
          return;
      }
    });
  }, [handleFitMindmap, handleCycleLayout, scheduleFit, mutateDocument]);

  const resolveMindmapCapture = useCallback(
    (rect: MarqueeRect, bounds: DOMRect) => {
      let left = Math.min(rect.x1, rect.x2);
      let top = Math.min(rect.y1, rect.y2);
      let right = Math.max(rect.x1, rect.x2);
      let bottom = Math.max(rect.y1, rect.y2);
      if (right - left < 16 && bottom - top < 16) {
        left = Math.max(0, left - 90);
        top = Math.max(0, top - 60);
        right = Math.min(bounds.width, right + 90);
        bottom = Math.min(bounds.height, bottom + 60);
      }

      const flowTopLeft = screenToFlowPosition({ x: bounds.left + left, y: bounds.top + top });
      const flowBottomRight = screenToFlowPosition({
        x: bounds.left + right,
        y: bounds.top + bottom,
      });
      const fx1 = Math.min(flowTopLeft.x, flowBottomRight.x);
      const fy1 = Math.min(flowTopLeft.y, flowBottomRight.y);
      const fx2 = Math.max(flowTopLeft.x, flowBottomRight.x);
      const fy2 = Math.max(flowTopLeft.y, flowBottomRight.y);

      const snapshotDataUrl = captureMindmapRegionPng(
        { x: fx1, y: fy1, w: Math.max(180, fx2 - fx1), h: Math.max(120, fy2 - fy1) },
        captureList,
        paperTheme,
      );

      const popoverW = Math.min(340, Math.max(260, bounds.width - 24));
      return {
        screenX: Math.max(12, Math.min(bounds.width - popoverW - 12, right + 12)),
        screenY: Math.max(12, Math.min(bounds.height - 270 - 12, top)),
        flowPinX: Math.round(fx2 - 12),
        flowPinY: Math.round(fy1 + 8),
        snapshotDataUrl,
      };
    },
    [captureList, paperTheme, screenToFlowPosition],
  );

  return (
    <div className="w-full h-full flex flex-col md:flex-row overflow-hidden gap-3 p-3 md:p-4" data-testid="mm-workspace">
      <div
        className="flex-1 min-w-0 min-h-0 flex flex-col rounded-3xl border border-[var(--md-sys-color-outline-variant)] overflow-hidden bg-[var(--md-sys-color-surface-container-lowest)] shadow-sm"
        data-testid="mm-canvas-shell"
      >
        <div
          ref={stageRef}
          className={`relative flex-1 min-h-0 paper-${paperTheme} pattern-${paperPattern}`}
        >
        <MindmapToolbar
          layoutDir={layoutDir}
          onSelectLayout={(dir) => {
            setLayoutDir(dir);
            scheduleFit();
          }}
          onFitView={handleFitMindmap}
          showMiniMap={showMiniMap}
          onToggleMiniMap={handleToggleMiniMap}
          mutateDocument={mutateDocument}
          searchQuery={searchQuery}
          onSearchQueryChange={setSearchQuery}
          showInspectorToggle={selectedNode !== null}
          inspectorOpen={inspectorOpen}
          onToggleInspector={() => setInspectorOpen((open) => !open)}
        />

        <ReactFlow
          nodes={flowNodes}
          edges={edges}
          nodeTypes={mmNodeTypes}
          onNodesChange={onNodesChange}
          onNodeContextMenu={(_e, node) => {
            if (node.type === 'mmNode') {
              setSelectedId(node.id);
            }
          }}
          onPaneClick={() => {
            setExpandedPinId(null);
            setSelectedId(null);
          }}
          // React Flow handles touch through Pointer Events. Make the touch
          // contract explicit instead of inheriting it from library defaults.
          panOnDrag
          zoomOnPinch
          zoomOnScroll
          minZoom={0.35}
          maxZoom={2}
          onMoveEnd={(_, vp) => useAcademyStore.getState().setZoomPct(Math.round(vp.zoom * 100))}
          fitView
          fitViewOptions={{ padding: 0.28 }}
          ariaLabelConfig={flowControlLabels}
        >
          <Controls showFitView={false}
            position="bottom-left"
            className="no-print !bg-[var(--md-sys-color-surface-container-low)] !border-[var(--md-sys-color-outline-variant)] !rounded-2xl overflow-hidden"
          />
          {miniMap.mounted && (
            <div {...miniMap.props} data-panel="right" className="pointer-events-none absolute inset-0">
              <MiniMap
                style={isCompact ? miniMapStyle.compact : miniMapStyle.regular}
                position="bottom-right"
                pannable
                zoomable
                nodeBorderRadius={8}
                nodeStrokeWidth={2}
                ariaLabel="思维导图缩略图导航"
                nodeColor={(node) => {
                  if (node.type === 'companionFocus') return 'transparent';
                  if (node.type === 'pinTag') return 'var(--md-sys-color-tertiary)';
                  const data = node.data as {
                    node?: MindmapNode;
                    isRoot?: boolean;
                    selected?: boolean;
                    isFocused?: boolean;
                    isSearchMatch?: boolean;
                  } | undefined;
                  if (data?.isRoot) return 'var(--md-sys-color-primary)';
                  if (data?.selected || data?.isFocused || data?.isSearchMatch) {
                    return 'var(--md-sys-color-tertiary)';
                  }
                  if (data?.node?.mastery === 'internalized') {
                    return 'var(--md-sys-color-mastery)';
                  }
                  if (data?.node?.collapsed) {
                    return 'var(--md-sys-color-secondary)';
                  }
                  return CANVAS_FLOW_COLORS.minimapNode;
                }}
                nodeStrokeColor={(node) => {
                  if (node.type === 'companionFocus') return 'transparent';
                  if (node.type === 'pinTag') return 'var(--md-sys-color-on-tertiary-container)';
                  const data = node.data as {
                    isRoot?: boolean;
                    selected?: boolean;
                    isFocused?: boolean;
                    isSearchMatch?: boolean;
                  } | undefined;
                  if (data?.isRoot) return 'var(--md-sys-color-on-primary)';
                  if (data?.selected || data?.isFocused || data?.isSearchMatch) {
                    return 'var(--md-sys-color-on-tertiary-container)';
                  }
                  return 'var(--md-sys-color-outline-variant)';
                }}
                maskColor={
                  paperTheme === 'light'
                    ? CANVAS_FLOW_COLORS.minimapMaskLight
                    : CANVAS_FLOW_COLORS.minimapMask
                }
                maskStrokeColor="var(--md-sys-color-primary)"
                maskStrokeWidth={2}
                className={`jj-minimap no-print !bg-[var(--md-sys-color-surface-container-low)] !border !border-[var(--md-sys-color-outline-variant)] !rounded-2xl overflow-hidden !shadow-xl ${!showInspector && !stepMode && !chatDrawerOpen ? 'jj-minimap-with-companion' : ''}`}
              />
            </div>
          )}
        </ReactFlow>

        <StageMarqueeOverlay
          containerRef={stageRef}
          stageLabel="思维导图"
          onResolveCapture={resolveMindmapCapture}
          onPinCreated={(id) => setExpandedPinId(id)}
        />

        </div>
      </div>

      {inspector.mounted && (
        <div
          {...inspector.props}
          data-panel="inspector"
          data-testid="mm-inspector-dock"
          data-open={showInspector}
          className="shrink-0 max-h-[42dvh] w-full overflow-y-auto md:max-h-none md:w-[272px] lg:w-[356px] xl:w-[372px]"
        >
          <MindmapInspector
            key={inspectedNode?.id ?? 'empty'}
            rootId={mindmap.root.id}
            selectedNode={inspectedNode}
            onSelectNode={setSelectedId}
            onDeleteNode={deleteMindmapNode}
            onAddChild={handleAddChild}
            onAddSibling={handleAddSibling}
            mutateDocument={mutateDocument}
          />
        </div>
      )}
    </div>
  );
};

export const MindmapView: React.FC = () => (
  <ReactFlowProvider>
    <MindmapInner />
  </ReactFlowProvider>
);
