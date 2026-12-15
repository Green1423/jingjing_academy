import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ReactFlow,
  Handle,
  Position,
  Controls,
  useReactFlow,
  ReactFlowProvider,
  type Node,
  type Edge,
  type NodeProps,
} from '@xyflow/react';
import { hierarchy, tree } from 'd3-hierarchy';
import {
  CheckCircle2,
  ChevronsDownUp,
  ChevronsUpDown,
  Download,
  GitBranch,
  Maximize2,
  Plus,
  Redo2,
  Search,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import type { CompanionPose, MindmapNode } from '@/types/models';
import { InlineMath } from '@/components/MathMarkdown';
import { CompanionAvatar } from '@/components/CompanionAvatar';
import { PinTagNode, type PinTagNodeData } from '@/components/PinTagNode';
import { StageMarqueeOverlay, type MarqueeRect } from '@/components/StageMarqueeOverlay';
import { StageActionControls } from '@/components/StageActionControls';
import { captureMindmapRegionPng, type MindmapCaptureNode } from '@/utils/stageCapture';
import { exportArtifactWithDialog } from '@/api/kernel';

type MindmapLayoutDir = 'right' | 'both' | 'down';

interface MmNodeData extends Record<string, unknown> {
  node: MindmapNode;
  isRoot: boolean;
  selected: boolean;
  isFocused: boolean;
  isSearchMatch: boolean;
  layoutDir: MindmapLayoutDir;
  side: 'left' | 'right' | 'down' | 'root';
  onSelect: (id: string) => void;
  onAddChild: (parentId: string) => void;
  onToggleCollapse: (nodeId: string) => void;
}

interface CompanionFocusNodeData extends Record<string, unknown> {
  pose: CompanionPose;
  isThinking: boolean;
  bubble: string | null;
  stepMode: boolean;
  bubbleSide?: 'left' | 'right';
  onOpenDrawer: () => void;
}

const MmCompanionFocusNode: React.FC<NodeProps<Node<CompanionFocusNodeData>>> = ({ data }) => (
  <div className="nodrag nopan nowheel pointer-events-auto">
    <CompanionAvatar
      pose={data.pose}
      isThinking={data.isThinking}
      bubble={data.bubble}
      onOpenDrawer={data.onOpenDrawer}
      size={data.stepMode ? 'lg' : 'md'}
      bubbleSide={data.bubbleSide ?? 'right'}
    />
  </div>
);

const MindmapNodeCard: React.FC<NodeProps<Node<MmNodeData>>> = ({ data }) => {
  const {
    node,
    isRoot,
    selected,
    isFocused,
    isSearchMatch,
    layoutDir,
    side,
    onSelect,
    onAddChild,
    onToggleCollapse,
  } = data;

  const masteryColor =
    node.mastery === 'internalized'
      ? 'bg-[var(--md-sys-color-mastery)]'
      : 'bg-[var(--md-sys-color-tertiary)]';

  const targetPos =
    layoutDir === 'down'
      ? Position.Top
      : side === 'left'
        ? Position.Right
        : Position.Left;
  const sourcePos =
    layoutDir === 'down'
      ? Position.Bottom
      : side === 'left'
        ? Position.Left
        : Position.Right;

  return (
    <div
      data-ctx-mm-node-id={node.id}
      onClick={() => onSelect(node.id)}
      onContextMenu={() => onSelect(node.id)}
      className={`group relative px-4 py-3 rounded-2xl border transition-all cursor-pointer min-w-[205px] max-w-[330px] ${
        isRoot
          ? 'bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] border-transparent shadow-lg font-semibold'
          : 'bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface)] border-[var(--md-sys-color-outline-variant)] shadow-md'
      } ${
        isSearchMatch
          ? 'ring-2 ring-amber-400 shadow-[0_0_24px_rgba(245,158,11,0.38)]'
          : isFocused
            ? 'ring-2 ring-[var(--md-sys-color-primary)] shadow-[0_0_26px_rgba(138,180,248,0.32)]'
            : selected
              ? 'ring-2 ring-[var(--md-sys-color-tertiary)]'
              : ''
      }`}
    >
      {!isRoot && (
        <Handle
          id="in"
          type="target"
          position={targetPos}
          className="!w-2 !h-2 !bg-[var(--md-sys-color-primary)] !border-none"
        />
      )}
      {isRoot && layoutDir === 'both' ? (
        <>
          <Handle id="out-right" type="source" position={Position.Right} className="!w-2 !h-2 !bg-[var(--md-sys-color-primary)] !border-none" />
          <Handle id="out-left" type="source" position={Position.Left} className="!w-2 !h-2 !bg-[var(--md-sys-color-primary)] !border-none" />
        </>
      ) : (
        <Handle
          id="out"
          type="source"
          position={sourcePos}
          className="!w-2 !h-2 !bg-[var(--md-sys-color-primary)] !border-none"
        />
      )}

      <div className="flex items-start gap-2">
        {!isRoot && <span className={`w-2 h-2 rounded-full shrink-0 mt-1.5 ${masteryColor}`} />}
        <span className="text-[13.5px] leading-snug min-w-0 whitespace-pre-wrap break-words">
          <InlineMath text={node.text} />
        </span>
      </div>
      {node.note && (
        <p
          className={`mt-1.5 text-[11.5px] leading-relaxed whitespace-pre-wrap break-words ${
            isRoot ? 'opacity-90' : 'text-[var(--md-sys-color-on-surface-variant)]'
          }`}
        >
          <InlineMath text={node.note} />
        </p>
      )}

      {/* Collapse / Expand branch badge */}
      {node.children.length > 0 && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleCollapse(node.id);
          }}
          className={`absolute ${
            layoutDir === 'down'
              ? 'left-1/2 -translate-x-1/2 -bottom-3'
              : side === 'left'
                ? '-left-3 top-1/2 -translate-y-1/2'
                : '-right-3 top-1/2 -translate-y-1/2'
          } min-w-[22px] h-[22px] px-1 rounded-full text-[10px] font-mono font-semibold bg-[var(--md-sys-color-surface-container-highest)] text-[var(--md-sys-color-on-surface)] border border-[var(--md-sys-color-outline-variant)] shadow flex items-center justify-center hover:bg-[var(--md-sys-color-primary)] hover:text-[var(--md-sys-color-on-primary)] transition-colors`}
          title={node.collapsed ? `展开 ${node.children.length} 个子节点` : '折叠分支'}
        >
          {node.collapsed ? `+${node.children.length}` : '−'}
        </button>
      )}

      {/* Quick Add Child Hover Button */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onAddChild(node.id);
        }}
        className={`${selected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'} absolute ${
          layoutDir === 'down' ? '-right-2.5 -bottom-2.5' : '-top-2.5 -right-2.5'
        } w-6 h-6 rounded-full bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] flex items-center justify-center shadow-md transition-opacity`}
        title="添加子节点 (Tab)"
      >
        <Plus className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};

const mmNodeTypes = {
  mmNode: MindmapNodeCard,
  pinTag: PinTagNode,
  companionFocus: MmCompanionFocusNode,
};

function updateNodeInTree(
  root: MindmapNode,
  id: string,
  fn: (n: MindmapNode) => MindmapNode,
): MindmapNode {
  if (root.id === id) return fn(root);
  return {
    ...root,
    children: root.children.map((c) => updateNodeInTree(c, id, fn)),
  };
}

function setCollapseAll(root: MindmapNode, collapsed: boolean, isRoot = true): MindmapNode {
  return {
    ...root,
    collapsed: isRoot ? false : collapsed,
    children: root.children.map((c) => setCollapseAll(c, collapsed, false)),
  };
}

function findNode(root: MindmapNode, id: string): MindmapNode | null {
  if (root.id === id) return root;
  for (const c of root.children) {
    const found = findNode(c, id);
    if (found) return found;
  }
  return null;
}

function estimateMindmapNodeHeight(node: MindmapNode): number {
  const countWrapped = (raw: string | null | undefined, charsPerLine: number): number => {
    if (!raw) return 0;
    return raw
      .replace(/\r/g, '')
      .split('\n')
      .reduce((sum, seg) => sum + Math.max(1, Math.ceil(seg.trim().length / charsPerLine)), 0);
  };
  const titleLines = Math.max(1, countWrapped(node.text, 14));
  const noteLines = countWrapped(node.note, 19);
  const hasMath = /\$/.test(node.text) || /\$/.test(node.note ?? '');
  return 32 + titleLines * 22 + (noteLines > 0 ? 8 + noteLines * 20 : 0) + (hasMath ? 16 : 0);
}

function resolveMindmapHorizontalTreeSpacing(
  laid: ReturnType<ReturnType<typeof tree<MindmapNode>>>,
  skipRoot: boolean,
) {
  const byDepth = new Map<number, (typeof laid)[]>();
  let maxDepth = 0;
  laid.each((d) => {
    if (skipRoot && d.depth === 0) return;
    maxDepth = Math.max(maxDepth, d.depth);
    const list = byDepth.get(d.depth) ?? [];
    list.push(d);
    byDepth.set(d.depth, list);
  });

  const enforceColumn = (col: (typeof laid)[]) => {
    col.sort((a, b) => a.x - b.x);
    for (let i = 1; i < col.length; i++) {
      const prev = col[i - 1];
      const cur = col[i];
      const sameParent = prev.parent === cur.parent;
      const gap = sameParent ? 46 : 68;
      const needed = Math.max(136, estimateMindmapNodeHeight(prev.data) + gap);
      if (cur.x < prev.x + needed) {
        cur.x = prev.x + needed;
      }
    }
  };

  // Bottom-up pass: space deeper sibling columns first, then re-center parents & re-space
  for (let depth = maxDepth; depth >= (skipRoot ? 1 : 0); depth--) {
    const col = byDepth.get(depth);
    if (!col || col.length === 0) continue;
    for (const node of col) {
      if (node.children && node.children.length > 0) {
        const first = node.children[0];
        const last = node.children[node.children.length - 1];
        node.x = (first.x + last.x) / 2;
      }
    }
    enforceColumn(col);
  }

  // Center the side vertically around y = 0 so left & right branches balance around the core root
  if (skipRoot) {
    let minY = Infinity;
    let maxY = -Infinity;
    laid.each((d) => {
      if (d.depth === 0) return;
      minY = Math.min(minY, d.x);
      maxY = Math.max(maxY, d.x + estimateMindmapNodeHeight(d.data));
    });
    if (Number.isFinite(minY) && Number.isFinite(maxY)) {
      const shift = (minY + maxY) / 2;
      laid.each((d) => {
        if (d.depth > 0) d.x -= shift;
      });
    }
  }
}

function findParentId(root: MindmapNode, targetId: string): string | null {
  for (const c of root.children) {
    if (c.id === targetId) return root.id;
    const nested = findParentId(c, targetId);
    if (nested) return nested;
  }
  return null;
}

const MindmapInner: React.FC = () => {
  const {
    doc,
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
    addMindmapChild,
    deleteMindmapNode,
    selectedMindmapNodeId,
    setSelectedMindmapNodeId,
    deletePinTag,
    speakText,
    setChatDrawerOpen,
    showToast,
  } = useAcademyStore();

  const [selectedId, setSelectedIdState] = useState<string>(doc.mindmap.root.id);
  const setSelectedId = useCallback(
    (id: string) => {
      setSelectedIdState(id);
      setSelectedMindmapNodeId(id);
    },
    [setSelectedMindmapNodeId],
  );
  useEffect(() => {
    if (selectedMindmapNodeId && selectedMindmapNodeId !== selectedId) {
      if (findNode(doc.mindmap.root, selectedMindmapNodeId)) {
        setSelectedIdState(selectedMindmapNodeId);
      }
    }
  }, [selectedMindmapNodeId, selectedId, doc.mindmap.root]);
  const [expandedPinId, setExpandedPinId] = useState<string | null>(null);
  // Default to bilateral ('both') layout so branches extend left & right around the central core node
  const [layoutDir, setLayoutDir] = useState<MindmapLayoutDir>('both');
  const [searchQuery, setSearchQuery] = useState('');
  const { setCenter, fitView, screenToFlowPosition } = useReactFlow();
  const stageRef = useRef<HTMLDivElement>(null);

  const selectedNode = useMemo(
    () => findNode(doc.mindmap.root, selectedId) ?? doc.mindmap.root,
    [doc.mindmap.root, selectedId],
  );

  const handleAddChild = useCallback(
    (parentId: string) => {
      // Ensure parent is expanded when adding child
      mutateDocument((d) => ({
        ...d,
        mindmap: {
          ...d.mindmap,
          root: updateNodeInTree(d.mindmap.root, parentId, (n) => ({
            ...n,
            collapsed: false,
          })),
        },
      }));
      const newId = addMindmapChild(parentId);
      setSelectedId(newId);
    },
    [addMindmapChild, mutateDocument],
  );

  const handleAddSibling = useCallback(
    (nodeId: string) => {
      const parentId = findParentId(doc.mindmap.root, nodeId);
      if (!parentId) {
        handleAddChild(doc.mindmap.root.id);
        return;
      }
      handleAddChild(parentId);
    },
    [doc.mindmap.root, handleAddChild],
  );

  const handleToggleCollapse = useCallback(
    (nodeId: string) => {
      mutateDocument((d) => ({
        ...d,
        mindmap: {
          ...d.mindmap,
          root: updateNodeInTree(d.mindmap.root, nodeId, (n) => ({
            ...n,
            collapsed: !n.collapsed,
          })),
        },
      }));
    },
    [mutateDocument],
  );

  // Mindmap keyboard shortcuts: Tab (child), Enter (sibling), Delete, Ctrl+Z/Y
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement | null)?.isContentEditable) {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        undoDocument();
        return;
      }
      if (
        (e.ctrlKey || e.metaKey) &&
        (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))
      ) {
        e.preventDefault();
        redoDocument();
        return;
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        handleAddChild(selectedNode.id);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        handleAddSibling(selectedNode.id);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedNode.id !== doc.mindmap.root.id) {
        e.preventDefault();
        const pid = findParentId(doc.mindmap.root, selectedNode.id) ?? doc.mindmap.root.id;
        deleteMindmapNode(selectedNode.id);
        setSelectedId(pid);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedNode.id, doc.mindmap.root, handleAddChild, handleAddSibling, deleteMindmapNode, undoDocument, redoDocument]);

  const handleTogglePin = useCallback((pinId: string) => {
    setExpandedPinId((cur) => (cur === pinId ? null : pinId));
  }, []);

  const searchLower = searchQuery.trim().toLowerCase();

  const { nodes, edges, captureList, focusNodePos, firstSearchPos } = useMemo(() => {
    const rfNodes: Node[] = [];
    const rfEdges: Edge[] = [];
    const capNodes: MindmapCaptureNode[] = [];
    let lastNodePos = null as { id: string; x: number; y: number; side: 'left' | 'right' | 'down' | 'root' } | null;
    let targetPos = null as { id: string; x: number; y: number; side: 'left' | 'right' | 'down' | 'root' } | null;
    let searchHitPos = null as { id: string; x: number; y: number } | null;

    const pushNode = (
      dataNode: MindmapNode,
      pos: { x: number; y: number },
      isRoot: boolean,
      side: 'left' | 'right' | 'down' | 'root',
      parentPos?: { x: number; y: number },
      parentId?: string,
      sourceHandle?: string,
    ) => {
      const isFocused = focusTargetCardId === dataNode.id;
      const isSearchMatch =
        Boolean(searchLower) &&
        (dataNode.text.toLowerCase().includes(searchLower) ||
          (dataNode.note ?? '').toLowerCase().includes(searchLower));
      lastNodePos = { id: dataNode.id, ...pos, side };
      if (isFocused) targetPos = { id: dataNode.id, ...pos, side };
      if (isSearchMatch && !searchHitPos) searchHitPos = { id: dataNode.id, ...pos };

      capNodes.push({
        node: dataNode,
        x: pos.x,
        y: pos.y,
        parentX: parentPos?.x,
        parentY: parentPos?.y,
      });

      rfNodes.push({
        id: dataNode.id,
        type: 'mmNode',
        position: pos,
        data: {
          node: dataNode,
          isRoot,
          selected: dataNode.id === selectedId,
          isFocused,
          isSearchMatch,
          layoutDir,
          side,
          onSelect: setSelectedId,
          onAddChild: handleAddChild,
          onToggleCollapse: handleToggleCollapse,
        },
      });
      if (parentId) {
        rfEdges.push({
          id: `mme-${parentId}-${dataNode.id}`,
          source: parentId,
          sourceHandle: sourceHandle ?? 'out',
          target: dataNode.id,
          targetHandle: 'in',
          type: 'default',
          style: { stroke: 'rgba(138,180,248,0.55)', strokeWidth: 2 },
        });
      }
    };

    if (layoutDir === 'both') {
      // Balanced Left + Right radial mindmap around central root (0, 0)
      const root = doc.mindmap.root;
      const rootH = estimateMindmapNodeHeight(root);
      pushNode(root, { x: 0, y: -rootH / 2 }, true, 'root');
      if (!root.collapsed) {
        const rightChildren = root.children.filter((_, i) => i % 2 === 0);
        const leftChildren = root.children.filter((_, i) => i % 2 === 1);

        const layoutSide = (branchChildren: MindmapNode[], dir: 'left' | 'right') => {
          if (branchChildren.length === 0) return;
          const virtualRoot: MindmapNode = { ...root, children: branchChildren };
          const h = hierarchy(virtualRoot, (d) => (d.collapsed ? [] : d.children));
          const laid = tree<MindmapNode>()
            .nodeSize([196, 430])
            .separation((a, b) => (a.parent === b.parent ? 1.25 : 1.65))(h);
          resolveMindmapHorizontalTreeSpacing(laid, true);
          laid.each((d) => {
            if (d.depth === 0) return;
            const pos = { x: dir === 'right' ? d.y : -d.y, y: d.x };
            const parentPos =
              d.parent && d.parent.depth > 0
                ? { x: dir === 'right' ? d.parent.y : -d.parent.y, y: d.parent.x }
                : { x: 0, y: -rootH / 2 };
            const parentId = d.parent ? d.parent.data.id : root.id;
            pushNode(
              d.data,
              pos,
              false,
              dir,
              parentPos,
              parentId,
              d.depth === 1 ? (dir === 'right' ? 'out-right' : 'out-left') : 'out',
            );
          });
        };

        layoutSide(rightChildren, 'right');
        layoutSide(leftChildren, 'left');
      }
    } else {
      const h = hierarchy(doc.mindmap.root, (d) => (d.collapsed ? [] : d.children));
      const layout =
        layoutDir === 'down'
          ? tree<MindmapNode>()
              .nodeSize([380, 240])
              .separation((a, b) => (a.parent === b.parent ? 1.15 : 1.4))
          : tree<MindmapNode>()
              .nodeSize([196, 430])
              .separation((a, b) => (a.parent === b.parent ? 1.25 : 1.65));
      const laid = layout(h);
      if (layoutDir !== 'down') {
        resolveMindmapHorizontalTreeSpacing(laid, false);
      }
      laid.each((d) => {
        const pos = layoutDir === 'down' ? { x: d.x, y: d.y } : { x: d.y, y: d.x };
        const parentPos = d.parent
          ? layoutDir === 'down'
            ? { x: d.parent.x, y: d.parent.y }
            : { x: d.parent.y, y: d.parent.x }
          : undefined;
        pushNode(
          d.data,
          pos,
          d.depth === 0,
          layoutDir === 'down' ? 'down' : 'right',
          parentPos,
          d.parent?.data.id,
        );
      });
    }

    const isExplainingActive =
      stepMode || isRunning || handoverActive || Boolean(pendingQuestion) || Boolean(focusBubble);
    const chosenFocus: { id: string; x: number; y: number; side: 'left' | 'right' | 'down' | 'root' } | null =
      targetPos ?? lastNodePos;
    if (isExplainingActive && chosenFocus) {
      const isLeftBranch = chosenFocus.side === 'left';
      rfNodes.push({
        id: '__mm-companion-focus__',
        type: 'companionFocus',
        position: {
          x: isLeftBranch ? chosenFocus.x - 135 : chosenFocus.x + 355,
          y: chosenFocus.y - 14,
        },
        draggable: false,
        selectable: false,
        zIndex: 90,
        data: {
          pose: focusPose,
          isThinking,
          bubble: focusBubble,
          stepMode,
          bubbleSide: isLeftBranch ? 'left' : 'right',
          onOpenDrawer: () => setChatDrawerOpen(true),
        },
      });
    }

    for (const pin of doc.pinTags ?? []) {
      rfNodes.push({
        id: `pin-node-${pin.id}`,
        type: 'pinTag',
        position: { x: pin.x, y: pin.y },
        zIndex: expandedPinId === pin.id ? 80 : 35,
        data: {
          pin,
          expanded: expandedPinId === pin.id,
          onToggleExpand: handleTogglePin,
          onSpeak: (text: string) => void speakText(text),
          onDelete: (id: string) => {
            if (expandedPinId === id) setExpandedPinId(null);
            deletePinTag(id);
          },
        } satisfies PinTagNodeData,
      });
    }

    return {
      nodes: rfNodes,
      edges: rfEdges,
      captureList: capNodes,
      focusNodePos: chosenFocus,
      firstSearchPos: searchHitPos,
    };
  }, [
    doc.mindmap.root,
    doc.pinTags,
    selectedId,
    focusTargetCardId,
    focusPose,
    isThinking,
    focusBubble,
    stepMode,
    isRunning,
    handoverActive,
    pendingQuestion,
    expandedPinId,
    layoutDir,
    searchLower,
    handleAddChild,
    handleToggleCollapse,
    handleTogglePin,
    speakText,
    deletePinTag,
    setChatDrawerOpen,
  ]);

  useEffect(() => {
    if (!firstSearchPos) return;
    void setCenter(firstSearchPos.x + 120, firstSearchPos.y + 30, { zoom: 1.0, duration: 380 });
  }, [firstSearchPos, setCenter]);

  useEffect(() => {
    if (!focusTargetCardId || !focusNodePos) return;
    if (focusNodePos.id === focusTargetCardId && (stepMode || isRunning)) {
      void setCenter(focusNodePos.x + 200, focusNodePos.y + 30, {
        zoom: 0.95,
        duration: 500,
      });
    }
  }, [focusTargetCardId, focusNodePos, stepMode, isRunning, setCenter]);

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
        doc.paperTheme,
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
    [captureList, doc.paperTheme, screenToFlowPosition],
  );

  const handleExport = async (fmt: 'xmind' | 'mm' | 'svg' | 'pdf') => {
    try {
      const res = await exportArtifactWithDialog(
        fmt,
        doc.mindmap.title.replace(/[^\w\u4e00-\u9fa5-]+/g, '_'),
      );
      if (res) showToast(`导图已导出：${res}`);
    } catch (e) {
      showToast(`导出失败：${String(e)}`);
    }
  };

  return (
    <div className="w-full h-full flex flex-col md:flex-row overflow-hidden">
      <div
        ref={stageRef}
        className={`relative flex-1 min-h-0 paper-${doc.paperTheme} pattern-${doc.paperPattern}`}
      >
        {/* Top Studio Controls Bar */}
        <div className="no-print absolute top-2.5 left-2.5 right-2.5 z-20 flex items-center justify-between gap-2 pointer-events-none">
          <div className="pointer-events-auto flex items-center gap-1 p-1 rounded-full bg-[var(--md-sys-color-surface-container-low)]/95 backdrop-blur-md border border-[var(--md-sys-color-outline-variant)] shadow-lg overflow-x-auto no-scrollbar">
            {/* 3 Layout Directions */}
            {(
              [
                { id: 'right', label: '逻辑树' },
                { id: 'both', label: '辐射导图' },
                { id: 'down', label: '结构图' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setLayoutDir(opt.id);
                  window.setTimeout(() => void fitView({ padding: 0.24, duration: 350 }), 60);
                }}
                className={`px-2.5 py-1 rounded-full text-xs transition-colors whitespace-nowrap ${
                  layoutDir === opt.id
                    ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-medium'
                    : 'hover:bg-[var(--md-sys-color-surface-container-high)]'
                }`}
              >
                {opt.label}
              </button>
            ))}

            <div className="w-px h-4 bg-[var(--md-sys-color-outline-variant)] mx-0.5" />

            <button
              type="button"
              onClick={() =>
                mutateDocument((d) => ({
                  ...d,
                  mindmap: { ...d.mindmap, root: setCollapseAll(d.mindmap.root, false) },
                }))
              }
              className="p-1.5 rounded-full hover:bg-[var(--md-sys-color-surface-container-high)]"
              title="全部展开"
            >
              <ChevronsUpDown className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() =>
                mutateDocument((d) => ({
                  ...d,
                  mindmap: { ...d.mindmap, root: setCollapseAll(d.mindmap.root, true) },
                }))
              }
              className="p-1.5 rounded-full hover:bg-[var(--md-sys-color-surface-container-high)]"
              title="全部折叠"
            >
              <ChevronsDownUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={docUndoStack.length === 0}
              onClick={undoDocument}
              className="p-1.5 rounded-full hover:bg-[var(--md-sys-color-surface-container-high)] disabled:opacity-30"
              title="撤销 (Ctrl+Z)"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={docRedoStack.length === 0}
              onClick={redoDocument}
              className="p-1.5 rounded-full hover:bg-[var(--md-sys-color-surface-container-high)] disabled:opacity-30"
              title="重做 (Ctrl+Y)"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void fitView({ padding: 0.24, duration: 350 })}
              className="p-1.5 rounded-full hover:bg-[var(--md-sys-color-surface-container-high)]"
              title="居中适配"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="pointer-events-auto flex items-center gap-1 p-1 rounded-full bg-[var(--md-sys-color-surface-container-low)]/95 backdrop-blur-md border border-[var(--md-sys-color-outline-variant)] shadow-lg">
            <div className="flex relative items-center">
              <Search className="w-3.5 h-3.5 absolute left-2.5 text-[var(--md-sys-color-on-surface-variant)]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜节点..."
                className="w-24 sm:w-28 focus:w-36 transition-all pl-7 pr-5 py-1 rounded-full text-xs bg-[var(--md-sys-color-surface-container)] outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-1.5 text-[var(--md-sys-color-on-surface-variant)]"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
            <StageActionControls stage="mindmap" collapsed />
          </div>
        </div>

        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={mmNodeTypes}
          onNodeContextMenu={(_e, node) => {
            if (node.type === 'mmNode') {
              setSelectedId(node.id);
            }
          }}
          onPaneClick={() => setExpandedPinId(null)}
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

        {stepMode && (
          <div className="pointer-events-none absolute inset-0 spotlight-veil transition-opacity duration-500 z-10" />
        )}

        {!focusNodePos && (
          <div className="no-print absolute bottom-3 right-3 z-20">
            <CompanionAvatar
              pose={focusPose}
              isThinking={isThinking}
              bubble={focusBubble}
              onOpenDrawer={() => setChatDrawerOpen(true)}
              size={stepMode ? 'lg' : 'md'}
            />
          </div>
        )}
      </div>

      {/* Right Node Inspector */}
      <div className="no-print flex w-full md:w-76 shrink-0 flex-col p-3 md:p-4 gap-3 bg-[var(--md-sys-color-surface-container-low)] border-t md:border-t-0 md:border-l border-[var(--md-sys-color-outline-variant)] max-h-[40%] md:max-h-none overflow-y-auto">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
            节点属性
          </span>
          {selectedNode.id !== doc.mindmap.root.id && (
            <button
              type="button"
              onClick={() => {
                deleteMindmapNode(selectedNode.id);
                setSelectedId(doc.mindmap.root.id);
              }}
              className="p-1.5 rounded-full text-red-400 hover:bg-red-500/15"
              title="删除节点 (Delete)"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <label className="space-y-1 text-xs">
          <span className="text-[var(--md-sys-color-on-surface-variant)]">标题（支持 $LaTeX$）</span>
          <input
            type="text"
            value={selectedNode.text}
            onChange={(e) => {
              const val = e.target.value;
              mutateDocument((d) => ({
                ...d,
                mindmap: {
                  ...d.mindmap,
                  root: updateNodeInTree(d.mindmap.root, selectedNode.id, (n) => ({
                    ...n,
                    text: val,
                  })),
                },
              }));
            }}
            className="w-full px-3 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
          />
        </label>

        {selectedNode.id !== doc.mindmap.root.id && (
          <div className="space-y-1 text-xs">
            <span className="text-[var(--md-sys-color-on-surface-variant)]">掌握状态</span>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() =>
                  mutateDocument((d) => ({
                    ...d,
                    mindmap: {
                      ...d.mindmap,
                      root: updateNodeInTree(d.mindmap.root, selectedNode.id, (n) => ({
                        ...n,
                        mastery: 'internalized',
                      })),
                    },
                  }))
                }
                className={`py-1.5 rounded-xl border flex items-center justify-center gap-1 text-[11.5px] ${
                  selectedNode.mastery === 'internalized'
                    ? 'border-[var(--md-sys-color-mastery)] bg-[var(--md-sys-color-mastery-container)] text-[var(--md-sys-color-mastery)] font-medium'
                    : 'border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)]'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>已内化</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  mutateDocument((d) => ({
                    ...d,
                    mindmap: {
                      ...d.mindmap,
                      root: updateNodeInTree(d.mindmap.root, selectedNode.id, (n) => ({
                        ...n,
                        mastery: 'ai-draft',
                      })),
                    },
                  }))
                }
                className={`py-1.5 rounded-xl border flex items-center justify-center gap-1 text-[11.5px] ${
                  selectedNode.mastery !== 'internalized'
                    ? 'border-[var(--md-sys-color-tertiary)] bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-tertiary)] font-medium'
                    : 'border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)]'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>待消化</span>
              </button>
            </div>
          </div>
        )}

        <label className="space-y-1 text-xs">
          <span className="text-[var(--md-sys-color-on-surface-variant)]">
            详细备注（导出至 XMind / FreeMind）
          </span>
          <textarea
            rows={5}
            value={selectedNode.note ?? ''}
            onChange={(e) => {
              const val = e.target.value;
              mutateDocument((d) => ({
                ...d,
                mindmap: {
                  ...d.mindmap,
                  root: updateNodeInTree(d.mindmap.root, selectedNode.id, (n) => ({
                    ...n,
                    note: val,
                  })),
                },
              }));
            }}
            className="w-full px-3 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)] resize-y"
          />
        </label>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => handleAddChild(selectedNode.id)}
            className="py-2 rounded-full text-xs font-medium bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] flex items-center justify-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>子节点</span>
          </button>
          <button
            type="button"
            onClick={() => handleAddSibling(selectedNode.id)}
            className="py-2 rounded-full text-xs font-medium bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)] flex items-center justify-center gap-1"
          >
            <GitBranch className="w-3.5 h-3.5" />
            <span>同级节点</span>
          </button>
        </div>

        <div className="mt-auto pt-2 border-t border-[var(--md-sys-color-outline-variant)]/60 text-[10.5px] text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
          快捷键：<code className="px-1 rounded bg-white/8">Tab</code> 添加子节点 ·{' '}
          <code className="px-1 rounded bg-white/8">Enter</code> 添加同级 ·{' '}
          <code className="px-1 rounded bg-white/8">Delete</code> 删除
        </div>
      </div>
    </div>
  );
};

export const MindmapView: React.FC = () => (
  <ReactFlowProvider>
    <MindmapInner />
  </ReactFlowProvider>
);
