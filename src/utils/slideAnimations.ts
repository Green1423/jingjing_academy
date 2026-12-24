import { firstMediaFence } from './diagram/kinds.ts';
import type { SlideAnimation, SlideBlock, SlideEffect, SlideFrame, SlideTrigger } from '@/types/models';

export const effects = {
  appear: ['进入', '出现', 'appear'],
  fade: ['进入', '淡化', 'fade'],
  flyIn: ['进入', '飞入', 'fly'],
  rise: ['进入', '浮入', 'float'],
  splitIn: ['进入', '劈裂', 'split'],
  wipe: ['进入', '擦除', 'wipe'],
  shapeIn: ['进入', '形状', 'shape'],
  wheelIn: ['进入', '轮子', 'wheel'],
  randomBarsIn: ['进入', '随机线条', 'randomBars'],
  flipIn: ['进入', '翻转式由远及近', 'flip'],
  zoom: ['进入', '缩放', 'zoom'],
  rotateIn: ['进入', '旋转', 'rotate'],
  bounceIn: ['进入', '弹跳', 'bounce'],
  disappear: ['退出', '消失', 'appear'],
  fadeOut: ['退出', '淡化', 'fade'],
  flyOut: ['退出', '飞出', 'fly'],
  sink: ['退出', '浮出', 'float'],
  splitOut: ['退出', '劈裂', 'split'],
  wipeOut: ['退出', '擦除', 'wipe'],
  shapeOut: ['退出', '形状', 'shape'],
  wheelOut: ['退出', '轮子', 'wheel'],
  randomBarsOut: ['退出', '随机线条', 'randomBars'],
  shrinkSpin: ['退出', '收缩并旋转', 'flip'],
  shrink: ['退出', '缩放', 'zoom'],
  rotateOut: ['退出', '旋转', 'rotate'],
  bounceOut: ['退出', '弹跳', 'bounce'],
  pulse: ['强调', '脉动', 'pulse'], rock: ['强调', '摇摆', 'rock'], spin: ['强调', '旋转', 'spin'],
  move: ['动作路径', '直线', 'move'], arc: ['动作路径', '弧线', 'arc'],
} as const satisfies Record<SlideEffect, [string, string, string]>;

export const effectIds = Object.keys(effects) as SlideEffect[];
export const entrances = effectIds.filter(key => effects[key][0] === '进入');
export const exits = effectIds.filter(key => effects[key][0] === '退出');

export function newAnimation(blockId: string, effect: SlideEffect): SlideAnimation {
  return { blockId, effect, trigger: 'click', durationMs: 450, delayMs: 0 };
}

export type AnimationDirection = '进入' | '退出';

/** Legacy decks may contain repeated entrances/exits. Project only the first of each without mutating the file. */
export function uniqueDirections(items: SlideAnimation[]) {
  const seen = { 进入: new Set<string>(), 退出: new Set<string>() };
  const result = items.filter(item => {
    const group = effects[item.effect]?.[0];
    if (group !== '进入' && group !== '退出') return true;
    if (seen[group].has(item.blockId)) return false;
    seen[group].add(item.blockId);
    return true;
  });
  return result.length === items.length ? items : result;
}

/** Replace in place to preserve sentence anchors, delays and the other direction. */
export function applyGalleryEffect(items: SlideAnimation[], targets: ReadonlySet<string>,
  effect: SlideEffect | 'none', clear?: AnimationDirection) {
  if (effect === 'none') {
    const animations = items.filter(a => !targets.has(a.blockId) || (clear && effects[a.effect][0] !== clear));
    return { animations, index: -1 };
  }
  const group = effects[effect][0];
  const existing = uniqueDirections(items);
  const pending = new Set(targets);
  const animations: SlideAnimation[] = [];
  const primary = Array.from(targets).at(-1);
  let index = -1;
  const add = (item: SlideAnimation) => {
    if (item.blockId === primary) index = animations.length;
    animations.push(item);
    pending.delete(item.blockId);
  };
  const hasEntrance = new Set(existing.filter(a => effects[a.effect][0] === '进入').map(a => a.blockId));
  for (const a of existing) {
    const direction = effects[a.effect][0];
    if (pending.has(a.blockId)) {
      if (direction === group) {
        add(a.effect === effect ? a : { ...a, effect });
        continue;
      }
      // Choosing an exit first should still give a newly added entrance a chance to run.
      if (group === '进入' && direction === '退出' && !hasEntrance.has(a.blockId)) {
        add(newAnimation(a.blockId, effect));
      }
    }
    animations.push(a);
  }
  for (const id of pending) add(newAnimation(id, effect));
  return { animations, index };
}

export const triggers = {
  click: '单击时', load: '进入页面时', with: '与上一动画同时', after: '上一动画之后',
  object: '单击指定对象', sentence: '讲稿第几句',
} as const satisfies Record<SlideTrigger, string>;

function objectText(markdown: string) {
  const media = firstMediaFence(markdown);
  if (!media) return markdown.replace(/^#+\s*/, '');
  if (media.kind === 'flowchart') return '流程图';
  if (media.kind === 'mathboard') return '数学画板';
  try {
    const title = JSON.parse(media.body)?.title;
    if (typeof title === 'string' && title.trim()) return title;
  } catch { /* Incomplete diagram while editing. */ }
  return '图表';
}

export function blockLabel(block: SlideBlock, index: number) {
  const c = block.content;
  const title = c.kind === 'text' ? objectText(c.markdown) : c.kind === 'image' ? c.caption
    : c.kind === 'table' ? c.headers.join(' · ') : c.title;
  return (index + 1) + ' · ' + (title?.trim().slice(0, 26) || block.id);
}

/** Project the old numeric steps lazily. Equal, even non-contiguous, orders share one click. */
export function frameAnimations(frame?: SlideFrame): SlideAnimation[] {
  if (!frame) return [];
  if (frame.animations) return uniqueDirections(frame.animations);
  return frame.blocks.filter(b => b.revealOrder > 0).sort((a, b) => a.revealOrder - b.revealOrder)
    .map((b, i, all) => ({
      blockId: b.id, effect: b.revealEffect ?? 'rise',
      trigger: b.revealOrder === all[i - 1]?.revealOrder ? 'with' : 'click',
      delayMs: 0, durationMs: 350,
    }));
}

export interface AnimationGroup {
  trigger: SlideTrigger;
  sourceId?: string;
  sentence?: number;
  cues: { item: SlideAnimation; index: number; start: number }[];
  end: number;
}

/** Offsets include the previous item's delay. A leading with/after starts on page entry. */
export function animationGroups(items: SlideAnimation[], frame?: SlideFrame): AnimationGroup[] {
  const groups: AnimationGroup[] = [];
  const valid = frame && new Set(frame.blocks.map(b => b.id));
  for (const [index, item] of items.entries()) {
    if (!Object.hasOwn(effects, item.effect) || (valid && !valid.has(item.blockId))) continue;
    let trigger = item.trigger;
    if (trigger === 'object' && (!item.sourceId || (valid && !valid.has(item.sourceId)))) trigger = 'click';
    if (trigger === 'sentence' && !(item.sentence && item.sentence > 0)) trigger = 'click';
    const linked = trigger === 'with' || trigger === 'after';
    if (!linked || !groups.length) {
      groups.push({ trigger: linked ? 'load' : trigger, sourceId: item.sourceId, sentence: item.sentence, cues: [], end: 0 });
    }
    const group = groups[groups.length - 1];
    const prev = group.cues[group.cues.length - 1];
    const start = item.delayMs + (prev ? prev.start + (trigger === 'after' ? prev.item.durationMs : 0) : 0);
    group.cues.push({ item, index, start });
    group.end = Math.max(group.end, start + item.durationMs);
  }
  return groups;
}

/** Keep original cue indices and timings for linked objects, even if their trigger layer is hidden. */
export function projectedGroups(groups: AnimationGroup[], frame?: SlideFrame): AnimationGroup[] {
  if (!frame?.blocks.some(b => b.hidden)) return groups;
  const hidden = new Set(frame.blocks.filter(b => b.hidden).map(b => b.id));
  return groups.flatMap(group => {
    const cues = group.cues.filter(c => !hidden.has(c.item.blockId));
    if (!cues.length) return [];
    const fallback = group.trigger === 'object' && hidden.has(group.sourceId ?? '');
    return [{ ...group, cues, end: cues.reduce((t, c) => Math.max(t, c.start + c.item.durationMs), 0),
      ...(fallback ? { trigger: 'click' as const, sourceId: undefined } : {}) }];
  });
}

// Each independent trigger starts at zero. Use one shared scale for comparing all rows.
export function timelineSpan(groups: AnimationGroup[]) {
  const end = groups.reduce((max, group) => Math.max(group.end, max), 1000);
  const base = 10 ** Math.floor(Math.log10(end));
  return ([1, 2, 4, 8, 10].find(n => n * base >= end) ?? 10) * base;
}

export function draggedTime(initialMs: number, dx: number, width: number, spanMs: number) {
  if (!width || !dx) return initialMs;
  const time = initialMs + Math.round(dx * spanMs / width / 50) * 50;
  return Math.min(2147483647, Math.max(0, time));
}

export function initiallyHidden(items: SlideAnimation[]): Set<string> {
  const seen = new Set<string>();
  const hidden = new Set<string>();
  for (const item of items) {
    if (seen.has(item.blockId)) continue;
    if (effects[item.effect]?.[0] === '进入') hidden.add(item.blockId);
    seen.add(item.blockId);
  }
  return hidden;
}

export function maskAtStep(groups: AnimationGroup[], step: number | null) {
  if (step === null) return new Set<string>();
  const hidden = initiallyHidden(groups.flatMap(g => g.cues.map(c => c.item)));
  for (const group of groups.slice(0, step)) {
    for (const { item } of [...group.cues].sort((a, b) => a.start - b.start)) {
      const category = effects[item.effect][0];
      if (category === '进入') hidden.delete(item.blockId);
      if (category === '退出') hidden.add(item.blockId);
    }
  }
  return hidden;
}

/** Deleting a trigger keeps the affected animation accessible on the next ordinary click. */
export function withSlideBlocks(frame: SlideFrame, blocks: SlideBlock[]): SlideFrame {
  if (!frame.animations || blocks.length >= frame.blocks.length) return { ...frame, blocks };
  const ids = new Set(blocks.map(b => b.id));
  const animations = frame.animations.filter(a => ids.has(a.blockId)).map(a =>
    a.trigger === 'object' && !ids.has(a.sourceId ?? '') ? { ...a, trigger: 'click' as const, sourceId: undefined } : a);
  return { ...frame, blocks, animations };
}

export function cloneSlideFrame(src: SlideFrame): SlideFrame {
  const stamp = Date.now().toString(36);
  const ids = new Map(src.blocks.map((b, i) => [b.id, 'blk-' + stamp + '-' + i]));
  const copy = structuredClone(src);
  copy.id = 'frame-' + stamp;
  copy.title += ' (副本)';
  for (const b of copy.blocks) b.id = ids.get(b.id)!;
  if (copy.animations) copy.animations = uniqueDirections(copy.animations);
  for (const a of copy.animations ?? []) {
    a.blockId = ids.get(a.blockId) ?? a.blockId;
    if (a.sourceId) a.sourceId = ids.get(a.sourceId);
  }
  return copy;
}

export function recordedTimings(items: SlideAnimation[], clicks: number[], groups?: AnimationGroup[]): SlideAnimation[] {
  let idx = 0;
  const starts = groups && new Map(groups.filter(g => g.trigger === 'click').map(g => [g.cues[0].index, g.cues[0].start]));
  return items.map((item, i) => {
    if ((starts ? !starts.has(i) : item.trigger !== 'click') || idx >= clicks.length) return item;
    return { ...item, trigger: 'load', sourceId: undefined, delayMs: (starts?.get(i) ?? item.delayMs) + clicks[idx++] };
  });
}
