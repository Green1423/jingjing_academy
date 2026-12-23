import type { MindmapNode } from '@/types/models';

/** Immutable tree operations shared by the editor, store and Step sync. */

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

/** Preserve every unrelated branch, including when the target disappeared before an edit. */
export function updateMindmapNode(
  root: MindmapNode,
  id: string,
  edit: (node: MindmapNode) => MindmapNode,
): MindmapNode {
  if (root.id === id) return edit(root);
  for (let i = 0; i < root.children.length; i++) {
    const child = root.children[i];
    const next = updateMindmapNode(child, id, edit);
    if (child === next) continue;
    const children = root.children.slice();
    children[i] = next;
    return { ...root, children };
  }
  return root;
}

export function appendMindmapChild(root: MindmapNode, parentId: string, child: MindmapNode): MindmapNode {
  return updateMindmapNode(root, parentId, parent => ({
    ...parent, collapsed: false, children: [...parent.children, child],
  }));
}

export function detachMindmapChild(root: MindmapNode, id: string, parentId = findMindmapParentId(root, id)): MindmapNode {
  if (parentId === null) return root;
  return updateMindmapNode(root, parentId, parent => ({
    ...parent, children: parent.children.filter(child => child.id !== id),
  }));
}
