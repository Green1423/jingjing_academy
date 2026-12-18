import { useCallback, useEffect, useRef, useState } from 'react';
import {
  applyNodeChanges,
  type Node,
  type OnNodeDrag,
  type OnNodesChange,
} from '@xyflow/react';
import type { AcademyStore } from '@/store/types';

/**
 * Controlled React Flow node state: local 60fps changes for dragging while
 * keeping the last dragged position across derived-node refreshes, then
 * persisting the final position into the document on drag stop.
 */
export function useCanvasFlowNodes(
  derivedNodes: Node[],
  mutateDocument: AcademyStore['mutateDocument'],
  onUserMove?: () => void,
) {
  const draggingNodeIdRef = useRef<string | null>(null);

  // Controlled ReactFlow node state with onNodesChange for 60fps 1:1 touch & mouse dragging!
  const [rfNodes, setRfNodes] = useState<Node[]>(derivedNodes);
  useEffect(() => {
    setRfNodes((prev) => {
      const draggingId = draggingNodeIdRef.current;
      if (!draggingId) return derivedNodes;
      const prevDrag = prev.find((n) => n.id === draggingId);
      if (!prevDrag) return derivedNodes;
      return derivedNodes.map((n) =>
        n.id === draggingId ? { ...n, position: prevDrag.position } : n,
      );
    });
  }, [derivedNodes]);

  const onNodesChange: OnNodesChange = useCallback((changes) => {
    setRfNodes((nds) => applyNodeChanges(changes, nds));
  }, []);

  const onNodeDragStart: OnNodeDrag = useCallback((_evt, node) => {
    onUserMove?.();
    draggingNodeIdRef.current = node.id;
  }, [onUserMove]);

  const onNodeDragStop: OnNodeDrag = useCallback(
    (_evt, node) => {
      onUserMove?.();
      draggingNodeIdRef.current = null;
      if (node.type === 'pinTag') {
        const pinId = node.id.replace(/^pin-node-/, '');
        mutateDocument((d) => ({
          ...d,
          pinTags: (d.pinTags ?? []).map((p) =>
            p.id === pinId
              ? { ...p, x: Math.round(node.position.x), y: Math.round(node.position.y) }
              : p,
          ),
        }));
        return;
      }

      mutateDocument((d) => ({
        ...d,
        cards: d.cards.map((c) =>
          c.id === node.id
            ? { ...c, x: Math.round(node.position.x), y: Math.round(node.position.y) }
            : c,
        ),
      }));
    },
    [mutateDocument, onUserMove],
  );

  return { rfNodes, onNodesChange, onNodeDragStart, onNodeDragStop };
}
