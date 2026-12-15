import type { CanvasCard, CanvasEdge } from '@/types/models';

const MAX_COLS = 3;
const START_X = 80;
const START_Y = 80;
const GAP_X = 110;
const GAP_Y = 92;

function weightedLineLength(line: string): number {
  let len = 0;
  for (const ch of line) {
    const code = ch.charCodeAt(0);
    len += code > 0x2e80 ? 1.8 : 1.0;
  }
  return len;
}

/**
 * Estimates realistic rendered card height from card width and Markdown/KaTeX/table content
 * so cards stack without colliding vertically or horizontally.
 */
export function estimateCardHeight(card: CanvasCard): number {
  const width = Math.max(260, card.width || 390);
  const charsPerLine = Math.max(18, (width - 48) / 13);
  let height = 115; // header + title + padding

  const md = card.markdown ?? '';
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

      // GFM pipe table block
      if (
        line.trim().includes('|') &&
        i + 1 < lines.length &&
        /^\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1].trim())
      ) {
        let rows = 1; // header row
        i += 2; // skip separator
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

  if (card.kind === 'mindmap' || card.kind === 'slide-stage') {
    height += 36;
  }

  return Math.max(card.height || 180, Math.round(height) + 28);
}

/**
 * Pairwise AABB overlap check with minimum spacing cushion (`padX = 48`, `padY = 44`).
 */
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
    const ah = Math.max(measuredHeights?.[a.id] ?? 0, estimateCardHeight(a));

    for (let j = i + 1; j < cards.length; j += 1) {
      const b = cards[j];
      const bw = b.width || 390;
      const bh = Math.max(measuredHeights?.[b.id] ?? 0, estimateCardHeight(b));

      const xOverlap = a.x < b.x + bw + padX && b.x < a.x + aw + padX;
      const yOverlap = a.y < b.y + bh + padY && b.y < a.y + ah + padY;
      if (xOverlap && yOverlap) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Topologically orders cards along outgoing edges (roots first, BFS derivation order,
 * original order for ties/disconnected cards) and lays them out in non-overlapping rows.
 */
export function autoLayoutCards(
  cards: CanvasCard[],
  edges: CanvasEdge[],
  measuredHeights?: Record<string, number>,
): CanvasCard[] {
  if (cards.length === 0) return [];

  const byId = new Map<string, CanvasCard>();
  const origIndex = new Map<string, number>();
  const inDegree = new Map<string, number>();
  const outgoing = new Map<string, string[]>();

  cards.forEach((c, idx) => {
    byId.set(c.id, c);
    origIndex.set(c.id, idx);
    inDegree.set(c.id, 0);
    outgoing.set(c.id, []);
  });

  for (const e of edges) {
    if (!byId.has(e.source) || !byId.has(e.target) || e.source === e.target) continue;
    outgoing.get(e.source)!.push(e.target);
    inDegree.set(e.target, (inDegree.get(e.target) ?? 0) + 1);
  }

  const ordered: CanvasCard[] = [];
  const visited = new Set<string>();
  const queue: string[] = cards
    .filter((c) => (inDegree.get(c.id) ?? 0) === 0)
    .map((c) => c.id);

  while (queue.length > 0) {
    const id = queue.shift()!;
    if (visited.has(id)) continue;
    visited.add(id);
    const card = byId.get(id);
    if (card) ordered.push(card);

    const neighbors = [...(outgoing.get(id) ?? [])].sort(
      (a, b) => (origIndex.get(a) ?? 0) - (origIndex.get(b) ?? 0),
    );
    for (const nextId of neighbors) {
      const nextDeg = (inDegree.get(nextId) ?? 1) - 1;
      inDegree.set(nextId, nextDeg);
      if (nextDeg <= 0 && !visited.has(nextId)) {
        queue.push(nextId);
      }
    }
  }

  // Append any remaining cards (cycles or disconnected leftovers) in original order
  for (const c of cards) {
    if (!visited.has(c.id)) {
      ordered.push(c);
    }
  }

  // Place in clean left-to-right rows of at most MAX_COLS cards
  const laidOut: CanvasCard[] = [];
  let rowY = START_Y;

  for (let start = 0; start < ordered.length; start += MAX_COLS) {
    const row = ordered.slice(start, start + MAX_COLS);
    let colX = START_X;
    let maxRowHeight = 0;

    for (const c of row) {
      const w = c.width || 390;
      const h = Math.max(measuredHeights?.[c.id] ?? 0, estimateCardHeight(c));
      laidOut.push({
        ...c,
        x: Math.round(colX),
        y: Math.round(rowY),
        height: Math.round(h),
      });
      colX += w + GAP_X;
      if (h > maxRowHeight) maxRowHeight = h;
    }

    rowY += maxRowHeight + GAP_Y;
  }

  // Return in original card ID order so React keys/references stay stable
  const positionedById = new Map(laidOut.map((c) => [c.id, c]));
  return cards.map((c) => positionedById.get(c.id) ?? c);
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
  const sh = Math.max(measuredHeights?.[source.id] ?? 0, estimateCardHeight(source));
  const tw = target.width || 390;
  const th = Math.max(measuredHeights?.[target.id] ?? 0, estimateCardHeight(target));

  const dx = target.x + tw / 2 - (source.x + sw / 2);
  const dy = target.y + th / 2 - (source.y + sh / 2);

  if (dy >= 120) {
    return { sourceHandle: 's-bottom', targetHandle: 't-top' };
  }
  if (dy <= -120) {
    return { sourceHandle: 's-top', targetHandle: 't-bottom' };
  }
  if (dx >= 0) {
    return { sourceHandle: 's-right', targetHandle: 't-left' };
  }
  return { sourceHandle: 's-left', targetHandle: 't-right' };
}
