import type { SlideAnimation } from '@/types/models';
import { effects, initiallyHidden, type AnimationGroup } from '@/utils/slideAnimations';
import { playObjectEffect } from './slideObjectEffect';
import { prefersReducedMotion } from '@/utils/motion';

export type PlaybackMode = 'show' | 'preview' | 'record';

const transforms = {
  pulse: ['none', 'scale(1.12)', 'none'],
  rock: ['none', 'rotate(-6deg)', 'rotate(5deg)', 'none'], spin: ['rotate(0deg)', 'rotate(360deg)'],
};

function keyframes(item: SlideAnimation): Keyframe[] {
  const { effect, dx = 200, dy = 0 } = item;
  if (effect === 'move' || effect === 'arc') {
    const points = effect === 'arc' ? Array.from({ length: 17 }, (_, i) => i / 16) : [0, 1];
    return points.map(t => ({
      transform: 'translate(' + dx * t + 'px,' + (dy * t - Math.sin(Math.PI * t) * 120) + 'px)',
    }));
  }
  if (effect === 'pulse' || effect === 'rock' || effect === 'spin') return transforms[effect].map(transform => ({ transform }));
  return [];
}

function visibility(el: HTMLElement, visible: boolean) {
  el.style.opacity = visible ? '1' : '0';
  el.style.pointerEvents = visible ? '' : 'none';
  el.inert = !visible;
}

/** One lifetime per projected page. Playback never writes to the document. */
export function createSlidePlayer(
  root: HTMLElement, groups: AnimationGroup[],
  mode: PlaybackMode, backwards: boolean, update: (count: number, sentence: number) => void,
) {
  const blocks = new Map(Array.from(root.querySelectorAll<HTMLElement>('[data-slide-object]'),
    el => [el.dataset.slideObject!, el]));
  const hidden = initiallyHidden(groups.flatMap(g => g.cues.map(c => c.item)));
  const timers = new Set<number>();
  const animations = new Set<Animation>();
  const active = new Map<HTMLElement, NonNullable<ReturnType<typeof playObjectEffect>>>();
  const history: AnimationGroup[][] = [];
  const played = new Set<AnimationGroup>();
  const clicks: number[] = [];
  const startTime = performance.now();
  let sentence = 0;
  const later = (delay: number, run: () => void) => {
    if (!delay) return run();
    const id = window.setTimeout(() => { timers.delete(id); run(); }, delay);
    timers.add(id);
  };
  function apply(item: SlideAnimation, instant: boolean) {
    const el = blocks.get(item.blockId);
    if (!el) return;
    el.dataset.lastEffect = item.effect;
    const category = effects[item.effect][0];
    const duration = instant || prefersReducedMotion() || document.documentElement.hasAttribute('data-jj-capturing')
      ? 0 : item.durationMs;
    if (category === '进入' || category === '退出') {
      active.get(el)?.cancel();
      active.delete(el);
      visibility(el, category === '进入');
      const effect = playObjectEffect(el, item.effect, duration);
      if (effect) {
        active.set(el, effect);
        effect.clock.onfinish = () => {
          if (active.get(el) !== effect) return;
          active.delete(el);
          effect.cancel();
        };
      }
      return;
    }
    const path = category === '动作路径';
    if (!duration && !path) return;
    const animation = el.animate(keyframes(item), {
      duration, easing: path ? 'ease-in-out' : 'cubic-bezier(0.2, 0, 0, 1)',
      // Preserve accumulated path positions across subsequent emphasis and fades.
      composite: 'add', fill: path ? 'forwards' : 'none',
    });
    animations.add(animation);
    if (!path) animation.onfinish = () => animations.delete(animation);
    if (!duration) animation.finish();
  }
  function stopObjectEffects() {
    active.forEach(effect => effect.cancel());
    active.clear();
  }
  function cancel() {
    timers.forEach(id => window.clearTimeout(id));
    timers.clear();
    animations.forEach(a => a.cancel());
    animations.clear();
    stopObjectEffects();
  }
  function reset() {
    cancel();
    played.clear();
    for (const [id, el] of blocks) {
      visibility(el, !hidden.has(id));
      delete el.dataset.lastEffect;
    }
  }
  function run(batch: AnimationGroup[], instant = false) {
    batch.forEach(g => played.add(g));
    // Restore the final state in playback order even for simultaneous, delayed cues.
    const cues = batch.flatMap(g => g.cues).sort((a, b) => a.start - b.start);
    for (const { item, start } of cues) later(instant ? 0 : start, () => apply(item, instant));
    update(played.size, sentence);
  }
  function fire(batch: AnimationGroup[], instant = false) {
    const pending = batch.filter(g => !played.has(g));
    if (!pending.length) return false;
    history.push(pending);
    run(pending, instant);
    return true;
  }
  function restore() {
    reset();
    run(groups.filter(g => g.trigger === 'load'), true);
    for (const batch of history) run(batch, true);
  }
  function seek(n: number) {
    if (n === sentence || n < 1) return;
    if (n < sentence) {
      for (let i = history.length - 1; i >= 0; i--) {
        if (history[i].some(g => g.trigger === 'sentence' && g.sentence! >= n)) history.splice(i, 1);
      }
      restore();
    }
    sentence = n;
    const cues = groups.filter(g => g.trigger === 'sentence' && !played.has(g));
    for (const prior of [...new Set(cues.map(g => g.sentence!).filter(s => s < n))].sort((a,b) => a-b)) {
      fire(cues.filter(g => g.sentence === prior), true);
    }
    fire(cues.filter(g => g.sentence === n));
    update(played.size, sentence);
  }
  function next(includeSentences: boolean) {
    const click = groups.find(g => g.trigger === 'click' && !played.has(g));
    const upcoming = groups.filter(g => g.trigger === 'sentence' && !played.has(g));
    if (includeSentences && upcoming.length && (!click || groups.indexOf(upcoming[0]) < groups.indexOf(click))) {
      seek(Math.min(...upcoming.map(g => g.sentence!)));
      return true;
    }
    if (click) {
      clicks.push(Math.round(performance.now() - startTime));
      return fire([click]);
    }
    return false;
  }
  function back() {
    const last = history.pop();
    if (!last) return false;
    if (last.some(g => g.trigger === 'click')) clicks.pop();
    sentence = Math.max(0, ...history.flat().map(g => g.trigger === 'sentence' ? g.sentence! : 0));
    restore();
    return true;
  }
  function preview() {
    let clock = 0;
    const remaining = new Set(groups);
    for (const group of remaining) {
      const batch = group.trigger === 'click' ? [group] : [...remaining].filter(g =>
        g.trigger === group.trigger && (g.trigger !== 'object' || g.sourceId === group.sourceId) &&
        (g.trigger !== 'sentence' || g.sentence === group.sentence));
      batch.forEach(g => remaining.delete(g));
      later(clock, () => {
        if (group.trigger === 'sentence') sentence = group.sentence!;
        fire(batch);
      });
      clock += Math.max(...batch.map(g => g.end)) + 300;
    }
  }

  reset();
  if (mode === 'preview') preview();
  else {
    run(groups.filter(g => g.trigger === 'load'), backwards);
    if (backwards) {
      for (const g of groups) if (g.trigger === 'click') fire([g], true);
    }
  }
  const observer = new MutationObserver(() => {
    if (document.documentElement.hasAttribute('data-jj-capturing') || prefersReducedMotion()) {
      stopObjectEffects();
      animations.forEach(a => a.finish());
    }
  });
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-jj-capturing', 'data-motion'] });
  return {
    next, back, seek, clicks,
    visibleBlockIds: () => new Set([...blocks].filter(([, el]) => !el.inert).map(([id]) => id)),
    object: (id: string) => fire(groups.filter(g => g.trigger === 'object' && g.sourceId === id)),
    legacyFocus(id: string | null) {
      const idx = groups.findIndex(g => g.cues.some(c => c.item.blockId === id));
      history.length = 0;
      reset();
      for (const g of groups.slice(0, idx < 0 ? groups.length : idx + 1)) fire([g], true);
    },
    dispose() { observer.disconnect(); cancel(); },
  };
}
