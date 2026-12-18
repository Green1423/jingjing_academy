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
  if (edgeCount > 0) {
    const rank = new Map(nodes.map((n) => [n.card.id, 0]));
    const work = new Map(indegree);
    const queue = nodes.filter((n) => work.get(n.card.id) === 0).map((n) => n.card.id);
    let visited = 0;
    for (let q = 0; q < queue.length; q += 1) {
      const id = queue[q];
      const node = byId.get(id)!;
      visited += 1;
      const r = rank.get(id) ?? 0;
      node.rank = r;
      maxRank = Math.max(maxRank, r);
      for (const targetOrder of node.outgoing) {
        const targetId = nodes[targetOrder].card.id;
        rank.set(targetId, Math.max(rank.get(targetId) ?? 0, r + 1));
        const left = (work.get(targetId) ?? 1) - 1;
        work.set(targetId, left);
        if (left === 0) queue.push(targetId);
      }
    }
    // Any cycle members or their descendants are laid out as an additional
    // column instead of being dropped or stacked over acyclic nodes.
    if (visited < nodes.length) {
      const cyclicRank = Math.max(1, maxRank + 1);
      for (const node of nodes) {
        if (!queue.includes(node.card.id)) {
          node.rank = cyclicRank;
          node.outgoing = [];
        }
      }
      maxRank = cyclicRank;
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
    let columnX = START_X;
    for (let rank = 0; rank <= maxRank; rank += 1) {
      const column = nodes.filter((n) => n.rank === rank);
      if (column.length === 0) continue;
      let y = START_Y;
      let columnWidth = 0;
      for (const node of column) {
        positioned.set(node.card.id, {
          ...node.card,
          x: Math.round(columnX),
          y: Math.round(y),
          width: node.width,
          height: node.height,
        });
        y += node.height + GAP_Y;
        columnWidth = Math.max(columnWidth, node.width);
      }
      columnX += columnWidth + GAP_X;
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
