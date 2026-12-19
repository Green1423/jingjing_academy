import type { CanvasCard, CanvasEdge } from '@/types/models';

const MAX_SHELF_COLS = 3;
const START_X = 80;
const START_Y = 80;
const GAP_X = 110;
const GAP_Y = 92;
const MIN_CARD_WIDTH = 260;

function weightedLineLength(line: string): number {
  let len = 0;
  for (const ch of line) {
    const code = ch.charCodeAt(0);
    len += code > 0x2e80 ? 1.8 : 1.0;
  }
  return len;
}

/**
 * Fresh estimate for auto-height cards. `height` on a non-manual card is only
 * a cached layout result (possibly from an earlier, longer draft), so it must
 * never be used as a lower bound: doing that kept stale huge gaps forever.
 * Explicit learner resizes set `manualHeight` and are preserved.
 */
export function estimateCardHeight(card: CanvasCard): number {
  if (card.manualHeight && Number.isFinite(card.height) && card.height > 0) {
    return Math.max(120, card.height);
  }
  if (card.kind === 'image') {
    return Math.max(160, card.height > 0 && card.height < 900 ? card.height : 260);
  }

  const width = Math.max(MIN_CARD_WIDTH, card.width || 390);
  const charsPerLine = Math.max(18, (width - 48) / 13);
  let height = card.kind === 'text' ? 32 : 115; // header + title + padding

  // Diagram fences can be huge JSON/Mermaid payloads; their rendered graphic
  // has a bounded height rather than one text line per JSON token.
  const md = (card.markdown ?? '').replace(
    /```([^\n`]*)\n([\s\S]*?)```/g,
    (_match, info: string, body: string) => {
      const language = info.trim().split(/\s+/)[0].toLowerCase();
      if (language === 'chart' || language === 'echarts') {
        height += 360;
        return '\n';
      }
      if (language === 'flowchart' || language === 'mermaid') {
        height += Math.min(560, 120 + body.split('\n').length * 34);
        return '\n';
      }
      if (language === 'mathboard') {
        height += 300;
        return '\n';
      }
      height += Math.max(88, Math.min(480, body.split('\n').length * 20 + 40));
      return '\n';
    },
  );

  const blocks = md.split(/(\$\$[\s\S]+?\$\$)/g);
  for (const blk of blocks) {
    if (blk.startsWith('$$') && blk.endsWith('$$')) {
      height += 96;
      continue;
    }
    const lines = blk.split('\n');
    let i = 0;
    while (i < lines.length) {
      const line = lines[i].trimEnd();
      if (!line.trim()) {
        i += 1;
        continue;
      }
      if (
        line.includes('|') &&
        i + 1 < lines.length &&
        /^\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1].trim())
      ) {
        let rows = 1;
        i += 2;
        while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim().length > 1) {
          rows += 1;
          i += 1;
        }
        height += rows * 34 + 24;
        continue;
      }
      const clean = line
        .replace(/\$\$[\s\S]+?\$\$/g, 'MMMMMM')
        .replace(/\$[^$\n]+?\$/g, 'MMMM')
        .replace(/[`*#>-]/g, '');
      const wrapped = Math.max(1, Math.ceil(weightedLineLength(clean) / charsPerLine));
      height += wrapped * 24 + 8;
      i += 1;
    }
  }
  if (card.kind === 'mindmap' || card.kind === 'slide-stage') height += 24;
  return Math.max(160, Math.round(height) + 28);
}

/** Resolved box height used by geometry: DOM measurement > manual resize > fresh estimate. */
export function resolvedCardHeight(
  card: CanvasCard,
  measuredHeights?: Record<string, number>,
): number {
  const measured = measuredHeights?.[card.id];
  if (typeof measured === 'number' && Number.isFinite(measured) && measured > 0) {
    return Math.max(120, measured);
  }
  return estimateCardHeight(card);
}

/** Pairwise AABB overlap check with minimum spacing cushion (`padX = 48`, `padY = 44`). */
export function hasCardOverlaps(
  cards: CanvasCard[],
  measuredHeights?: Record<string, number>,
): boolean {
  if (cards.length < 2) return false;
  const padX = 48;
  const padY = 44;
  for (let i = 0; i < cards.length; i += 1) {
    const a = cards[i];
    const aw = a.width || 390;
    const ah = resolvedCardHeight(a, measuredHeights);
    for (let j = i + 1; j < cards.length; j += 1) {
      const b = cards[j];
      const bw = b.width || 390;
      const bh = resolvedCardHeight(b, measuredHeights);
      const xOverlap = a.x < b.x + bw + padX && b.x < a.x + aw + padX;
      const yOverlap = a.y < b.y + bh + padY && b.y < a.y + ah + padY;
      if (xOverlap && yOverlap) return true;
    }
  }
  return false;
}

interface LayoutNode {
  card: CanvasCard;
  order: number;
  rank: number;
  width: number;
  height: number;
  outgoing: number[];
}

/**
 * Topology-aware, deterministic canvas tidy:
 * - derivation edges flow left-to-right by longest-path rank (DAG layers);
 * - cards in one rank are stacked vertically with their real/fresh heights;
 * - no edges use a compact, height-balanced three-column masonry (no row
 *   holes under short cards beside one very tall card);
 * - stale auto heights never leave permanent holes, while explicit learner
 *   width/height resizes are kept verbatim.
 */
export function autoLayoutCards(
  cards: CanvasCard[],
  edges: CanvasEdge[],
  measuredHeights?: Record<string, number>,
): CanvasCard[] {
  if (cards.length === 0) return [];

  const nodes: LayoutNode[] = cards.map((card, order) => ({
    card,
    order,
    rank: 0,
    width: Math.max(MIN_CARD_WIDTH, Math.round(card.width || 390)),
    height: Math.max(120, Math.round(resolvedCardHeight(card, measuredHeights))),
    outgoing: [],
  }));
  const byId = new Map(nodes.map((n) => [n.card.id, n]));
  const indegree = new Map(nodes.map((n) => [n.card.id, 0]));
  let edgeCount = 0;
  for (const edge of edges) {
    if (edge.source === edge.target) continue;
    const source = byId.get(edge.source);
    const target = byId.get(edge.target);
    if (!source || !target || source.outgoing.some((idx) => nodes[idx] === target)) continue;
    source.outgoing.push(target.order);
    indegree.set(target.card.id, (indegree.get(target.card.id) ?? 0) + 1);
    edgeCount += 1;
  }

  let maxRank = 0;
  // Layered (Sugiyama-style) layout data. Cycles are broken by ignoring DFS
  // back-edges for ranking only; those cards still keep their original edges
  // for rendering. This avoids dumping every cycle member into one giant last
  // column and leaves the remaining DAG readable.
  const forwardOutgoing: number[][] = nodes.map(() => []);
  const predecessors: number[][] = nodes.map(() => []);
  if (edgeCount > 0) {
    const color = new Int8Array(nodes.length);
    const backEdges = new Set<string>();
    const visit = (order: number) => {
      color[order] = 1;
      for (const targetOrder of nodes[order].outgoing) {
        if (color[targetOrder] === 1) {
          backEdges.add(`${order}->${targetOrder}`);
        } else if (color[targetOrder] === 0) {
          visit(targetOrder);
        }
      }
      color[order] = 2;
    };
    for (let i = 0; i < nodes.length; i += 1) {
      if (color[i] === 0) visit(i);
    }
    const work = new Map(nodes.map((n) => [n.card.id, 0]));
    for (let sourceOrder = 0; sourceOrder < nodes.length; sourceOrder += 1) {
      for (const targetOrder of nodes[sourceOrder].outgoing) {
        if (backEdges.has(`${sourceOrder}->${targetOrder}`)) continue;
        forwardOutgoing[sourceOrder].push(targetOrder);
        predecessors[targetOrder].push(sourceOrder);
        work.set(nodes[targetOrder].card.id, (work.get(nodes[targetOrder].card.id) ?? 0) + 1);
      }
    }
    const queue = nodes.filter((n) => work.get(n.card.id) === 0).map((n) => n.order);
    for (let q = 0; q < queue.length; q += 1) {
      const sourceOrder = queue[q];
      const r = nodes[sourceOrder].rank;
      maxRank = Math.max(maxRank, r);
      for (const targetOrder of forwardOutgoing[sourceOrder]) {
        const target = nodes[targetOrder];
        target.rank = Math.max(target.rank, r + 1);
        const left = (work.get(target.card.id) ?? 1) - 1;
        work.set(target.card.id, left);
        if (left === 0) queue.push(targetOrder);
      }
    }
  }

  const positioned = new Map<string, CanvasCard>();
  if (edgeCount === 0 || maxRank === 0) {
    const columns = Array.from({ length: Math.min(MAX_SHELF_COLS, nodes.length) }, () => ({
      nodes: [] as LayoutNode[],
      height: 0,
      width: 0,
    }));
    // Balance by vertical extent, not by forcing a new row below the tallest
    // card of the previous row.
    for (const node of nodes) {
      let target = columns[0];
      for (const column of columns) {
        if (column.height < target.height) target = column;
      }
      if (target.nodes.length > 0) target.height += GAP_Y;
      target.nodes.push(node);
      target.height += node.height;
      target.width = Math.max(target.width, node.width);
    }
    let columnX = START_X;
    for (const column of columns) {
      let y = START_Y;
      for (const node of column.nodes) {
        positioned.set(node.card.id, {
          ...node.card,
          x: Math.round(columnX),
          y: Math.round(y),
          width: node.width,
          height: node.height,
        });
        y += node.height + GAP_Y;
      }
      columnX += column.width + GAP_X;
    }
  } else {
    const layers: LayoutNode[][] = Array.from({ length: maxRank + 1 }, () => []);
    for (const node of nodes) layers[node.rank].push(node);

    // Barycentric crossing reduction: reorder every layer according to the
    // already-positioned neighbour layer, alternating downward and upward.
    const orderIndex = new Map<number, number>();
    const syncOrderIndex = (layer: LayoutNode[]) => {
      layer.forEach((node, index) => orderIndex.set(node.order, index));
    };
    const sortLayer = (layer: LayoutNode[], usePredecessors: boolean) => {
      if (layer.length <= 1) return;
      const previousIndex = new Map(layer.map((node) => [node.order, orderIndex.get(node.order) ?? 0]));
      const barycenter = (node: LayoutNode): number | null => {
        const adjacent = usePredecessors
          ? predecessors[node.order]
          : forwardOutgoing[node.order];
        if (adjacent.length === 0) return null;
        let sum = 0;
        let count = 0;
        for (const otherOrder of adjacent) {
          const pos = orderIndex.get(otherOrder);
          if (pos === undefined) continue;
          sum += pos;
          count += 1;
        }
        return count > 0 ? sum / count : null;
      };
      const keys = new Map(layer.map((node) => [node.order, barycenter(node)]));
      layer.sort((a, b) => {
        const ka = keys.get(a.order) ?? null;
        const kb = keys.get(b.order) ?? null;
        if (ka === null && kb === null) return previousIndex.get(a.order)! - previousIndex.get(b.order)!;
        if (ka === null) return 1;
        if (kb === null) return -1;
        if (Math.abs(ka - kb) > 1e-9) return ka - kb;
        return previousIndex.get(a.order)! - previousIndex.get(b.order)!;
      });
      syncOrderIndex(layer);
    };
    layers.forEach(syncOrderIndex);
    let bestLayers = layers.map((layer) => [...layer]);
    const forwardEdges: Array<[number, number]> = [];
    for (let sourceOrder = 0; sourceOrder < nodes.length; sourceOrder += 1) {
      for (const targetOrder of forwardOutgoing[sourceOrder]) {
        forwardEdges.push([sourceOrder, targetOrder]);
      }
    }
    const crossingCount = (current: LayoutNode[][]): number => {
      const position = new Map<number, { rank: number; index: number }>();
      current.forEach((layer, rank) =>
        layer.forEach((node, index) => position.set(node.order, { rank, index })),
      );
      let crossings = 0;
      for (let i = 0; i < forwardEdges.length; i += 1) {
        const a = forwardEdges[i];
        const pa = position.get(a[0]);
        const qa = position.get(a[1]);
        if (!pa || !qa) continue;
        for (let j = i + 1; j < forwardEdges.length; j += 1) {
          const b = forwardEdges[j];
          if (a[0] === b[0] || a[1] === b[1]) continue;
          const pb = position.get(b[0]);
          const qb = position.get(b[1]);
          if (!pb || !qb) continue;
          if (pa.rank === pb.rank) {
            const sourceDelta = pa.index - pb.index;
            const targetDelta = qa.index - qb.index;
            if (sourceDelta * targetDelta < 0) crossings += 1;
          } else if (qa.rank === qb.rank) {
            const sourceDelta = pa.index - pb.index;
            const targetDelta = qa.index - qb.index;
            if (sourceDelta * targetDelta < 0) crossings += 1;
          }
        }
      }
      return crossings;
    };
    let bestCrossings = crossingCount(layers);
    for (let sweep = 0; sweep < 6 && bestCrossings > 0; sweep += 1) {
      for (let rank = 1; rank <= maxRank; rank += 1) {
        sortLayer(layers[rank], true);
      }
      for (let rank = maxRank - 1; rank >= 0; rank -= 1) {
        sortLayer(layers[rank], false);
      }
      const crossings = crossingCount(layers);
      if (crossings < bestCrossings) {
        bestCrossings = crossings;
        bestLayers = layers.map((layer) => [...layer]);
      } else if (crossings >= bestCrossings && sweep >= 2) {
        break;
      }
    }
    for (let rank = 0; rank < bestLayers.length; rank += 1) layers[rank] = bestLayers[rank];

    // Columns flow left-to-right. Within each column, children are centred on
    // the average vertical position of their parents (weighted for ordering),
    // which keeps branches visually attached instead of stacking every column
    // arbitrarily from the top edge.
    const layerCenters = new Map<number, number>();
    let columnX = START_X;
    for (let rank = 0; rank <= maxRank; rank += 1) {
      const layer = layers[rank];
      if (layer.length === 0) continue;
      const offsets: number[] = [];
      let cursor = 0;
      for (const node of layer) {
        offsets.push(cursor + node.height / 2);
        cursor += node.height + GAP_Y;
      }
      let top = START_Y;
      if (rank > 0) {
        let desiredTopSum = 0;
        let desiredCount = 0;
        for (let i = 0; i < layer.length; i += 1) {
          const node = layer[i];
          const parentCenters = predecessors[node.order]
            .map((parentOrder) => layerCenters.get(parentOrder))
            .filter((value): value is number => value !== undefined);
          if (parentCenters.length === 0) continue;
          const desiredCenter =
            parentCenters.reduce((sum, center) => sum + center, 0) / parentCenters.length;
          desiredTopSum += desiredCenter - offsets[i];
          desiredCount += 1;
        }
        if (desiredCount > 0) {
          top = Math.max(START_Y, Math.round(desiredTopSum / desiredCount));
        }
      }
      let columnWidth = 0;
      for (let i = 0; i < layer.length; i += 1) {
        const node = layer[i];
        const y = top + Math.round(offsets[i] - node.height / 2);
        layerCenters.set(node.order, y + node.height / 2);
        positioned.set(node.card.id, {
          ...node.card,
          x: Math.round(columnX),
          y,
          width: node.width,
          height: node.height,
        });
        columnWidth = Math.max(columnWidth, node.width);
      }
      columnX += columnWidth + GAP_X;
    }
    const refineLayer = (rank: number, neighbours: number[][]) => {
      const layer = layers[rank];
      if (layer.length === 0) return;
      const offsets: number[] = [];
      let cursor = 0;
      for (const node of layer) {
        offsets.push(cursor + node.height / 2);
        cursor += node.height + GAP_Y;
      }
      let desiredTopSum = 0;
      let desiredCount = 0;
      for (let i = 0; i < layer.length; i += 1) {
        const node = layer[i];
        const centres = neighbours[node.order]
          .map((otherOrder) => layerCenters.get(otherOrder))
          .filter((value): value is number => value !== undefined);
        if (centres.length === 0) continue;
        const desiredCenter = centres.reduce((sum, value) => sum + value, 0) / centres.length;
        desiredTopSum += desiredCenter - offsets[i];
        desiredCount += 1;
      }
      if (desiredCount === 0) return;
      const top = Math.max(START_Y, Math.round(desiredTopSum / desiredCount));
      for (let i = 0; i < layer.length; i += 1) {
        const node = layer[i];
        const y = top + Math.round(offsets[i] - node.height / 2);
        layerCenters.set(node.order, y + node.height / 2);
        const existing = positioned.get(node.card.id);
        if (existing) positioned.set(node.card.id, { ...existing, y });
      }
    };
    // Alternating down/up coordinate refinement centers parents over their
    // descendants as well as children under parents without changing ranks or
    // vertical spacing, so branches stay balanced instead of all leaning down.
    for (let pass = 0; pass < 2; pass += 1) {
      for (let rank = 1; rank <= maxRank; rank += 1) refineLayer(rank, predecessors);
      for (let rank = maxRank - 1; rank >= 0; rank -= 1) {
        refineLayer(rank, forwardOutgoing);
      }
    }
  }
  return cards.map((card) => positioned.get(card.id) ?? card);
}

/**
 * Picks clean facing handles based on relative card center deltas to eliminate tangled boomerang loops.
 */
export function pickBestEdgeHandles(
  source: CanvasCard,
  target: CanvasCard,
  measuredHeights?: Record<string, number>,
): { sourceHandle: string; targetHandle: string } {
  const sw = source.width || 390;
  const sh = resolvedCardHeight(source, measuredHeights);
  const tw = target.width || 390;
  const th = resolvedCardHeight(target, measuredHeights);
  const dx = target.x + tw / 2 - (source.x + sw / 2);
  const dy = target.y + th / 2 - (source.y + sh / 2);
  if (dy >= 120) return { sourceHandle: 's-bottom', targetHandle: 't-top' };
  if (dy <= -120) return { sourceHandle: 's-top', targetHandle: 't-bottom' };
  if (dx >= 0) return { sourceHandle: 's-right', targetHandle: 't-left' };
  return { sourceHandle: 's-left', targetHandle: 't-right' };
}
