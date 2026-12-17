import { useEffect } from 'react';
import type { MindmapNode } from '@/types/models';
import { findParentId } from './treeOperations';

export interface MindmapShortcutOptions {
  root: MindmapNode;
  selectedNodeId: string | null;
  onAddChild: (parentId: string) => void;
  onAddSibling: (nodeId: string) => void;
  onSelectNode: (id: string) => void;
  onDeleteNode: (nodeId: string) => void;
  undoDocument: () => void;
  redoDocument: () => void;
}

/**
 * Mindmap keyboard shortcuts: Tab (child), Enter (sibling), Delete, Ctrl+Z/Y.
 * The dependency list mirrors the pre-split effect so listener re-registration
 * timing stays unchanged.
 */
export function useMindmapShortcuts({
  root,
  selectedNodeId,
  onAddChild,
  onAddSibling,
  onSelectNode,
  onDeleteNode,
  undoDocument,
  redoDocument,
}: MindmapShortcutOptions): void {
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
      if (!selectedNodeId) return;
      if (e.key === 'Tab') {
        e.preventDefault();
        onAddChild(selectedNodeId);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        onAddSibling(selectedNodeId);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedNodeId !== root.id) {
        e.preventDefault();
        const pid = findParentId(root, selectedNodeId) ?? root.id;
        onDeleteNode(selectedNodeId);
        onSelectNode(pid);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedNodeId, root, onAddChild, onAddSibling, onDeleteNode, undoDocument, redoDocument]);
}
