import type { MindmapNode } from '@/types/models';

export function updateNodeInTree(
  root: MindmapNode,
  id: string,
  fn: (n: MindmapNode) => MindmapNode,
): MindmapNode {
  if (root.id === id) return fn(root);
  return {
    ...root,
    children: root.children.map((c) => updateNodeInTree(c, id, fn)),
  };
}

export function setCollapseAll(root: MindmapNode, collapsed: boolean, isRoot = true): MindmapNode {
  return {
    ...root,
    collapsed: isRoot ? false : collapsed,
    children: root.children.map((c) => setCollapseAll(c, collapsed, false)),
  };
}

export function findNode(root: MindmapNode, id: string): MindmapNode | null {
  if (root.id === id) return root;
  for (const c of root.children) {
    const found = findNode(c, id);
    if (found) return found;
  }
  return null;
}

export function findParentId(root: MindmapNode, targetId: string): string | null {
  for (const c of root.children) {
    if (c.id === targetId) return root.id;
    const nested = findParentId(c, targetId);
    if (nested) return nested;
  }
  return null;
}
