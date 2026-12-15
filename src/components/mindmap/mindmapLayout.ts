import { hierarchy, tree, type HierarchyPointNode } from 'd3-hierarchy';
import type { MindmapNode } from '@/types/models';
import type { MindmapLayoutDir, MindmapSide } from './types';

export function estimateMindmapNodeHeight(node: MindmapNode): number {
  const countWrapped = (raw: string | null | undefined, charsPerLine: number): number => {
    if (!raw) return 0;
    return raw
      .replace(/\r/g, '')
      .split('\n')
      .reduce((sum, seg) => sum + Math.max(1, Math.ceil(seg.trim().length / charsPerLine)), 0);
  };
  const titleLines = Math.max(1, countWrapped(node.text, 14));
  const noteLines = countWrapped(node.note, 19);
  const hasMath = /\$/.test(node.text) || /\$/.test(node.note ?? '');
  return 32 + titleLines * 22 + (noteLines > 0 ? 8 + noteLines * 20 : 0) + (hasMath ? 16 : 0);
}

export function resolveMindmapHorizontalTreeSpacing(
  laid: HierarchyPointNode<MindmapNode>,
  skipRoot: boolean,
) {
  const byDepth = new Map<number, HierarchyPointNode<MindmapNode>[]>();
  let maxDepth = 0;
  laid.each((d) => {
    if (skipRoot && d.depth === 0) return;
    maxDepth = Math.max(maxDepth, d.depth);
    const list = byDepth.get(d.depth) ?? [];
    list.push(d);
    byDepth.set(d.depth, list);
  });

  const enforceColumn = (col: HierarchyPointNode<MindmapNode>[]) => {
    col.sort((a, b) => a.x - b.x);
    for (let i = 1; i < col.length; i++) {
      const prev = col[i - 1];
      const cur = col[i];
      const sameParent = prev.parent === cur.parent;
      const gap = sameParent ? 46 : 68;
      const needed = Math.max(136, estimateMindmapNodeHeight(prev.data) + gap);
      if (cur.x < prev.x + needed) {
        cur.x = prev.x + needed;
      }
    }
  };

  // Bottom-up pass: space deeper sibling columns first, then re-center parents & re-space
  for (let depth = maxDepth; depth >= (skipRoot ? 1 : 0); depth--) {
    const col = byDepth.get(depth);
    if (!col || col.length === 0) continue;
    for (const node of col) {
      if (node.children && node.children.length > 0) {
        const first = node.children[0];
        const last = node.children[node.children.length - 1];
        node.x = (first.x + last.x) / 2;
      }
    }
    enforceColumn(col);
  }

  // Center the side vertically around y = 0 so left & right branches balance around the core root
  if (skipRoot) {
    let minY = Infinity;
    let maxY = -Infinity;
    laid.each((d) => {
      if (d.depth === 0) return;
      minY = Math.min(minY, d.x);
      maxY = Math.max(maxY, d.x + estimateMindmapNodeHeight(d.data));
    });
    if (Number.isFinite(minY) && Number.isFinite(maxY)) {
      const shift = (minY + maxY) / 2;
      laid.each((d) => {
        if (d.depth > 0) d.x -= shift;
      });
    }
  }
}

export interface MindmapNodePlacement {
  node: MindmapNode;
  x: number;
  y: number;
  isRoot: boolean;
  side: MindmapSide;
  parentPos?: { x: number; y: number };
  parentId?: string;
  sourceHandle?: string;
}

/**
 * Three d3-hierarchy layouts:
 * - both: balanced left/right trees sharing the central root (even children right, odd left)
 * - right: horizontal tree
 * - down: vertical tree
 */
export function layoutMindmap(root: MindmapNode, layoutDir: MindmapLayoutDir): MindmapNodePlacement[] {
  const placements: MindmapNodePlacement[] = [];

  const pushNode = (
    dataNode: MindmapNode,
    pos: { x: number; y: number },
    isRoot: boolean,
    side: MindmapSide,
    parentPos?: { x: number; y: number },
    parentId?: string,
    sourceHandle?: string,
  ) => {
    placements.push({
      node: dataNode,
      x: pos.x,
      y: pos.y,
      isRoot,
      side,
      parentPos,
      parentId,
      sourceHandle,
    });
  };

  if (layoutDir === 'both') {
    // Balanced Left + Right radial mindmap around central root (0, 0)
    const rootH = estimateMindmapNodeHeight(root);
    pushNode(root, { x: 0, y: -rootH / 2 }, true, 'root');
    if (!root.collapsed) {
      const rightChildren = root.children.filter((_, i) => i % 2 === 0);
      const leftChildren = root.children.filter((_, i) => i % 2 === 1);

      const layoutSide = (branchChildren: MindmapNode[], dir: 'left' | 'right') => {
        if (branchChildren.length === 0) return;
        const virtualRoot: MindmapNode = { ...root, children: branchChildren };
        const h = hierarchy(virtualRoot, (d) => (d.collapsed ? [] : d.children));
        const laid = tree<MindmapNode>()
          .nodeSize([196, 430])
          .separation((a, b) => (a.parent === b.parent ? 1.25 : 1.65))(h);
        resolveMindmapHorizontalTreeSpacing(laid, true);
        laid.each((d) => {
          if (d.depth === 0) return;
          const pos = { x: dir === 'right' ? d.y : -d.y, y: d.x };
          const parentPos =
            d.parent && d.parent.depth > 0
              ? { x: dir === 'right' ? d.parent.y : -d.parent.y, y: d.parent.x }
              : { x: 0, y: -rootH / 2 };
          const parentId = d.parent ? d.parent.data.id : root.id;
          pushNode(
            d.data,
            pos,
            false,
            dir,
            parentPos,
            parentId,
            d.depth === 1 ? (dir === 'right' ? 'out-right' : 'out-left') : 'out',
          );
        });
      };

      layoutSide(rightChildren, 'right');
      layoutSide(leftChildren, 'left');
    }
  } else {
    const h = hierarchy(root, (d) => (d.collapsed ? [] : d.children));
    const layout =
      layoutDir === 'down'
        ? tree<MindmapNode>()
            .nodeSize([380, 240])
            .separation((a, b) => (a.parent === b.parent ? 1.15 : 1.4))
        : tree<MindmapNode>()
            .nodeSize([196, 430])
            .separation((a, b) => (a.parent === b.parent ? 1.25 : 1.65));
    const laid = layout(h);
    if (layoutDir !== 'down') {
      resolveMindmapHorizontalTreeSpacing(laid, false);
    }
    laid.each((d) => {
      const pos = layoutDir === 'down' ? { x: d.x, y: d.y } : { x: d.y, y: d.x };
      const parentPos = d.parent
        ? layoutDir === 'down'
          ? { x: d.parent.x, y: d.parent.y }
          : { x: d.parent.y, y: d.parent.x }
        : undefined;
      pushNode(
        d.data,
        pos,
        d.depth === 0,
        layoutDir === 'down' ? 'down' : 'right',
        parentPos,
        d.parent?.data.id,
      );
    });
  }

  return placements;
}
