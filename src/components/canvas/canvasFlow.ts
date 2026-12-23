import { createElement } from 'react';
import type { Edge, Node } from '@xyflow/react';
import { InlineMath } from '@/components/MathMarkdown';
import type { PinTagNodeData } from '@/components/PinTagNode';
import { pickBestEdgeHandles } from '@/utils/canvasLayout';
import { deriveCommittedCardStepBadges } from '@/utils/stepBadge';
import type {
  AskUserRequest,
  CanvasCard,
  CanvasDocument,
  CompanionPose,
} from '@/types/models';
import { CANVAS_FLOW_COLORS } from '@/theme/palette';
import type { MathBoardSpec } from '@/types/mathboard';
import type { CompanionFocusFlowNode, StudyFlowNode } from './types';

export const COMPANION_FOCUS_NODE_ID = '__companion-focus__';

export interface BuildCanvasNodesParams {
  doc: Pick<CanvasDocument, 'cards' | 'steps' | 'pinTags' | 'paperTheme'>;
  selectedCardId: string | null;
  activeFocusCard: CanvasCard | null;
  searchMatches: Set<string>;
  stepMode: boolean;
  isRunning: boolean;
  handoverActive: boolean;
  pendingQuestion: AskUserRequest | null;
  focusPose: CompanionPose;
  isThinking: boolean;
  focusBubble: string | null;
  expandedPinId: string | null;
  setSelectedCardId: (id: string | null) => void;
  setEditingCardId: (id: string | null) => void;
  toggleCardDigestion: (id: string) => void;
  handleOpenSubView: (kind: CanvasCard['kind']) => void;
  handleTogglePin: (pinId: string) => void;
  speakText: (text: string) => Promise<boolean>;
  convertPinToNoteCard: (pinId: string) => void;
  deletePinTag: (pinId: string) => void;
  setExpandedPinId: (id: string | null) => void;
  setChatDrawerOpen: (open: boolean) => void;
  onResizeCard: (id: string, width: number, height: number) => void;
  mathFiles: Record<string, MathBoardSpec>;
  freshCardIds: ReadonlySet<string>;
}

/**
 * Translate the persisted canvas document + transient UI state into React Flow
 * nodes: one study card per CanvasCard, one pin per PinTag, and an optional
 * companion speech-bubble node attached to the focus card while explaining.
 */
export function buildCanvasNodes(params: BuildCanvasNodesParams): Node[] {
  const {
    doc,
    selectedCardId,
    activeFocusCard,
    searchMatches,
    stepMode,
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
    onResizeCard,
    mathFiles,
    freshCardIds,
  } = params;
  const committedStepBadges = deriveCommittedCardStepBadges(doc.steps);

  const cardNodes: StudyFlowNode[] = doc.cards.map((card) => ({
    id: card.id,
    type: 'studyCard',
    position: { x: card.x, y: card.y },
    selected: card.id === selectedCardId,
    data: {
      card,
      isSelected: card.id === selectedCardId,
      isFocused: activeFocusCard?.id === card.id,
      isSearchMatch: searchMatches.has(card.id),
      stepMode,
      stepBadge: committedStepBadges[card.id] ?? null,
      paperTheme: doc.paperTheme,
      isFresh: freshCardIds.has(card.id),
      onSelect: setSelectedCardId,
      onEdit: setEditingCardId,
      onToggleDigestion: toggleCardDigestion,
      onOpenSubView: handleOpenSubView,
      onResizeCard,
      mathFiles,
    },
  }));

  const pinNodes: Node<PinTagNodeData>[] = (doc.pinTags ?? []).map((pin) => ({
    id: `pin-node-${pin.id}`,
    type: 'pinTag',
    position: { x: pin.x, y: pin.y },
    zIndex: expandedPinId === pin.id ? 80 : 35,
    data: {
      pin,
      expanded: expandedPinId === pin.id,
      onToggleExpand: handleTogglePin,
      onSpeak: (text) => void speakText(text),
      onConvert: convertPinToNoteCard,
      onDelete: (id) => {
        if (expandedPinId === id) setExpandedPinId(null);
        deletePinTag(id);
      },
    },
  }));

  const isExplainingActive = stepMode;

  const companionNodes: CompanionFocusFlowNode[] =
    isExplainingActive && activeFocusCard
      ? [
          {
            id: COMPANION_FOCUS_NODE_ID,
            type: 'companionFocus',
            position: {
              x: activeFocusCard.x + activeFocusCard.width + 20,
              y: activeFocusCard.y + 8,
            },
            draggable: false,
            selectable: false,
            zIndex: 90,
            data: {
              pose: focusPose,
              isThinking,
              bubble: focusBubble,
              stepMode,
              onOpenDrawer: () => setChatDrawerOpen(true),
            },
          },
        ]
      : [];

  return [...cardNodes, ...pinNodes, ...companionNodes];
}

/**
 * Derive React Flow edges from the persisted canvas edges. Handles are chosen
 * dynamically from the current card geometry; highlight/selection drive the
 * animated flag and stroke style.
 */
export function buildCanvasEdges(
  doc: Pick<CanvasDocument, 'cards' | 'edges' | 'paperTheme'>,
  selectedEdgeId: string | null,
  freshEdgeIds: ReadonlySet<string> = new Set(),
): Edge[] {
  const byId = new Map(doc.cards.map((c) => [c.id, c]));
  return doc.edges.map((e) => {
    const srcCard = byId.get(e.source);
    const tgtCard = byId.get(e.target);
    const handles = srcCard && tgtCard ? pickBestEdgeHandles(srcCard, tgtCard) : undefined;
    const isSel = e.id === selectedEdgeId;
    return {
      id: e.id,
      source: e.source,
      target: e.target,
      sourceHandle: handles?.sourceHandle,
      targetHandle: handles?.targetHandle,
      type: 'smoothstep',
      className: freshEdgeIds.has(e.id) ? 'jj-new-edge' : undefined,
      pathOptions: { borderRadius: 20 },
      // Edge labels are model-authored mathematics (e.g. 换列求 $D_j$).
      // React Flow accepts a node for its edge text; never print raw LaTeX.
      label: e.label ? createElement(InlineMath, { text: e.label }) : undefined,
      animated: e.animated || e.highlighted || isSel,
      style: {
        stroke: isSel
          ? CANVAS_FLOW_COLORS.edgeSelected
          : e.highlighted
            ? CANVAS_FLOW_COLORS.edgeHighlighted
            : CANVAS_FLOW_COLORS.edgeDefault,
        strokeWidth: isSel ? 3 : e.highlighted ? 2.5 : 1.75,
      },
      labelStyle: {
        fill:
          doc.paperTheme === 'light' ? CANVAS_FLOW_COLORS.labelLight : CANVAS_FLOW_COLORS.labelDark,
        fontSize: 11,
        fontWeight: 500,
      },
      labelBgPadding: [8, 4] as [number, number],
      labelBgBorderRadius: 999,
      labelBgStyle: {
        fill:
          doc.paperTheme === 'light'
            ? CANVAS_FLOW_COLORS.labelBgLight
            : CANVAS_FLOW_COLORS.labelBgDark,
        fillOpacity: 0.92,
      },
    };
  });
}
