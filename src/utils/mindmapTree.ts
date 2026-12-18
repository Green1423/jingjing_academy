import type { MindmapNode } from '@/types/models';

/** Read-only mind-map tree traversals shared by sync/store/editor helpers. */

export function findMindmapNode(root: MindmapNode, id: string): MindmapNode | null {
  if (root.id === id) return root;
  for (const child of root.children) {
    const found = findMindmapNode(child, id);
    if (found) return found;
  }
  return null;
}

/** Return the direct parent's id, or null for the root / unknown target. */
export function findMindmapParentId(root: MindmapNode, targetId: string): string | null {
  for (const child of root.children) {
    if (child.id === targetId) return root.id;
    const nested = findMindmapParentId(child, targetId);
    if (nested) return nested;
  }
  return null;
}

/** Membership test used before detaching or preventing moves into descendants. */
export function containsMindmapNode(node: MindmapNode, id: string): boolean {
  if (node.id === id) return true;
  return node.children.some((child) => containsMindmapNode(child, id));
}
