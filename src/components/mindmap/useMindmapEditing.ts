import { useCallback, useEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAcademyStore } from '@/store/useAcademyStore';
import type { MindmapNode } from '@/types/models';
import { findNode, findParentId, updateNodeInTree } from './treeOperations';

export interface MindmapEditing {
  selectedId: string | null;
  setSelectedId: (id: string | null) => void;
  selectedNode: MindmapNode | null;
  handleAddChild: (parentId: string) => void;
  handleAddSibling: (nodeId: string) => void;
  handleToggleCollapse: (nodeId: string) => void;
}

/**
 * Owns the selected mindmap node (synced with the store selection) and the
 * tree-edit commands used by the canvas, inspector and keyboard shortcuts.
 */
export function useMindmapEditing(root: MindmapNode): MindmapEditing {
  const { mutateDocument,
    addMindmapChild,
    selectedMindmapNodeId,
    setSelectedMindmapNodeId, } = useAcademyStore(
    useShallow((s) => ({ mutateDocument: s.mutateDocument, addMindmapChild: s.addMindmapChild, selectedMindmapNodeId: s.selectedMindmapNodeId, setSelectedMindmapNodeId: s.setSelectedMindmapNodeId })),
  );

  const [selectedId, setSelectedIdState] = useState<string | null>(root.id);
  const setSelectedId = useCallback(
    (id: string | null) => {
      setSelectedIdState(id);
      setSelectedMindmapNodeId(id);
    },
    [setSelectedMindmapNodeId],
  );
  useEffect(() => {
    if (selectedMindmapNodeId && selectedMindmapNodeId !== selectedId) {
      if (findNode(root, selectedMindmapNodeId)) {
        setSelectedIdState(selectedMindmapNodeId);
      }
    }
  }, [selectedMindmapNodeId, selectedId, root]);

  const selectedNode = useMemo(
    () => (selectedId ? findNode(root, selectedId) ?? root : null),
    [root, selectedId],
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
      const parentId = findParentId(root, nodeId);
      if (!parentId) {
        handleAddChild(root.id);
        return;
      }
      handleAddChild(parentId);
    },
    [root, handleAddChild],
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

  return {
    selectedId,
    setSelectedId,
    selectedNode,
    handleAddChild,
    handleAddSibling,
    handleToggleCollapse,
  };
}
