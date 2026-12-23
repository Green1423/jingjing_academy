import { useEffect } from 'react';
import { handleDocumentHistoryShortcut, shouldIgnoreStageShortcut } from '@/utils/stageShortcuts';
import type { MindmapNode } from '@/types/models';
import { findParentId } from './treeOperations';

export interface MindmapShortcutOptions {
  root: MindmapNode;
  selectedNodeId: string | null;
  onAddChild: (parentId: string) => void;
  onAddSibling: (nodeId: string) => void;
  onSelectNode: (id: string) => void;
  onDeleteNode: (nodeId: string) => void;
  onToggleCollapse?: (nodeId: string) => void;
  onFitView?: () => void;
  onCycleLayout?: () => void;
  onToggleMiniMap?: () => void;
  undoDocument: () => void;
  redoDocument: () => void;
}

/**
 * Mindmap keyboard shortcuts: Tab (child), Enter (sibling), Space (collapse),
 * F (fit), L (cycle layout), Delete, Ctrl+Z/Y.
 */
export function useMindmapShortcuts({
  root,
  selectedNodeId,
  onAddChild,
  onAddSibling,
  onSelectNode,
  onDeleteNode,
  onToggleCollapse,
  onFitView,
  onCycleLayout,
  onToggleMiniMap,
  undoDocument,
  redoDocument,
}: MindmapShortcutOptions): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (shouldIgnoreStageShortcut(e)) return;
      if (handleDocumentHistoryShortcut(e, undoDocument, redoDocument)) return;
      const mod = e.ctrlKey || e.metaKey;
      if (!mod && !e.altKey) {
        const lower = e.key.toLowerCase();
        if (lower === 'f' && onFitView) {
          e.preventDefault();
          onFitView();
          return;
        }
        if (lower === 'l' && onCycleLayout) {
          e.preventDefault();
          onCycleLayout();
          return;
        }
        if (lower === 'm' && onToggleMiniMap) {
          e.preventDefault();
          onToggleMiniMap();
          return;
        }
      }
      if (!selectedNodeId || mod || e.altKey || e.shiftKey) return;
      if (e.key === 'Tab') {
        e.preventDefault();
        onAddChild(selectedNodeId);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        onAddSibling(selectedNodeId);
      } else if (e.key === ' ' && onToggleCollapse) {
        e.preventDefault();
        onToggleCollapse(selectedNodeId);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedNodeId !== root.id) {
        e.preventDefault();
        const pid = findParentId(root, selectedNodeId) ?? root.id;
        onDeleteNode(selectedNodeId);
        onSelectNode(pid);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedNodeId, root, onAddChild, onAddSibling, onSelectNode, onDeleteNode, onToggleCollapse, onFitView, onCycleLayout, onToggleMiniMap, undoDocument, redoDocument]);
}
