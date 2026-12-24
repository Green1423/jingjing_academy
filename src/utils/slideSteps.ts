import type { CanvasDocument, SlideFrame, StepSnapshot } from '@/types/models';

/** Legacy snapshots point at a page or a block. Never guess from the Step number. */
export function slideStepIds(frames: SlideFrame[], steps: StepSnapshot[]): (string | undefined)[] {
  if (!steps.length) return [];
  const pages = new Set(frames.map(f => f.id));
  if (steps.every(s => s.slideFrameId)) {
    return steps.map(s => pages.has(s.slideFrameId!) ? s.slideFrameId! : undefined);
  }
  const blocks = new Map<string, string | undefined>();
  for (const frame of frames) {
    for (const block of frame.blocks) blocks.set(block.id, blocks.has(block.id) ? undefined : frame.id);
  }
  const pageOf = (id?: string | null) => id ? pages.has(id) ? id : blocks.get(id) : undefined;
  return steps.map(step => {
    if (step.slideFrameId) return pages.has(step.slideFrameId) ? step.slideFrameId : undefined;
    let page = pageOf(step.focus.targetCardId);
    for (const beat of step.focus.narrationBeats ?? []) {
      const next = pageOf(beat.targetCardId);
      if (next && page && page !== next) return undefined;
      page ??= next;
    }
    return page;
  });
}

/** Two taught pages exchange places. Draft pages use ordinary insertion. */
export function reorderSlides(doc: CanvasDocument, from: number, to: number): CanvasDocument {
  const frames = [...doc.slideDeck.frames];
  if (!frames[from] || !frames[to] || from === to) return doc;
  const ids = slideStepIds(frames, doc.steps);
  if (ids.includes(frames[from].id) && ids.includes(frames[to].id)) {
    [frames[from], frames[to]] = [frames[to], frames[from]];
  } else {
    frames.splice(to, 0, ...frames.splice(from, 1));
  }
  return { ...doc, slideDeck: { ...doc.slideDeck, frames } };
}

function updateStep(step: StepSnapshot, old: SlideFrame, frame: SlideFrame): StepSnapshot {
  const focus = step.focus;
  const removed = old.blocks.length > frame.blocks.length;
  const exists = (id?: string | null) => id && (id === frame.id || frame.blocks.some(b => b.id === id));
  if (!removed) return step;
  const targetCardId = exists(focus.targetCardId) ? focus.targetCardId : frame.id;
  const narrationBeats = focus.narrationBeats?.map(beat =>
    exists(beat.targetCardId) ? beat : { ...beat, targetCardId: frame.id });
  if (targetCardId === focus.targetCardId && !narrationBeats?.some((b, i) => b !== focus.narrationBeats?.[i])) return step;
  return { ...step, slideFrameId: frame.id, focus: { ...focus, targetCardId, narrationBeats } };
}

/** Only the current slide file is passed here. Unresolved legacy Steps keep their slots.
 * The lesson's completion and suggestions belong to its end, not the old last page. */
export function syncSlideEdits(before: CanvasDocument, edited: CanvasDocument): CanvasDocument {
  const old = before.slideDeck.frames;
  const frames = edited.slideDeck.frames;
  const steps = before.steps;
  if (!steps.length || old === frames || steps !== edited.steps ||
      before.stageFileActiveIds?.slide !== edited.stageFileActiveIds?.slide ||
      before.activeSessionId !== edited.activeSessionId) return edited;
  const reordered = frames.length !== old.length || frames.some((f, i) => f.id !== old[i].id);
  if (!reordered && frames.every((f, i) => f.blocks.length >= old[i].blocks.length)) return edited;
  const ids = slideStepIds(old, steps);
  const originals = new Map(old.map(f => [f.id, f]));
  const order = new Map(frames.map((f,i) => [f.id, i]));
  const bound = ids.flatMap((id, i) => id && order.has(id) ? [i] : []);
  if (reordered) bound.sort((a,b) => order.get(ids[a]!)! - order.get(ids[b]!)!);
  const indices = new Map<number, number>();
  const next: StepSnapshot[] = [];
  let cursor = 0;
  steps.forEach((_, i) => {
    const previousId = ids[i];
    if (previousId && !order.has(previousId)) return;
    const index = previousId ? bound[cursor++] : i;
    const id = ids[index];
    const step = steps[index];
    const stepIndex = next.length + 1;
    indices.set(step.stepIndex, stepIndex);
    let item = id ? updateStep(step, originals.get(id)!, frames[order.get(id)!]) : step;
    if (stepIndex !== step.stepIndex || (reordered && id && !step.slideFrameId)) {
      item = { ...item, stepIndex, slideFrameId: id ?? step.slideFrameId };
    }
    next.push(item);
  });
  if (steps.at(-1)?.isFinal && reordered && next.length) {
    const addedPage = frames.some(f => !originals.has(f.id));
    const last = steps.at(-1)!;
    next.forEach((step, i) => {
      const final = !addedPage && i === next.length - 1;
      if (Boolean(step.isFinal) !== final) next[i] = { ...step, isFinal: final, nextSuggestions: final ? last.nextSuggestions : [] };
    });
  }
  if (steps.length === next.length && next.every((s,i) => s === steps[i])) return edited;
  const moved = [...indices].some(([i,j]) => i !== j);
  if (!moved) return { ...edited, steps: next };
  const sessions = edited.sessions?.map(session => {
    const v = session.viewState;
    if (!v?.branchParentStepIndex || v.branchParentSessionId !== edited.activeSessionId ||
        v.branchKind === 'teaching-task' || (v.branchOriginStage && v.branchOriginStage !== 'slide')) return session;
    const file = session.stageData?.stageFileActiveIds?.slide;
    if (file && file !== edited.stageFileActiveIds?.slide) return session;
    const index = indices.get(v.branchParentStepIndex);
    return index && index !== v.branchParentStepIndex
      ? { ...session, viewState: { ...v, branchParentStepIndex: index } } : session;
  });
  const branches = (edited.branches ?? []).map(b => ({ ...b, parentStepIndex: indices.get(b.parentStepIndex) ?? b.parentStepIndex }));
  return { ...edited, steps: next, sessions, branches };
}
