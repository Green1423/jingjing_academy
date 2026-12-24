import type { SlideFrame, SlideTransition } from '@/types/models';

export type TransitionEffect = SlideTransition['effect'];

export const transitionLabels = {
  none: '无', fade: '淡入/淡出', push: '推入', wipe: '擦除', split: '分割',
  cut: '切入', randomBars: '随机线条', shape: '形状', uncover: '揭开',
  cover: '覆盖', flash: '闪光', zoom: '缩放',
} satisfies Record<Exclude<TransitionEffect, 'morph' | 'reveal'>, string>;

// Keep legacy playback intact until the author explicitly replaces the effect.
export function galleryEffect(effect: TransitionEffect) {
  return effect === 'morph' || effect === 'reveal' ? 'fade' : effect;
}

// Pages authored before transitions were configurable used a 260 ms push.
const legacy: SlideTransition = { effect: 'push', durationMs: 260 };

export function transitionOf(frame?: SlideFrame) {
  return frame?.transition ?? legacy;
}

export function sameTransition(frame: SlideFrame, value: SlideTransition) {
  const t = transitionOf(frame);
  return t.effect === value.effect && t.durationMs === value.durationMs;
}

/** Match persistent objects first, then unchanged content (copies receive fresh block ids). */
export function morphPairs(from: SlideFrame, to: SlideFrame) {
  const byId = new Map(from.blocks.map(b => [b.id, b]));
  const matches = new Map<string, SlideFrame['blocks'][number]>();
  for (const b of to.blocks) {
    const old = byId.get(b.id);
    if (old?.content.kind === b.content.kind) {
      matches.set(b.id, old);
      byId.delete(b.id);
    }
  }
  const text = (b: SlideFrame['blocks'][number]) => {
    const c = b.content;
    return c.kind === 'text' ? c.markdown : c.kind === 'image' ? c.src : undefined;
  };
  const remaining = [...byId.values()];
  for (const b of to.blocks) {
    if (matches.has(b.id)) continue;
    const key = text(b);
    if (!key) continue;
    const i = remaining.findIndex(old => old.content.kind === b.content.kind && text(old) === key);
    if (i >= 0) matches.set(b.id, remaining.splice(i, 1)[0]);
  }
  return matches;
}
