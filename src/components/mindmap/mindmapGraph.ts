import type { Edge, Node } from '@xyflow/react';
import type { AskUserRequest, CompanionPose, MindmapNode, PinTag } from '@/types/models';
import type { PinTagNodeData } from '@/components/PinTagNode';
import type { MindmapCaptureNode } from '@/utils/stageCapture';
import { MINDMAP_EDGE_COLOR } from '@/theme/palette';
import { layoutMindmap } from './mindmapLayout';
import type {
  MindmapLayoutDir,
  MindmapNodePosition,
  MindmapSearchPosition,
  MmNodeData,
} from './types';

export interface MindmapGraphInput {
  root: MindmapNode;
  pinTags: PinTag[] | undefined;
  layoutDir: MindmapLayoutDir;
  selectedId: string | null;
  searchLower: string;
  focusTargetCardId: string | null;
  stepMode: boolean;
  isRunning: boolean;
  handoverActive: boolean;
  pendingQuestion: AskUserRequest | null;
  focusPose: CompanionPose;
  isThinking: boolean;
  focusBubble: string | null;
  expandedPinId: string | null;
  onSelect: (id: string) => void;
  onAddChild: (parentId: string) => void;
  onToggleCollapse: (nodeId: string) => void;
  onTogglePin: (pinId: string) => void;
  onExpandedPinChange: (pinId: string | null) => void;
  onSpeak: (text: string) => void;
  onDeletePin: (pinId: string) => void;
  onOpenDrawer: (open: boolean) => void;
  /** Optional precomputed d3 layout; lets interactivity-only updates skip re-layout. */
  precomputedLayout?: ReturnType<typeof layoutMindmap>;
}

export interface MindmapGraph {
  nodes: Node[];
  edges: Edge[];
  captureList: MindmapCaptureNode[];
  focusNodePos: MindmapNodePosition | null;
  firstSearchPos: MindmapSearchPosition | null;
}

/**
 * Converts the d3 layout into React Flow nodes/edges, PNG capture anchors,
 * companion focus placement and search/focus targets. Also appends the
 * companion focus node and pin nodes, in the same order as before the split.
 */
export function buildMindmapGraph({
  root,
  pinTags,
  layoutDir,
  selectedId,
  searchLower,
  focusTargetCardId,
  stepMode,
  focusPose,
  isThinking,
  expandedPinId,
  onSelect,
  onAddChild,
  onToggleCollapse,
  onTogglePin,
  onExpandedPinChange,
  onSpeak,
  onDeletePin,
  onOpenDrawer,
  precomputedLayout,
}: MindmapGraphInput): MindmapGraph {
  const rfNodes: Node[] = [];
  const rfEdges: Edge[] = [];
  const capNodes: MindmapCaptureNode[] = [];
  let lastNodePos: MindmapNodePosition | null = null;
  let targetPos: MindmapNodePosition | null = null;
  let searchHitPos: MindmapSearchPosition | null = null;

  for (const {
    node: dataNode,
    x,
    y,
    isRoot,
    side,
    parentPos,
    parentId,
    sourceHandle,
  } of precomputedLayout ?? layoutMindmap(root, layoutDir)) {
    const isFocused = focusTargetCardId === dataNode.id;
    const isSearchMatch =
      Boolean(searchLower) &&
      (dataNode.text.toLowerCase().includes(searchLower) ||
        (dataNode.note ?? '').toLowerCase().includes(searchLower));
    lastNodePos = { id: dataNode.id, x, y, side };
    if (isFocused) targetPos = { id: dataNode.id, x, y, side };
    if (isSearchMatch && !searchHitPos) searchHitPos = { id: dataNode.id, x, y };

    capNodes.push({
      node: dataNode,
      x,
      y,
      parentX: parentPos?.x,
      parentY: parentPos?.y,
    });

    rfNodes.push({
      id: dataNode.id,
      type: 'mmNode',
      position: { x, y },
      data: {
        node: dataNode,
        isRoot,
        selected: dataNode.id === selectedId,
        isFocused,
        isSearchMatch,
        layoutDir,
        side,
        onSelect,
        onAddChild,
        onToggleCollapse,
      } satisfies MmNodeData,
    });
    if (parentId) {
      rfEdges.push({
        id: `mme-${parentId}-${dataNode.id}`,
        source: parentId,
        sourceHandle: sourceHandle ?? 'out',
        target: dataNode.id,
        targetHandle: 'in',
        type: 'default',
        style: { stroke: MINDMAP_EDGE_COLOR, strokeWidth: 2 },
      });
    }
  }

  const isExplainingActive = stepMode;
  const chosenFocus: MindmapNodePosition | null = targetPos ?? lastNodePos;
  if (isExplainingActive && chosenFocus) {
    const isLeftBranch = chosenFocus.side === 'left';
    rfNodes.push({
      id: '__mm-companion-focus__',
      type: 'companionFocus',
      // Whale only (no bubble): sit just outside the focused card. The shared
      // bottom NarrationDock owns the speaking text.
      position: {
        x: isLeftBranch ? chosenFocus.x - 94 : chosenFocus.x + 340,
        y: chosenFocus.y - 10,
      },
      draggable: false,
      selectable: false,
      zIndex: 90,
      data: {
        pose: focusPose,
        isThinking,
        bubble: null,
        stepMode,
        bubbleSide: isLeftBranch ? 'left' : 'right',
        onOpenDrawer: () => onOpenDrawer(true),
      },
    });
  }

  for (const pin of pinTags ?? []) {
    rfNodes.push({
      id: `pin-node-${pin.id}`,
      type: 'pinTag',
      position: { x: pin.x, y: pin.y },
      zIndex: expandedPinId === pin.id ? 80 : 35,
      data: {
        pin,
        expanded: expandedPinId === pin.id,
        onToggleExpand: onTogglePin,
        onSpeak: (text: string) => void onSpeak(text),
        onDelete: (id: string) => {
          if (expandedPinId === id) onExpandedPinChange(null);
          onDeletePin(id);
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
}
