import type { MindmapDoc, MindmapNode, StepSnapshot } from '@/types/models';

interface NodeInfo {
  node: MindmapNode;
  parentId: string | null;
  indexInParent: number;
}

function collectNodes(root: MindmapNode): Map<string, NodeInfo> {
  const out = new Map<string, NodeInfo>();
  const walk = (node: MindmapNode, parentId: string | null, indexInParent: number) => {
    out.set(node.id, { node, parentId, indexInParent });
    node.children.forEach((child, index) => walk(child, node.id, index));
  };
  walk(root, null, 0);
  return out;
}

function findNode(root: MindmapNode, id: string): MindmapNode | null {
  if (root.id === id) return root;
  for (const child of root.children) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

function containsNode(node: MindmapNode, id: string): boolean {
  if (node.id === id) return true;
  return node.children.some((child) => containsNode(child, id));
}

function detachNode(root: MindmapNode, id: string): MindmapNode | null {
  const index = root.children.findIndex((child) => child.id === id);
  if (index >= 0) {
    const [removed] = root.children.splice(index, 1);
    return removed ?? null;
  }
  for (const child of root.children) {
    const removed = detachNode(child, id);
    if (removed) return removed;
  }
  return null;
}

/**
 * Existing-node edits are content edits, not historical snapshots: apply them
 * to every Step that contains the node so stepping back/forward never restores
 * stale text, stale parenthood or a deleted node. Brand-new nodes belong to
 * the active Step only (the active snapshot is refreshed to the current tree).
 */
export function syncMindmapEditToSteps(
  before: MindmapDoc,
  after: MindmapDoc,
  steps: StepSnapshot[],
  activeStepIndex: number,
): StepSnapshot[] {
  const beforeMap = collectNodes(before.root);
  const afterMap = collectNodes(after.root);
  return steps.map((step) => {
    const snapshot = structuredClone(step);
    if (snapshot.mindmap?.root) {
      const root = snapshot.mindmap.root;
      for (const id of beforeMap.keys()) {
        if (!afterMap.has(id)) detachNode(root, id);
      }
      const focusedId = snapshot.focus?.targetCardId ?? null;
      if (focusedId && !afterMap.has(focusedId) && !findNode(root, focusedId)) {
        snapshot.focus.targetCardId = null;
      }
      for (const [id, afterInfo] of afterMap) {
        const beforeInfo = beforeMap.get(id);
        const target = findNode(root, id);
        if (!beforeInfo || !target) continue;
        for (const field of ['text', 'note', 'mastery', 'collapsed', 'imageUrl'] as const) {
          if ((beforeInfo.node[field] ?? null) !== (afterInfo.node[field] ?? null)) {
            (target as unknown as Record<string, unknown>)[field] = afterInfo.node[field];
          }
        }
      }
      for (const [id, afterInfo] of afterMap) {
        const beforeInfo = beforeMap.get(id);
        if (!beforeInfo || beforeInfo.parentId === afterInfo.parentId) continue;
        if (!afterInfo.parentId) continue;
        const target = findNode(root, id);
        if (!target) continue;
        if (afterInfo.parentId === id || containsNode(target, afterInfo.parentId)) continue;
        if (!findNode(root, afterInfo.parentId)) continue;
        const moved = detachNode(root, id);
        if (!moved) continue;
        const parent = findNode(root, afterInfo.parentId);
        if (!parent) continue;
        const insertAt = Math.min(afterInfo.indexInParent, parent.children.length);
        parent.children.splice(insertAt, 0, moved);
      }
    }
    if (step.stepIndex === activeStepIndex) {
      snapshot.mindmap = structuredClone(after);
    }
    return snapshot;
  });
}
