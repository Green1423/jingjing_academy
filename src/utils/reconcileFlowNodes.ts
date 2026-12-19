import type { Node } from '@xyflow/react';

/**
 * Merge freshly derived document nodes with React Flow's runtime node state.
 *
 * `applyNodeChanges` records measured dimensions and interaction fields on the
 * node objects. Replacing the whole array with newly derived nodes erases them,
 * so React Flow hides the still-mounted node (`visibility: hidden`) and its
 * ResizeObserver need not fire again when the DOM size has not changed.
 *
 * Document data always comes from `derivedNodes`. Only runtime fields that the
 * document builder does not own are retained from the previous node.
 */
export function reconcileFlowNodes(
  previous: Node[],
  derivedNodes: Node[],
  draggingNodeId: string | null = null,
): Node[] {
  if (previous.length === 0) return derivedNodes;
  const previousById = new Map(previous.map((node) => [node.id, node]));
  return derivedNodes.map((node) => {
    const old = previousById.get(node.id);
    if (!old) return node;
    const merged: Node = { ...node };
    if (old.measured) merged.measured = old.measured;
    if (old.width !== undefined && node.width === undefined) merged.width = old.width;
    if (old.height !== undefined && node.height === undefined) merged.height = old.height;
    if (old.dragging) merged.dragging = old.dragging;
    if (old.resizing) merged.resizing = old.resizing;
    if (old.selected !== undefined && node.selected === undefined) merged.selected = old.selected;
    if (old.position && draggingNodeId === node.id) merged.position = old.position;
    return merged;
  });
}
