import type { MindmapNode } from '@/types/models';
export {
  findMindmapNode as findNode,
  findMindmapParentId as findParentId,
  updateMindmapNode as updateNodeInTree,
} from '@/utils/mindmapTree';

export function setCollapseAll(root: MindmapNode, collapsed: boolean, isRoot = true): MindmapNode {
  return {
    ...root,
    collapsed: isRoot ? false : collapsed,
    children: root.children.map((c) => setCollapseAll(c, collapsed, false)),
  };
}
