import { useSlideGallery } from './useSlideGallery';
import { CheckCheck, ChevronLeft, ChevronRight, Clock3, MonitorPlay } from 'lucide-react';
import type { SlideFrame, SlideTransition } from '@/types/models';
import { galleryEffect, sameTransition, transitionLabels, transitionOf } from '@/utils/slideTransitions';
import { SlideTiming } from './SlideTiming';

type TransitionEffect = keyof typeof transitionLabels;
const effects = Object.keys(transitionLabels) as TransitionEffect[];

/** A miniature before/after diagram for each transition. */
function TransitionIcon({ effect }: { effect: TransitionEffect }) {
  const overlap = effect === 'fade' || effect === 'cut';
  const left = <path d="M24 12H12m5-5-5 5 5 5" />;
  const symbol = {
    none: null,
    fade: <rect x="11" y="8" width="23" height="15" fill="currentColor" fillOpacity=".45" />,
    push: <><path d="M4 15h28v7H4z" fill="currentColor" opacity=".5" /><path d="M18 18V6m-5 5 5-5 5 5" /></>,
    wipe: <><path d="M26 3h6v18h-6z" fill="currentColor" />{left}</>,
    split: <path d="M16 12H7l4-4m-4 4 4 4m9-4h9l-4-4m4 4-4 4" />,
    cut: <path d="M3 3h23v14H3z" fill="currentColor" />,
    randomBars: <path d="M8 4v16m5-13v13m4-16v16m6-16v12m4-12v16" strokeWidth="2.6" />,
    shape: <circle cx="18" cy="12" r="6.5" strokeWidth="3" />,
    uncover: <><path d="M25 3v18M30 3v18" />{left}</>,
    cover: <><path d="M10 3h22v18H10z" fill="currentColor" opacity=".55" />{left}</>,
    flash: <path d="m18 4 2 5 5-2-3 4 6 2-6 1 2 5-5-3-2 5-1-6-6 2 4-4-6-2 6-1-1-5 4 4z" fill="currentColor" />,
    zoom: <path d="M20 10l6-5m-6 0h6v5m-10 4-6 5m6 0h-6v-5" />,
  };
  return <svg viewBox="0 0 36 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5"
    strokeLinejoin="round" strokeLinecap="round">
    <rect x="3" y="2" width={overlap ? 23 : 30} height={overlap ? 15 : 20} rx="1"
      fill="currentColor" fillOpacity={effect === 'none' ? 0 : 0.14} stroke="var(--md-sys-color-outline)" />
    {symbol[effect]}
  </svg>;
}

interface Props {
  frame?: SlideFrame;
  frames: SlideFrame[];
  onChange: (value: SlideTransition) => void;
  onPreview: () => void;
  onApply: () => void;
}

export function SlideTransitionRibbon({ frame, frames, onChange, onPreview, onApply }: Props) {
  const value = transitionOf(frame);
  const { durationMs } = value;
  const effect = galleryEffect(value.effect);
  const list = useSlideGallery(effects.length, effect, frame?.id);
  const scroll = (direction: number) => {
    const el = list.current;
    if (el) el.scrollLeft += direction * Math.max(60, el.clientWidth - 48);
  };
  return <fieldset disabled={!frame} className="slide-transitions" data-testid="slide-transitions">
    <button type="button" className="slide-command slide-transition-tile" aria-label="预览切换"
      title="预览切换" onClick={onPreview} disabled={effect === 'none' || !durationMs}>
      <MonitorPlay aria-hidden="true" />预览
    </button>
    <div className="slide-transition-gallery" role="group" aria-label="切换到此幻灯片">
      <button type="button" className="slide-command slide-gallery-scroll" aria-label="向左浏览切换效果"
        onClick={() => scroll(-1)}><ChevronLeft aria-hidden="true" /></button>
      <div ref={list} className="slide-transition-list">
        {effects.map(id => <button type="button" key={id} className="slide-command slide-transition-tile"
          aria-pressed={id === effect} aria-label={transitionLabels[id]} title={transitionLabels[id]}
          onClick={() => {
            if (id !== value.effect) {
              onChange({ effect: id, durationMs });
            }
            onPreview();
          }}>
          <TransitionIcon effect={id} />{transitionLabels[id]}
        </button>)}
      </div>
      <button type="button" className="slide-command slide-gallery-scroll" aria-label="向右浏览切换效果"
        onClick={() => scroll(1)}><ChevronRight aria-hidden="true" /></button>
      <small>切换到此幻灯片</small>
    </div>
    <div className="slide-transition-timing">
      <fieldset disabled={effect === 'none'}>
        <Clock3 size={15} aria-hidden="true" />
        <SlideTiming key={frame?.id} title="持续时间（秒）" value={durationMs}
          onChange={ms => onChange({ ...value, durationMs: ms })} />
      </fieldset>
      <button type="button" className="slide-command" aria-label="应用到所有页面"
        title="将切换效果和持续时间应用到全部页面" onClick={onApply}
        disabled={frames.every(f => sameTransition(f, value))}>
        <CheckCheck size={16} aria-hidden="true" />应用到全部
      </button>
    </div>
  </fieldset>;
}
