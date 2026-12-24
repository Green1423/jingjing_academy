import { useState } from 'react';
import type { SlideAnimation, SlideEffect, SlideFrame, SlideTrigger } from '@/types/models';
import { applyGalleryEffect, effects, newAnimation, type AnimationDirection, type AnimationGroup } from '@/utils/slideAnimations';

/** The ribbon and inspector edit the same cue, including when the inspector is collapsed. */
export function useSlideAnimationEditor(frame: SlideFrame | undefined, items: SlideAnimation[], groups: AnimationGroup[],
  targets: ReadonlySet<string>, target: string | undefined, onSelect: (id: string) => void,
  onChange: (value: Pick<SlideFrame, 'animations'>) => void) {
  const [selection, setSelection] = useState<{ page?: string; index: number }>();
  const selected = selection && selection.page === frame?.id ? selection.index : -1;
  const index = target && items[selected]?.blockId === target ? selected : items.findIndex(a => a.blockId === target);
  const current: SlideAnimation | undefined = items[index];
  const directions = {
    进入: items.find(a => a.blockId === target && effects[a.effect][0] === '进入')?.effect,
    退出: items.find(a => a.blockId === target && effects[a.effect][0] === '退出')?.effect,
  };
  const focus = (index: number) => setSelection({ page: frame?.id, index });
  const select = (i: number) => {
    onSelect(items[i].blockId);
    focus(i);
  };
  const commit = (animations: SlideAnimation[], next: number) => {
    focus(next);
    if (items.length !== animations.length || items.some((a, i) => a !== animations[i])) onChange({ animations });
  };
  const editAt = (at: number, patch: Partial<Omit<SlideAnimation, 'effect' | 'blockId'>>) => {
    if (items[at]) commit(items.map((item, i) => i === at ? { ...item, ...patch } : item), at);
  };
  const edit = (patch: Parameters<typeof editAt>[1]) => editAt(index, patch);
  const setTrigger = (trigger: SlideTrigger) => edit({
    trigger, sentence: trigger === 'sentence' ? 1 : undefined,
    sourceId: trigger === 'object' ? (frame?.blocks.find(b => b.id !== target)?.id ?? target) : undefined,
  });
  const reorder = (from: number, to: number) => {
    if (from === to || !items[from] || !items[to]) return;
    const next = items.slice();
    next.splice(from, 1);
    next.splice(to, 0, items[from]);
    commit(next, to);
  };
  const move = (offset: number) => reorder(index, index + offset);
  const choose = (effect: SlideEffect | 'none', clear?: AnimationDirection) => {
    if (!target) return;
    const next = applyGalleryEffect(items, targets, effect, clear);
    commit(next.animations, next.index);
  };
  const extra = (effect: SlideEffect, replace = false) => {
    const group = effects[effect][0];
    if (!target || group === '进入' || group === '退出') return;
    if (!replace) commit([...items, newAnimation(target, effect)], items.length);
    else if (current) commit(items.map((a, i) => i === index ? { ...a, effect } : a), index);
  };
  const remove = (at: number) => {
    if (!items[at]) return;
    const next = items.filter((_, i) => i !== at);
    const prev = Math.max(0, at - 1);
    if (next[prev]) onSelect(next[prev].blockId);
    commit(next, prev);
  };
  return { items, groups, target, directions, onSelect, index, current, select, edit, editAt, setTrigger,
    move, reorder, choose, extra, remove };
}

export type SlideAnimationEditor = ReturnType<typeof useSlideAnimationEditor>;
