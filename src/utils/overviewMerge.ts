import type { CanvasDocument } from '@/types/models';

export interface OverviewMergeBase {
  title: string;
  topics: NonNullable<CanvasDocument['topics']>;
  teachingRequirements: string | null;
  focusLessons: NonNullable<CanvasDocument['focusLessons']>;
  schedules: NonNullable<CanvasDocument['schedules']>;
}

type OverviewDocFields = Pick<
  CanvasDocument,
  'title' | 'topics' | 'teachingRequirements' | 'focusLessons' | 'schedules'
>;

export function snapshotOverviewMergeBase(doc: OverviewDocFields): OverviewMergeBase {
  return {
    title: doc.title,
    topics: doc.topics ? [...doc.topics] : [],
    teachingRequirements: doc.teachingRequirements ?? null,
    focusLessons: doc.focusLessons ? [...doc.focusLessons] : [],
    schedules: doc.schedules ? [...doc.schedules] : [],
  };
}

/**
 * Three-way merge for id-bearing notebook overview lists (mirrors Rust
 * `kernel-runtime/src/sessions.rs::merge_by_id`):
 * - Live additions and live edits always survive concurrent turns.
 * - An unchanged live item accepts the incoming turn's edit or explicit deletion.
 * - New items added by the incoming turn are appended when live lacks that id.
 */
export function mergeOverviewListById<T extends { id: string }>(
  base: readonly T[] | undefined,
  live: readonly T[] | undefined,
  incoming: readonly T[] | undefined,
): T[] {
  const baseList = base ?? [];
  const liveList = live ?? [];
  const incomingList = incoming ?? [];
  const baseById = new Map(baseList.map((item) => [item.id, item]));
  const incomingById = new Map(incomingList.map((item) => [item.id, item]));
  const liveIds = new Set(liveList.map((item) => item.id));
  const merged: T[] = [];

  for (const liveItem of liveList) {
    const baseItem = baseById.get(liveItem.id);
    if (baseItem !== undefined) {
      if (JSON.stringify(liveItem) === JSON.stringify(baseItem)) {
        const inc = incomingById.get(liveItem.id);
        if (inc !== undefined) merged.push(inc);
      } else {
        merged.push(liveItem);
      }
    } else {
      merged.push(liveItem);
    }
  }
  for (const incItem of incomingList) {
    if (!baseById.has(incItem.id) && !liveIds.has(incItem.id)) {
      merged.push(incItem);
    }
  }
  return merged;
}

/**
 * Three-way merge of notebook overview fields emitted by a turn's `canvas-mutated`
 * snapshot against the live frontend store document. Prevents concurrent Concierge
 * or teaching turns from clobbering each other's topics, teachingRequirements,
 * focusLessons, or schedules before the post-turn `saveDocument` persists.
 */
export function mergeOverviewFromTurn(
  base: OverviewMergeBase,
  liveDoc: OverviewDocFields,
  incoming: OverviewDocFields,
): {
  overview: OverviewMergeBase;
  nextBase: OverviewMergeBase;
} {
  const liveReq = liveDoc.teachingRequirements ?? null;
  const incomingReq = incoming.teachingRequirements ?? null;
  const nextTitle =
    incoming.title && incoming.title !== base.title && liveDoc.title === base.title
      ? incoming.title
      : liveDoc.title;
  const nextReq =
    incomingReq !== base.teachingRequirements && liveReq === base.teachingRequirements
      ? incomingReq
      : liveReq;
  const nextTopics = mergeOverviewListById(base.topics, liveDoc.topics, incoming.topics);
  const nextFocusLessons = mergeOverviewListById(
    base.focusLessons,
    liveDoc.focusLessons,
    incoming.focusLessons,
  );
  const nextSchedules = mergeOverviewListById(
    base.schedules,
    liveDoc.schedules,
    incoming.schedules,
  );

  // Advance base to this turn's latest emitted snapshot so any subsequent
  // tool mutation within the same turn diffs accurately against its own baseline.
  const nextBase: OverviewMergeBase = {
    title: incoming.title || base.title,
    topics: incoming.topics ? [...incoming.topics] : [...base.topics],
    teachingRequirements: incomingReq,
    focusLessons: incoming.focusLessons ? [...incoming.focusLessons] : [...base.focusLessons],
    schedules: incoming.schedules ? [...incoming.schedules] : [...base.schedules],
  };

  return {
    overview: {
      title: nextTitle,
      topics: nextTopics,
      teachingRequirements: nextReq,
      focusLessons: nextFocusLessons,
      schedules: nextSchedules,
    },
    nextBase,
  };
}

/**
 * Keep a notebook's title in the sidebar `notebooks` list aligned with `doc.title`
 * (or an incoming turn snapshot), returning the same array reference when unchanged.
 */
export function syncNotebookTitleInList<T extends { id: string; title: string }>(
  notebooks: readonly T[] | undefined,
  notebookId: string,
  title: string | null | undefined,
): T[] | undefined {
  if (!notebooks) return undefined;
  const clean = title?.trim();
  if (!clean) return notebooks as T[];
  let changed = false;
  const next = notebooks.map((nb) => {
    if (nb.id !== notebookId || nb.title === clean) return nb;
    changed = true;
    return { ...nb, title: clean };
  });
  return changed ? next : (notebooks as T[]);
}
