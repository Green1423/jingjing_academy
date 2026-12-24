import { useId, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { SlideFrame, SlideTransition } from '@/types/models';
import { useReducedMotion } from '@/utils/motion';
import { morphPairs, transitionOf } from '@/utils/slideTransitions';
import { slideBlockFrameStyle } from './slideBlockStyle';
import { renderSlideBlockBody, slideBlockPaddingClass, type SlideThemeSpec } from './slidePresets';

interface Props {
  frames: SlideFrame[];
  index: number;
  scale: number;
  theme: SlideThemeSpec;
  outgoingPage?: RefObject<{ index: number; visible: Set<string> } | null>;
}

/** The live, scaled page remains mounted and interactive. Only the outgoing page is temporary. */
export function SlidePageTransition({ frames, index, scale, theme, outgoingPage }: Props) {
  const reduced = useReducedMotion();
  const [scene, setScene] = useState<{ from: number; to: number; old?: SlideFrame } | null>(null);
  const from = scene?.to === index ? scene.from : null;
  const frame = frames[index];
  const value = transitionOf(frame);
  const layer = useRef<HTMLDivElement>(null);
  const clip = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  useLayoutEffect(() => {
    if (reduced || value.effect === 'none' || !value.durationMs ||
        document.documentElement.hasAttribute('data-jj-capturing')) {
      setScene(null);
      return;
    }
    // Editor previews use the preceding slide. A show starts on a blank surface and
    // never exposes unplayed entrances or objects already hidden by an exit.
    const source = outgoingPage?.current;
    const from = !outgoingPage ? index - 1 : source && source.index !== index ? source.index : -1;
    const old = frames[from];
    setScene({ from, to: index, old: old && source
      ? { ...old, blocks: old.blocks.filter(b => source.visible.has(b.id)) } : old });
  }, [frame.id, index]);

  useLayoutEffect(() => {
    const outgoing = layer.current;
    const incoming = outgoing?.parentElement?.firstElementChild as HTMLElement | null;
    if (from === null) return;
    const finish = () => setScene(null);
    if (reduced || !outgoing || !incoming || value.effect === 'none' || !value.durationMs) {
      finish();
      return;
    }
    const animations = playTransition(outgoing, incoming, scene?.old, frame, value, from > index);
    const observer = new MutationObserver(() => {
      if (document.documentElement.hasAttribute('data-jj-capturing')) finish();
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-jj-capturing'] });
    // One clock for the entire transition, including staggered bars. Cancel all tracks on rapid navigation.
    if (animations.length) animations[0].onfinish = finish;
    else finish();
    return () => {
      observer.disconnect();
      animations.forEach(a => { a.onfinish = null; a.cancel(); });
    };
  }, [scene, index, frame.id, reduced]);

  if (from === null || reduced) return null;
  const old = scene?.old;
  const { effect } = value;
  const strips = effect === 'split' ? 2 : effect === 'randomBars' ? 18 : effect === 'wipe' ? 1 : 0;
  const clipped = strips > 0 || effect === 'shape';
  const behind = effect === 'cover' || effect === 'push' || effect === 'zoom';
  return <div ref={layer} inert aria-hidden="true" data-page-transition={effect}
    className="pointer-events-none absolute inset-0 overflow-hidden bg-jj-void"
    style={{ zIndex: behind ? -1 : 10, clipPath: clipped ? 'url(#' + clip + ')' : undefined }}>
    {clipped && <svg width="0" height="0" className="absolute">
      <defs><clipPath id={clip} clipPathUnits="objectBoundingBox">
        {effect === 'shape' ? <circle cx=".5" cy=".5" r=".71" /> :
          Array.from({ length: strips }, (_, i) => <rect key={i}
            x={effect === 'split' ? i / 2 : 0} width={effect === 'split' ? .5 : 1}
            y={effect === 'randomBars' ? i / strips : 0} height={effect === 'randomBars' ? 1 / strips + .001 : 1} />)}
      </clipPath></defs>
    </svg>}
    {old && <div className={theme.id === 'dark' ? 'slide-dark-scope' : 'slide-paper-scope'}
      style={{ position: 'absolute', width: 1920, height: 1080, transformOrigin: 'top left',
        transform: 'scale(' + scale + ')', backgroundColor: theme.bg, color: theme.text }}>
      {theme.accentBar && <div className="absolute inset-x-0 top-0 h-2.5" style={{ background: theme.accentBar }} />}
      {old.blocks.filter(b => !b.hidden).map(b => <div key={b.id} data-outgoing-block={b.id} style={slideBlockFrameStyle(b, theme)}
        className={'absolute rounded-3xl border ' + slideBlockPaddingClass(b)}>
        {renderSlideBlockBody(b, theme, from + 1)}
      </div>)}
    </div>}
    {(effect === 'flash' || effect === 'cut') && <div data-veil=""
      className={'absolute inset-0 ' + (effect === 'cut' ? 'bg-jj-void' : 'bg-[var(--md-sys-color-on-dark)]')} />}
  </div>;
}

function playTransition(outgoing: HTMLElement, incoming: HTMLElement, old: SlideFrame | undefined,
  frame: SlideFrame, { effect, durationMs }: SlideTransition, backwards: boolean) {
  const animations: Animation[] = [];
  function animate(el: Element, frames: Keyframe[], composite: CompositeOperation = 'replace') {
    animations.push(el.animate(frames, {
      duration: durationMs, easing: 'cubic-bezier(.35,0,.2,1)', fill: 'both', composite,
    }));
  }
  const direction = backwards ? -1 : 1;
  const fade = () => animate(outgoing, [{ opacity: 1 }, { opacity: 0 }]);
  switch (effect) {
    case 'push':
    case 'cover': {
      const axis = effect === 'push' ? 'Y' : 'X';
      const move = (d: number) => 'translate' + axis + '(' + d * 100 + '%)';
      // Add to the page's live viewport scale without replacing it.
      animate(incoming, [{ transform: move(direction) }, { transform: move(0) }], 'add');
      if (effect === 'push') animate(outgoing, [{ transform: move(0) }, { transform: move(-direction) }]);
      break;
    }
    case 'uncover':
      animate(outgoing, [{ transform: 'none' }, { transform: 'translateX(' + -direction * 100 + '%)' }]);
      break;
    case 'reveal':
      animate(outgoing, [{ transform: 'none', opacity: 1 }, { transform: 'scale(1.35)', opacity: 0 }]);
      break;
    case 'zoom':
      animate(incoming, [{ transform: 'translate(5%,5%) scale(.9)' }, { transform: 'none' }], 'add');
      animate(incoming, [{ opacity: 0 }, { opacity: 1 }]);
      break;
    case 'morph': {
      fade();
      if (!old) break;
      const matches = morphPairs(old, frame);
      const blocks = new Map(Array.from(incoming.querySelectorAll<HTMLElement>('[data-slide-object],[data-ctx-slide-block-id]'),
        el => [el.dataset.slideObject ?? el.dataset.ctxSlideBlockId, el]));
      const prior = new Map(Array.from(outgoing.querySelectorAll<HTMLElement>('[data-outgoing-block]'),
        el => [el.dataset.outgoingBlock, el]));
      for (const b of frame.blocks) {
        const a = matches.get(b.id), el = blocks.get(b.id);
        if (!a || !el || el.inert || !a.width || !a.height || !b.width || !b.height) continue;
        const before = prior.get(a.id);
        const delta = (x: typeof b, y: typeof b) =>
          'translate(' + (x.x - y.x + (x.width - y.width) / 2) + 'px,' +
          (x.y - y.y + (x.height - y.height) / 2) + 'px) scale(' + x.width / y.width + ',' + x.height / y.height + ')';
        animate(el, [{ transform: delta(a, b) }, { transform: 'none' }], 'add');
        if (before) animate(before, [{ transform: 'none' }, { transform: delta(b, a) }]);
      }
      break;
    }
    case 'cut':
    case 'flash':
      animate(outgoing, [{ opacity: 1 }, { opacity: 1, offset: .5 }, { opacity: 0 }]);
      animate(outgoing.querySelector('[data-veil]')!, [{ opacity: 0 }, { opacity: 1, offset: .5 }, { opacity: 1 }]);
      break;
    case 'wipe':
    case 'shape':
    case 'split':
    case 'randomBars':
      // The clip is static. Only the transforms of its SVG geometries change.
      outgoing.querySelectorAll<SVGGraphicsElement>('clipPath > *').forEach((part, i) => {
        part.style.transformBox = 'fill-box';
        part.style.transformOrigin = effect === 'shape' ? 'center'
          : (effect === 'split' ? i === 1 : !backwards) ? 'right center' : 'left center';
        const start = effect === 'randomBars' ? ((i * 7) % 18) / 30 : 0;
        animate(part, [{ transform: 'none', offset: start },
          { transform: effect === 'shape' ? 'scale(0)' : 'scaleX(0)' }]);
      });
      break;
    default: fade();
  }
  return animations;
}
