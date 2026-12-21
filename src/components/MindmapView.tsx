import React, { useCallback, useEffect, useRef, useState } from 'react';
import '@xyflow/react/dist/style.css';
import { useShallow } from 'zustand/react/shallow';
import { Controls, ReactFlow, ReactFlowProvider, useReactFlow } from '@xyflow/react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { useReducedMotion } from '@/utils/motion';
import { StageMarqueeOverlay, type MarqueeRect } from '@/components/StageMarqueeOverlay';
import { captureMindmapRegionPng } from '@/utils/stageCapture';
import { mmNodeTypes } from './mindmap/mindmapNodeTypes';
import { MindmapInspector } from './mindmap/MindmapInspector';
import { MindmapToolbar } from './mindmap/MindmapToolbar';
import { useMindmapEditing } from './mindmap/useMindmapEditing';
import { useMindmapGraph } from './mindmap/useMindmapGraph';
import { useMindmapShortcuts } from './mindmap/useMindmapShortcuts';
import type { MindmapLayoutDir } from './mindmap/types';

const MindmapInner: React.FC = () => {
  const { mindmap,
    pinTags,
    paperTheme,
    paperPattern,
    stepMode,
    isRunning,
    handoverActive,
    pendingQuestion,
    focusTargetCardId,
    focusPose,
    focusBubble,
    isThinking,
    docUndoStack,
    docRedoStack,
    mutateDocument,
    undoDocument,
    redoDocument,
    deleteMindmapNode,
    deletePinTag,
    speakText,
    setChatDrawerOpen, } = useAcademyStore(
    useShallow((s) => ({ mindmap: s.doc.mindmap, pinTags: s.doc.pinTags, paperTheme: s.doc.paperTheme, paperPattern: s.doc.paperPattern, stepMode: s.stepMode, isRunning: s.isRunning, handoverActive: s.handoverActive, pendingQuestion: s.pendingQuestion, focusTargetCardId: s.focusTargetCardId, focusPose: s.focusPose, focusBubble: s.focusBubble, isThinking: s.isThinking, docUndoStack: s.docUndoStack, docRedoStack: s.docRedoStack, mutateDocument: s.mutateDocument, undoDocument: s.undoDocument, redoDocument: s.redoDocument, deleteMindmapNode: s.deleteMindmapNode, deletePinTag: s.deletePinTag, speakText: s.speakText, setChatDrawerOpen: s.setChatDrawerOpen })),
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
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const showInspector = selectedNode !== null && inspectorOpen;
  const { setCenter, fitView, screenToFlowPosition } = useReactFlow();
  const stageRef = useRef<HTMLDivElement>(null);
  const reducedMotion = useReducedMotion();
  const cameraDuration = reducedMotion ? 0 : 500;
  const fitDuration = reducedMotion ? 0 : 350;

  useMindmapShortcuts({
    root: mindmap.root,
    selectedNodeId: selectedNode?.id ?? null,
    onAddChild: handleAddChild,
    onAddSibling: handleAddSibling,
    onSelectNode: setSelectedId,
    onDeleteNode: deleteMindmapNode,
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
            window.setTimeout(() => void fitView({ padding: 0.24, duration: fitDuration }), 60);
          }}
          onFitView={() => void fitView({ padding: 0.24, duration: fitDuration })}
          canUndo={docUndoStack.length > 0}
          canRedo={docRedoStack.length > 0}
          onUndo={undoDocument}
          onRedo={redoDocument}
          mutateDocument={mutateDocument}
          searchQuery={searchQuery}
          onSearchQueryChange={setSearchQuery}
          showInspectorToggle={selectedNode !== null}
          inspectorOpen={inspectorOpen}
          onToggleInspector={() => setInspectorOpen((open) => !open)}
        />

        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={mmNodeTypes}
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
          fitView
          fitViewOptions={{ padding: 0.28 }}
          proOptions={{ hideAttribution: true }}
        >
          <Controls
            position="bottom-left"
            className="no-print !bg-[var(--md-sys-color-surface-container-low)] !border-[var(--md-sys-color-outline-variant)] !rounded-2xl overflow-hidden"
          />
        </ReactFlow>

        <StageMarqueeOverlay
          containerRef={stageRef}
          stageLabel="思维导图"
          onResolveCapture={resolveMindmapCapture}
          onPinCreated={(id) => setExpandedPinId(id)}
        />

        </div>
      </div>

      <div
        data-testid="mm-inspector-dock"
        data-open={showInspector ? 'true' : 'false'}
        aria-hidden={!showInspector}
        inert={!showInspector}
        className={`shrink-0 overflow-hidden transition-[width,max-height,opacity,transform] duration-300 ease-out md:max-h-none ${
          showInspector
            ? 'w-full translate-x-0 opacity-100 md:w-[288px] lg:w-[356px] xl:w-[372px]'
            : 'pointer-events-none w-0 max-h-0 translate-x-3 opacity-0 md:w-0'
        }`}
      >
        <MindmapInspector
          key={selectedNode?.id ?? 'empty'}
          rootId={mindmap.root.id}
          selectedNode={selectedNode}
          onSelectNode={setSelectedId}
          onDeleteNode={deleteMindmapNode}
          onAddChild={handleAddChild}
          onAddSibling={handleAddSibling}
          mutateDocument={mutateDocument}
        />
      </div>
    </div>
  );
};

export const MindmapView: React.FC = () => (
  <ReactFlowProvider>
    <MindmapInner />
  </ReactFlowProvider>
);
