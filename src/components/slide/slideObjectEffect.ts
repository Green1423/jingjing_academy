import type { SlideEffect } from '@/types/models';
import { effects } from '@/utils/slideAnimations';

const svgNamespace = 'http://www.w3.org/2000/svg';
let nextClip = 0;
type Mask = 'split' | 'wipe' | 'shape' | 'wheel' | 'randomBars';

// Static clipping region. Only the transforms of the shapes inside it are animated.
function revealMask(el: HTMLElement, kind: Mask, entering: boolean, duration: number) {
  const svg = document.createElementNS(svgNamespace, 'svg');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.style.position = 'absolute';
  svg.setAttribute('aria-hidden', 'true');
  const clip = document.createElementNS(svgNamespace, 'clipPath');
  clip.id = 'slide-object-clip-' + ++nextClip;
  clip.setAttribute('clipPathUnits', 'objectBoundingBox');
  svg.append(clip);
  const oldClip = el.style.clipPath;
  const count = kind === 'wheel' ? 36 : kind === 'randomBars' ? 18 : 1;
  const tracks: Animation[] = [];
  const corner = (n: number) => {
    const a = n * Math.PI * 2 / count;
    return (.5 + Math.sin(a)) + ' ' + (.5 - Math.cos(a));
  };
  for (let i = 0; i < count; i++) {
    const radial = kind === 'wheel' || kind === 'shape';
    const part = document.createElementNS(svgNamespace, 'path');
    // A small overlap prevents seams between adjacent sectors or bars.
    const d = kind === 'wheel' ? 'M.5 .5L' + corner(i - .01) + ' ' + corner(i + 1.01) + 'Z'
      : kind === 'shape' ? 'M-.21 .5a.71 .71 0 1 0 1.42 0a.71 .71 0 1 0 -1.42 0'
      : 'M0 ' + i / count + 'h1v' + (1 / count + .001) + 'h-1Z';
    part.setAttribute('d', d);
    part.style.transformOrigin = kind === 'wheel' ? '.5px .5px' : kind === 'wipe' ? 'left center' : 'center';
    if (kind !== 'wheel') part.style.transformBox = 'fill-box';
    clip.append(part);
    const start = kind === 'wheel' ? i / count : kind === 'randomBars' ? ((i * 7) % count) / 30 : 0;
    const end = kind === 'wheel' ? (i + 1) / count : 1;
    const closed = radial ? 'scale(0)' : 'scaleX(0)';
    const from = entering ? closed : 'none', to = entering ? 'none' : closed;
    tracks.push(part.animate([
      { transform: from, offset: 0 }, { transform: from, offset: start },
      { transform: to, offset: end }, { transform: to, offset: 1 },
    ], { duration, easing: 'linear', fill: 'both' }));
  }
  document.body.append(svg);
  el.style.clipPath = 'url(#' + clip.id + ')';
  return () => {
    tracks.forEach(track => track.cancel());
    el.style.clipPath = oldClip;
    svg.remove();
  };
}

/** Animate one entrance or exit. Visibility, hit testing and the final state belong to the player. */
export function playObjectEffect(el: HTMLElement, effect: SlideEffect, duration: number) {
  const [group, , kind] = effects[effect];
  if (!duration || kind === 'appear') return;
  const entering = group === '进入';
  let cleanup: (() => void) | undefined;
  let transforms: string[] = [];
  let fade = true;
  switch (kind) {
    case 'split': case 'wipe': case 'shape': case 'wheel': case 'randomBars':
      cleanup = revealMask(el, kind, entering, duration);
      fade = false;
      break;
    case 'fly':
      transforms = ['translateY(' + (entering ? 1080 - el.offsetTop : -el.offsetTop - el.offsetHeight) + 'px)', 'none'];
      fade = false;
      break;
    case 'float': transforms = ['translateY(56px)', 'none']; break;
    case 'flip':
      transforms = entering ? ['perspective(1200px) rotateY(-100deg) scale(.15)', 'perspective(1200px) rotateY(0deg) scale(1)']
        : ['rotate(360deg) scale(.05)', 'rotate(0deg) scale(1)'];
      break;
    case 'zoom': transforms = ['scale(.6)', 'none']; break;
    case 'rotate': transforms = ['rotate(-360deg)', 'rotate(0deg)']; break;
    case 'bounce':
      transforms = ['translateY(-160px)', 'translateY(0)', 'translateY(-65px)', 'translateY(0)', 'translateY(-18px)', 'none'];
      break;
  }
  // An exiting element is already inert and has a base opacity of zero. Hold it visible during the mask.
  const opacity = fade ? [0, 1] : [1, 1];
  const easing = kind === 'bounce' ? 'linear' : 'cubic-bezier(.25,0,.25,1)';
  const clock = el.animate({ opacity: entering ? opacity : opacity.reverse() }, { duration, easing });
  const motion = transforms.length ? el.animate({ transform: entering ? transforms : transforms.reverse() },
    { duration, easing, composite: 'add' }) : undefined;
  return { clock, cancel() {
    clock.onfinish = null;
    clock.cancel();
    motion?.cancel();
    cleanup?.();
  } };
}
