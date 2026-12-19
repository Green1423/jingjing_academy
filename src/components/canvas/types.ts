import type { Node } from '@xyflow/react';
import type { CanvasCard, CompanionPose, PaperTheme } from '@/types/models';
import type { MathBoardSpec } from '@/types/mathboard';

export interface StudyNodeData extends Record<string, unknown> {
  card: CanvasCard;
  isSelected: boolean;
  isFocused: boolean;
  isSearchMatch: boolean;
  stepMode: boolean;
  /** Authoritative S-number projected from committed snapshots, never model input. */
  stepBadge: number | null;
  paperTheme: PaperTheme;
  isFresh: boolean;
  onSelect: (id: string) => void;
  onEdit: (id: string) => void;
  onToggleDigestion: (id: string) => void;
  onOpenSubView: (kind: CanvasCard['kind']) => void;
  onResizeCard: (id: string, width: number, height: number) => void;
  /** Session math files resolved by filename for live readonly canvas references. */
  mathFiles: Record<string, MathBoardSpec>;
}

export interface CompanionFocusNodeData extends Record<string, unknown> {
  pose: CompanionPose;
  isThinking: boolean;
  bubble: string | null;
  stepMode: boolean;
  onOpenDrawer: () => void;
}

export type StudyFlowNode = Node<StudyNodeData>;
export type CompanionFocusFlowNode = Node<CompanionFocusNodeData>;

/** Card kinds that can be inserted directly from the canvas toolbar. */
export type TypedCardKind = 'note' | 'clip' | 'live' | 'text';
