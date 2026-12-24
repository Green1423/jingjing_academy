import { useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { ChevronDown, ChevronUp, ChevronsDown, ListOrdered, Star, Timer } from 'lucide-react';
import { SafePopoverContent } from '@/components/ui/SafeMenuContent';
import type { SlideEffect, SlideFrame, SlideTrigger } from '@/types/models';
import { effects, entrances, exits, triggers } from '@/utils/slideAnimations';
import { SlideTiming } from './SlideTiming';
import { Menu } from './SlideHomeRibbon';
import type { SlideAnimationEditor } from './useSlideAnimationEditor';
import { useSlideGallery } from './useSlideGallery';

const gallery = [...entrances, ...exits];
const star = 'M16 4 19 12H28L21 17.5 24 26 16 21 8 26 11 17.5 4 12H13Z';

function EffectIcon({ id }: { id: SlideEffect | 'none' }) {
  if (id === 'none') return <Star aria-hidden="true" className="slide-effect-none" />;
  const [group, , kind] = effects[id];
  const exit = group === '退出';
  const shade = 'var(--md-sys-color-surface-container)';
  return <svg aria-hidden="true" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.6"
    strokeLinecap="round" strokeLinejoin="round" className={exit ? 'slide-effect-exit' : 'slide-effect-enter'}>
    <path d={star} fill="currentColor" fillOpacity={kind === 'appear' && exit ? .15 : .84}
      transform={kind === 'bounce' ? 'rotate(23 16 16)' : undefined} />
    {kind === 'appear' && <path d="M6 6 3 3m23 3 3-3M4 20l-3 3m27-3 3 3" />}
    {kind === 'fade' && <path d="M16 5v15L9 25l3-8-7-4h9Z" stroke="none" fill={shade} fillOpacity=".65" />}
    {kind === 'fly' && <path d={exit ? 'M9 8V3m4 3V1m6 5V1m4 7V3' : 'M12 25v5m4-6v7m4-6v5'} />}
    {kind === 'float' && <path d={exit ? 'M9 5H4m-3 4h7' : 'M12 29h8m-6-3h4'} />}
    {kind === 'split' && <path d="M16 5 13 23h6Z" fill={shade} stroke="none" />}
    {kind === 'wipe' && <path d="M2 16h28" stroke={shade} strokeWidth="3" />}
    {kind === 'shape' && <path d={star} fill={shade} stroke="none" transform="translate(8 8) scale(.5)" />}
    {kind === 'wheel' && <path d="M16 16V5l-3 7H5Z" fill={shade} stroke="none" />}
    {kind === 'randomBars' && <path d="M4 13h24M7 16h18M10 20h12M12 9h8" stroke={shade} />}
    {kind === 'flip' && <><path d="M6 10a7 7 0 0 1 9-8M2 6l4 4 3-5" />
      <path d={star} fill="currentColor" transform="translate(0 19) scale(.45)" /></>}
    {kind === 'zoom' && <><path d={star} fill={shade} transform="translate(6 6) scale(.62)" />
      <path d="M23 9 30 2m-6 0h6v6M9 23l-7 7m0-6v6h6" /></>}
    {kind === 'rotate' && <path d="M11 3C-5 6 5 10 16 10s19-5 5-7m3-2-4 2 3 3" />}
    {kind === 'bounce' && <path d="M21 24q4 1 4 6 1-9 6-10" />}
  </svg>;
}

interface Props {
  editor: SlideAnimationEditor;
  frame?: SlideFrame;
  paneOpen: boolean;
  togglePane: () => void;
  showPane: () => void;
  preview: () => void;
}

function TimingControls({ editor, showPane }: Pick<Props, 'editor' | 'showPane'>) {
  const { current, edit, setTrigger, index, items, move } = editor;
  return <fieldset className="slide-animation-timing" disabled={!current} key={index}>
    <label>开始
      <select aria-label="动画开始方式" value={current?.trigger ?? ''} onChange={e => {
        const trigger = e.target.value as SlideTrigger;
        setTrigger(trigger);
        if (trigger === 'sentence' || trigger === 'object') showPane();
      }}>
        {!current && <option value="">未选动画</option>}
        {Object.entries(triggers).map(([id, name]) => <option value={id} key={id}>{name}</option>)}
      </select>
    </label>
    <div>
      <SlideTiming title="持续时间（秒）" value={current?.durationMs ?? 0} onChange={durationMs => edit({ durationMs })} />
      <SlideTiming title="延迟（秒）" value={current?.delayMs ?? 0} onChange={delayMs => edit({ delayMs })} />
    </div>
    <div role="group" aria-label="对动画重新排序">
      <button type="button" className="slide-command" disabled={index <= 0} onClick={() => move(-1)}>
        <ChevronUp size={15} aria-hidden="true" />向前移动
      </button>
      <button type="button" className="slide-command" disabled={index >= items.length - 1} onClick={() => move(1)}>
        <ChevronDown size={15} aria-hidden="true" />向后移动
      </button>
    </div>
  </fieldset>;
}

export function SlideAnimationRibbon({ editor, frame, paneOpen, togglePane, showPane, preview }: Props) {
  const { target, current, choose } = editor;
  const [open, setOpen] = useState(false);
  const [timing, setTiming] = useState(false);
  const value = current?.effect ?? 'none';
  const list = useSlideGallery(gallery.length, value, frame?.id, 58);
  const tile = (id: SlideEffect | 'none') => {
    const title = id === 'none' ? '清除所选对象的动画' : effects[id][0] + ' · ' + effects[id][1];
    return <button key={id} type="button" className="slide-command slide-transition-tile"
      aria-label={title} title={target ? title : '请先选择幻灯片上的对象'} data-slide-effect={id}
      disabled={!target} data-active-cue={id === value}
      aria-pressed={!!target && (id === 'none' ? !current : id === editor.directions.进入 || id === editor.directions.退出)}
      onClick={() => { choose(id); setOpen(false); }}>
      <EffectIcon id={id} /><span>{id === 'none' ? '无' : id === 'flipIn' ? '翻转渐入' : effects[id][1]}</span>
    </button>;
  };
  return <fieldset className="slide-transitions slide-animations" data-testid="slide-animations" disabled={!frame}>
    <button type="button" className="slide-command slide-transition-tile" aria-label="预览本页" title="预览本页" onClick={preview}>
      <svg viewBox="0 0 32 32" stroke="currentColor" fill="none" strokeLinejoin="round" strokeWidth="1.8" aria-hidden="true">
        <path d="M16 3 19 12H28L22 16M16 21 8 26 11 17.5 4 12H13Z" /><path d="M19 17v13l11-6.5Z" fill="currentColor" />
      </svg>预览
    </button>
    <div className="slide-transition-gallery" role="group" aria-label="动画效果">
      {tile('none')}
      <div ref={list} className="slide-transition-list">{gallery.map(tile)}</div>
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger className="slide-command slide-effects-more" aria-label="展开动画效果库" title="展开动画效果库">
          <ChevronsDown aria-hidden="true" size={16} />
        </Popover.Trigger>
        <Popover.Portal>
          <SafePopoverContent data-slot="popover-content" className="slide-command-menu slide-effects-menu"
            aria-label="动画效果库" sideOffset={6} align="center">
            {!target && <p className="p-1 text-xs">请先在幻灯片或动画窗格中选择对象</p>}
            {[entrances, exits].map(group => <section key={group[0]} aria-label={effects[group[0]][0]}>
              <h3>{effects[group[0]][0]}</h3>
              <div>{group.map(tile)}</div>
            </section>)}
          </SafePopoverContent>
        </Popover.Portal>
      </Popover.Root>
      <small>{target ? '动画' : '请选择对象'}</small>
    </div>
    <button type="button" className="slide-command slide-transition-tile" aria-label="动画窗格" title="动画窗格"
      aria-pressed={paneOpen} onClick={togglePane}><ListOrdered aria-hidden="true" />动画窗格</button>
    <TimingControls key={frame?.id} editor={editor} showPane={showPane} />
    <Menu label="动画计时与排序" icon={Timer} className="slide-timing-menu" short="计时" disabled={!current}
      open={timing} onOpenChange={setTiming}>
      <TimingControls editor={editor} showPane={() => { setTiming(false); showPane(); }} />
    </Menu>
  </fieldset>;
}
