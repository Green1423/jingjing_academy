import type { CompanionPose, MindmapNode } from '@/types/models';

export type MindmapLayoutDir = 'right' | 'both' | 'down';

export type MindmapSide = 'left' | 'right' | 'down' | 'root';

export interface MindmapPoint {
  x: number;
  y: number;
}

export interface MindmapNodePosition extends MindmapPoint {
  id: string;
  side: MindmapSide;
}

export interface MindmapSearchPosition extends MindmapPoint {
  id: string;
}

export interface MmNodeData extends Record<string, unknown> {
  node: MindmapNode;
  isRoot: boolean;
  selected: boolean;
  isFocused: boolean;
  isSearchMatch: boolean;
  layoutDir: MindmapLayoutDir;
  side: MindmapSide;
  onSelect: (id: string) => void;
  onAddChild: (parentId: string) => void;
  onToggleCollapse: (nodeId: string) => void;
}

export interface CompanionFocusNodeData extends Record<string, unknown> {
  pose: CompanionPose;
  isThinking: boolean;
  bubble: string | null;
  stepMode: boolean;
  bubbleSide?: 'left' | 'right';
  onOpenDrawer: () => void;
}
