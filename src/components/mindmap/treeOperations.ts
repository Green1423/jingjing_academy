import type { MindmapNode } from '@/types/models';
export { findMindmapNode as findNode, findMindmapParentId as findParentId } from '@/utils/mindmapTree';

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
