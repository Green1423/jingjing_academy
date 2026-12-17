import { useCallback, useMemo } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { AskUserRequest, CompanionPose, MindmapNode, PinTag } from '@/types/models';
import { buildMindmapGraph, type MindmapGraph } from './mindmapGraph';
import { layoutMindmap } from './mindmapLayout';
import type { MindmapLayoutDir } from './types';

export interface UseMindmapGraphOptions {
  root: MindmapNode;
  pinTags: PinTag[] | undefined;
  layoutDir: MindmapLayoutDir;
  selectedId: string | null;
  searchQuery: string;
  focusTargetCardId: string | null;
  stepMode: boolean;
  isRunning: boolean;
  handoverActive: boolean;
  pendingQuestion: AskUserRequest | null;
  focusPose: CompanionPose;
  isThinking: boolean;
  focusBubble: string | null;
  expandedPinId: string | null;
  setExpandedPinId: Dispatch<SetStateAction<string | null>>;
  onSelect: (id: string) => void;
  onAddChild: (parentId: string) => void;
  onToggleCollapse: (nodeId: string) => void;
  speakText: (text: string) => void;
  deletePinTag: (pinId: string) => void;
  setChatDrawerOpen: (open: boolean) => void;
}

/**
 * Memoizes the React Flow graph. The dependency list intentionally mirrors the
 * pre-split useMemo so search/focus recentering is triggered at the same times.
 */
export function useMindmapGraph({
  root,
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
  onSelect,
  onAddChild,
  onToggleCollapse,
  speakText,
  deletePinTag,
  setChatDrawerOpen,
}: UseMindmapGraphOptions): MindmapGraph {
  const handleTogglePin = useCallback((pinId: string) => {
    setExpandedPinId((cur) => (cur === pinId ? null : pinId));
  }, []);

  const searchLower = searchQuery.trim().toLowerCase();
  // D3 layout only depends on the tree and direction, not selection/search/
  // narration state. Keep it stable so typing or focusing a node is cheap.
  const precomputedLayout = useMemo(
    () => layoutMindmap(root, layoutDir),
    [root, layoutDir],
  );

  return useMemo(
    () =>
      buildMindmapGraph({
        root,
        pinTags,
        layoutDir,
        precomputedLayout,
        selectedId,
        searchLower,
        focusTargetCardId,
        stepMode,
        isRunning,
        handoverActive,
        pendingQuestion,
        focusPose,
        isThinking,
        focusBubble,
        expandedPinId,
        onSelect,
        onAddChild,
        onToggleCollapse,
        onTogglePin: handleTogglePin,
        onExpandedPinChange: setExpandedPinId,
        onSpeak: speakText,
        onDeletePin: deletePinTag,
        onOpenDrawer: setChatDrawerOpen,
      }),
    [
      root,
      pinTags,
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
      precomputedLayout,
      searchLower,
      onAddChild,
      onToggleCollapse,
      handleTogglePin,
      speakText,
      deletePinTag,
      setChatDrawerOpen,
    ],
  );
}
