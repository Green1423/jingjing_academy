import { SlideAnimationTimeline } from './SlideAnimationTimeline';
import { SlideTiming as Timing } from './SlideTiming';
import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import type { SlideAnimationEditor } from './useSlideAnimationEditor';
import type { SlideEffect, SlideFrame, SlideTrigger } from '@/types/models';
import { slideSentences } from '@/utils/narration';
import { blockLabel, effects, effectIds, entrances, exits, triggers } from '@/utils/slideAnimations';

const field = 'mt-1 block h-8 min-w-0 w-full rounded-lg bg-[var(--md-sys-color-surface-container)] px-2 text-xs text-[var(--md-sys-color-on-surface)] border border-[var(--md-sys-color-outline-variant)]';
const button = 'inline-flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 hover:bg-[var(--md-sys-color-surface-container-high)] disabled:opacity-40';
const extras = effectIds.filter(k => effects[k][0] === '强调' || effects[k][0] === '动作路径');
const primary = 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]';
export function SlideAnimationPanel({ frame, editor, stepNarration }: { frame: SlideFrame; editor: SlideAnimationEditor; stepNarration?: string }) {
  const { items, target, onSelect, index, current, edit, setTrigger, move, choose, extra, remove } = editor;
  const sentences = useMemo(() => slideSentences(stepNarration), [stepNarration]);
  const [draft, setDraft] = useState<SlideEffect>('pulse');
  const labels = useMemo(() => new Map(frame.blocks.map((b, i) => [b.id, blockLabel(b, i)])), [frame.blocks]);
  const blockOptions = Array.from(labels, ([id, name]) => <option value={id} key={id}>{name}</option>);
  const extraOptions = extras.map(k => <option key={k} value={k}>{effects[k][0]} · {effects[k][1]}</option>);
  const additional = current && extras.includes(current.effect);
  return <div className="space-y-3 text-xs" data-testid="slide-animation-pane">
    <label className="block">动画对象
      <select className={field} value={target ?? ''} onChange={e => onSelect(e.target.value)}>
        <option value="" disabled>选择幻灯片上的对象</option>{blockOptions}</select>
    </label>
    <div className="grid grid-cols-2 gap-2">
      {([['进入', entrances], ['退出', exits]] as const).map(([group, options]) =>
        <label key={group} className="min-w-0">
          <span className={group === '进入' ? 'text-[var(--md-sys-color-mastery)]' : 'text-[var(--md-sys-color-error)]'}>{group}动画</span>
          <select className={field} disabled={!target} value={editor.directions[group] ?? 'none'}
            onChange={e => choose(e.target.value as SlideEffect | 'none', group)}>
            <option value="none">无</option>
            {options.map(key => <option key={key} value={key}>{effects[key][1]}</option>)}
          </select>
        </label>)}
    </div>
    {frame.animations && frame.animations.length > items.length &&
      <p role="status">旧动画有重复。每个对象只使用第一条进入和退出，编辑动画后将按此保存。</p>}
    <SlideAnimationTimeline editor={editor} frame={frame} labels={labels} sentences={sentences} />
    {current && <div className="space-y-2 border-t border-[var(--md-sys-color-outline-variant)] pt-2" key={index}>
      <div className="flex items-center">
        <b className="mr-auto">动画 {index + 1} · {effects[current.effect][0]}</b>
        <button className={button} type="button" aria-label="上移动画" disabled={!index} onClick={() => move(-1)}><ArrowUp size={15} /></button>
        <button className={button} type="button" aria-label="下移动画" disabled={index === items.length - 1} onClick={() => move(1)}><ArrowDown size={15} /></button>
        <button type="button" className={button} aria-label="删除动画"
          onClick={() => remove(index)}><Trash2 size={15} /></button>
      </div>
      {additional && <label className="block">效果
        <select className={field} value={current.effect} onChange={e => extra(e.target.value as SlideEffect, true)}>{extraOptions}</select>
      </label>}
      <label className="block">触发方式
        <select className={field} value={current.trigger} onChange={e => setTrigger(e.target.value as SlideTrigger)}>{Object.entries(triggers).map(([key, name]) =>
          <option key={key} value={key}>{name}</option>)}</select>
      </label>
      {index === 0 && (current.trigger === 'with' || current.trigger === 'after') &&
        <div>第一项从进入页面时计时。</div>}
      {current.trigger === 'object' && <label className="block">触发对象
        <select className={field} value={current.sourceId} onChange={e => edit({ sourceId: e.target.value })}>{blockOptions}</select>
        {current.sourceId === target && effects[current.effect][0] === '进入' &&
          <span className="block pt-1 text-[var(--md-sys-color-error)]">对象尚未出现时无法单击，请选已显示的触发对象。</span>}
      </label>}
      {current.trigger === 'sentence' && <label className="block">对应讲稿
        <select className={field} value={current.sentence} onChange={e => edit({ sentence: Number(e.target.value) })}>
          {!sentences[(current.sentence ?? 0) - 1] && <option value={current.sentence}>{sentences.length ? '请重新选择 Step 讲稿中的句子' : '本页暂无 Step 讲稿'}</option>}
          {sentences.map((s, i) => <option key={i} value={i + 1}>第 {i + 1} 句 · {s}</option>)}
        </select>
        <span className="mt-1 block whitespace-pre-wrap break-words leading-relaxed">{sentences[(current.sentence ?? 0) - 1]}</span>
      </label>}
      <div className="grid grid-cols-2 gap-2">
        <Timing title="时长（秒）" value={current.durationMs} onChange={durationMs => edit({ durationMs })} />
        <Timing title="延迟（秒）" value={current.delayMs} onChange={delayMs => edit({ delayMs })} />
        {effects[current.effect][0] === '动作路径' && <>
          <Timing title="水平位移 px" pixels value={current.dx ?? 200} onChange={dx => edit({ dx })} />
          <Timing title="垂直位移 px" pixels value={current.dy ?? 0} onChange={dy => edit({ dy })} />
        </>}
      </div>
    </div>}
    <div className="flex items-center gap-1 border-t border-[var(--md-sys-color-outline-variant)] pt-2">
      <select className={field + ' mt-0 flex-1'} aria-label="新增效果" value={draft}
        onChange={e => setDraft(e.target.value as SlideEffect)}>{extraOptions}</select>
      <button type="button" disabled={!target} className={button + ' ' + primary}
        onClick={() => extra(draft)}>
        <Plus size={14} />添加动画
      </button>
    </div>
  </div>;
}
