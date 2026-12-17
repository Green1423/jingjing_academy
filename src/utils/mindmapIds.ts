import type { MindmapDoc, MindmapNode } from '@/types/models';

/**
 * Repairs duplicate ids written by the pre-1.1.3 `mindmap_upsert_node` bug
 * (a child was allowed to reuse `mm-root`). Pre-order keeps the first
 * occurrence — the real root — and gives later duplicates a deterministic,
 * tree-wide-unique suffix. Mirrors Rust `MindmapDoc::repair_duplicate_ids`.
 */
export function repairDuplicateMindmapIds(doc: MindmapDoc): number {
  const used = new Set<string>();
  const collect = (node: MindmapNode) => {
    used.add(node.id);
    for (const child of node.children ?? []) collect(child);
  };
  collect(doc.root);
  const seen = new Set<string>();
  let changed = 0;
  const repair = (node: MindmapNode) => {
    if (seen.has(node.id)) {
      const base = node.id.trim() ? node.id : 'mm-node';
      let suffix = 2;
      let candidate = `${base}-${suffix}`;
      while (used.has(candidate)) candidate = `${base}-${++suffix}`;
      used.add(candidate);
      node.id = candidate;
      seen.add(candidate);
      changed += 1;
    } else {
      seen.add(node.id);
    }
    for (const child of node.children ?? []) repair(child);
  };
  repair(doc.root);
  return changed;
}
