import type { SlideBlock, SlideFrame } from '../types/models';

export function visiblePage(frames: SlideFrame[], start: number, direction: 1 | -1) {
  for (let i = start; i >= 0 && i < frames.length; i += direction) {
    if (!frames[i].hidden) return i;
  }
  return -1;
}

/** Selection is scoped to this frame. Invisible and locked layers never join a drag. */
export function layerSelection(blocks: SlideBlock[], ids: string[]) {
  const requested = new Set(ids);
  const groups = new Set<string>();
  const eligible = new Set<string>();
  for (const b of blocks) {
    if (b.hidden || b.locked) continue;
    eligible.add(b.id);
    if (b.groupId && requested.has(b.id)) groups.add(b.groupId);
  }
  const members = blocks.filter(b => b.groupId && groups.has(b.groupId) && !requested.has(b.id) && eligible.has(b.id));
  return [...members.map(b => b.id), ...ids.filter(id => eligible.has(id))];
}

export function toggleLayerSelection(blocks: SlideBlock[], ids: ReadonlySet<string>, block: SlideBlock) {
  if (!ids.has(block.id)) return [...ids, block.id];
  const next = new Set(ids);
  next.delete(block.id);
  if (block.groupId) {
    for (const b of blocks) if (b.groupId === block.groupId) next.delete(b.id);
  }
  return [...next];
}

/** Drop past the destination in the drag direction. The stack runs from back to front. */
export function dropLayers(blocks: SlideBlock[], selected: ReadonlySet<string>, from: string, to: string) {
  const source = blocks.find(b => b.id === from);
  const target = blocks.findIndex(b => b.id === to);
  if (!source || source.locked || target < 0 || from === to) return blocks;
  const ids = selected.has(from) ? selected : new Set(source.hidden ? [from] : layerSelection(blocks, [from]));
  if (ids.has(to)) return blocks;
  const moving = blocks.filter(b => ids.has(b.id));
  const rest = blocks.filter(b => !ids.has(b.id));
  const dest = rest.indexOf(blocks[target]) + Number(blocks.indexOf(source) < target);
  rest.splice(dest, 0, ...moving);
  return rest;
}

export type LayerOrder = 'back' | 'front' | 'forward' | 'backward';

/** Move runs of selected layers by one neighbour without swapping items at the boundary. */
export function arrangeLayers(blocks: SlideBlock[], ids: ReadonlySet<string>, order: LayerOrder) {
  if (order === 'front' || order === 'back') {
    const selected = blocks.filter(b => ids.has(b.id));
    const rest = blocks.filter(b => !ids.has(b.id));
    return order === 'front' ? [...rest, ...selected] : [...selected, ...rest];
  }
  const result = blocks.slice();
  const step = order === 'forward' ? 1 : -1;
  for (let i = step === 1 ? blocks.length - 2 : 1; i >= 0 && i < blocks.length; i -= step) {
    const j = i + step;
    if (ids.has(result[i].id) && !ids.has(result[j].id)) [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

/** Cloned objects must not join the originals' groups when pasted into the same page. */
export function remapLayerGroups(blocks: SlideBlock[]) {
  const groups = new Map<string, string>();
  return blocks.map(b => {
    if (!b.groupId) return b;
    if (!groups.has(b.groupId)) groups.set(b.groupId, 'group-' + b.id);
    return { ...b, groupId: groups.get(b.groupId) };
  });
}

/** Apply an explicit layout only to free objects. Keep all ids, ordering and cue bindings. */
export function layoutSlide(blocks: SlideBlock[], layout: 'columns' | 'rows' | 'title') {
  const movable = blocks.filter(b => !b.hidden && !b.locked && !b.groupId && !b.style?.pageNumber);
  const slots = new Map(movable.map((b, i) => [b.id, i]));
  const title = layout === 'title';
  const count = movable.length - Number(title);
  const columns = layout === 'rows' ? 1 : Math.min(3, Math.max(1, count));
  const rows = Math.max(1, Math.ceil(count / columns));
  const top = title ? 210 : 48;
  const dx = 1800 / columns, dy = (1010 - top) / rows;
  return blocks.map(b => {
    const index = slots.get(b.id);
    if (index === undefined) return b;
    if (title && !index) return { ...b, x: 72, y: 48, width: 1776, height: 138 };
    const i = index - Number(title);
    return { ...b, x: Math.round(72 + (i % columns) * dx), y: Math.round(top + Math.floor(i / columns) * dy),
      width: Math.round(dx - 24), height: Math.max(1, Math.round(dy - Math.min(24, dy / 6))) };
  });
}
