import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { GripVertical } from 'lucide-react';
import type { SlideAnimation, SlideFrame } from '@/types/models';
import { animationGroups, draggedTime, effects, timelineSpan, triggers } from '@/utils/slideAnimations';
import type { SlideAnimationEditor } from './useSlideAnimationEditor';

interface Props {
  editor: SlideAnimationEditor;
  frame: SlideFrame;
  labels: Map<string, string>;
  sentences: string[];
}
type TimingKey = 'delayMs' | 'durationMs';
type Preview = { index: number; field: TimingKey | 'order'; value: number };
interface Drag extends Preview {
  pointer: number;
  origin: number;
  width: number;
  owner: HTMLElement;
}
const seconds = (ms: number) => String(ms / 1000);
const shortTrigger = { click: '单击', load: '入页', with: '与上项同时', after: '上项之后' };

export function SlideAnimationTimeline({ editor, frame, labels, sentences }: Props) {
  const { items, groups, select, editAt, reorder } = editor;
  const [preview, setPreview] = useState<Preview>();
  const drag = useRef<Drag | undefined>(undefined);
  const raf = useRef<number | undefined>(undefined);
  const table = useRef<HTMLDivElement>(null);
  const span = timelineSpan(groups);
  const pct = (ms: number) => Math.min(100, ms / span * 100) + '%';
  // Recompute linked starts with the playback clock, keeping the ruler fixed throughout a drag.
  const shown = preview && preview.field !== 'order' ? animationGroups(items.map((a, i) =>
    i === preview.index ? { ...a, [preview.field]: preview.value } : a), frame) : groups;
  function cancel() {
    const d = drag.current;
    drag.current = undefined;
    if (raf.current !== undefined) cancelAnimationFrame(raf.current);
    raf.current = undefined;
    if (d?.owner.hasPointerCapture(d.pointer)) d.owner.releasePointerCapture(d.pointer);
    setPreview(undefined);
  }
  useLayoutEffect(() => {
    const escape = (e: globalThis.KeyboardEvent) => {
      if (drag.current && e.key === 'Escape') {
        e.preventDefault();
        cancel();
      }
    };
    window.addEventListener('blur', cancel);
    window.addEventListener('keydown', escape, true);
    return () => {
      window.removeEventListener('blur', cancel);
      window.removeEventListener('keydown', escape, true);
      cancel();
    };
  }, [items]);
  function update(d: Drag, e: PointerEvent) {
    if (d.field === 'order') {
      const row = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-cue-index]');
      if (row && table.current?.contains(row)) d.value = Number(row.dataset.cueIndex);
    } else {
      d.value = draggedTime(items[d.index][d.field], e.clientX - d.origin, d.width, span);
    }
  }
  function bind(index: number, field: Preview['field']) {
    const abort = (e: PointerEvent) => { if (drag.current?.pointer === e.pointerId) cancel(); };
    return {
      onPointerDown(e: PointerEvent<HTMLElement>) {
        if (drag.current || e.button !== 0 || !e.isPrimary) return;
        const owner = e.currentTarget;
        owner.setPointerCapture(e.pointerId);
        drag.current = { index, field, owner, pointer: e.pointerId, origin: e.clientX,
          width: owner.parentElement!.getBoundingClientRect().width,
          value: field === 'order' ? index : items[index][field] };
        select(index);
      },
      onPointerMove(e: PointerEvent) {
        const d = drag.current;
        if (!d || d.pointer !== e.pointerId) return;
        update(d, e);
        if (raf.current === undefined) raf.current = requestAnimationFrame(() => {
          raf.current = undefined;
          if (drag.current === d) setPreview({ index, field, value: d.value });
        });
      },
      onPointerUp(e: PointerEvent) {
        const d = drag.current;
        if (!d || d.pointer !== e.pointerId) return;
        update(d, e);
        cancel();
        if (field === 'order') reorder(index, d.value);
        else if (d.value !== items[index][field]) editAt(index, { [field]: d.value });
      },
      onPointerCancel: abort, onLostPointerCapture: abort,
    };
  }
  function slider(index: number, field: TimingKey, item: SlideAnimation) {
    const value = item[field];
    const label = field === 'delayMs' ? '延迟' : '时长';
    return {
      ...bind(index, field), role: 'slider', tabIndex: 0,
      'aria-label': '动画 ' + (index + 1) + ' ' + label,
      'aria-valuemin': 0, 'aria-valuemax': 2147483647, 'aria-valuenow': value,
      'aria-valuetext': seconds(value) + ' 秒',
      title: '左右拖动调整' + label + '，方向键微调 0.05 秒',
      onKeyDown(e: KeyboardEvent) {
        const offset = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1
          : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0;
        if (!offset && e.key !== 'Home' && e.key !== 'End') return;
        e.preventDefault();
        const next = offset ? Math.max(0, Math.min(2147483647, value + offset * (e.shiftKey ? 500 : 50)))
          : e.key === 'Home' ? 0 : Math.min(2147483647, span);
        select(index);
        if (next !== value) editAt(index, { [field]: next });
      },
    };
  }
  function trigger(item: SlideAnimation) {
    if (item.trigger === 'sentence') {
      const n = item.sentence ?? 0;
      return (sentences[n - 1] ? '' : '⚠ 缺少') + '第 ' + n + ' 句';
    }
    if (item.trigger === 'object') return '点 ' + (labels.get(item.sourceId ?? '') ?? '⚠ 缺少对象');
    return shortTrigger[item.trigger];
  }
  return <section aria-label="动画时间表" data-testid="slide-timeline" className="slide-timeline">
    <div className="flex items-center justify-between pb-1">
      <b>时间表</b><span>从各自触发时刻起算（秒）</span>
    </div>
    <div className="slide-timeline-rows" ref={table}>
      <div className="slide-ruler"><span>触发方式</span><div>{[0,1,2,3,4].map(tick =>
        <span key={tick}>{seconds(span * tick / 4)}</span>)}</div></div>
      {!items.length && <div className="p-3 text-center">选择对象后设置进入或退出动画</div>}
      {shown.flatMap(group => group.cues.map(({ item, index, start }) => {
        const [kind, name] = effects[item.effect];
        const label = (index + 1) + ' · ' + labels.get(item.blockId)?.replace(/^\d+ · /, '');
        const timing = seconds(start) + ' – ' + seconds(start + item.durationMs);
        const active = index === editor.index;
        const drop = preview?.field === 'order' && index === preview.value && preview.index !== index;
        return <div key={index} data-cue-index={index} data-kind={kind} data-selected={active}
          data-drop={drop ? preview.index > index ? 'before' : 'after' : undefined} className="slide-cue"
          onKeyDown={e => {
            // The editor's global Delete shortcut removes the whole object.
            if (e.key === 'Delete' || e.key === 'Backspace') {
              e.preventDefault();
              if (!e.repeat && !drag.current) editor.remove(index);
            }
          }}>
          <button type="button" className="slide-cue-grip" aria-label={'移动动画 ' + (index + 1)}
            title="上下拖动调整顺序" {...bind(index, 'order')} disabled={items.length === 1}
            onClick={e => { if (e.detail === 0) select(index); }} onKeyDown={e => {
              if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
              e.preventDefault();
              select(index);
              const next = index + (e.key === 'ArrowUp' ? -1 : 1);
              reorder(index, next);
              table.current?.querySelector<HTMLButtonElement>('[data-cue-index="' + next + '"] .slide-cue-grip')?.focus();
            }}><GripVertical aria-hidden="true" size={15} /></button>
          <button type="button" className="slide-cue-info" data-testid={'slide-cue-' + index}
            title={label + ' · ' + kind + ' · ' + name + ' · ' + triggers[item.trigger] + ' · ' + timing + ' 秒'}
            aria-pressed={active} onClick={() => select(index)}>
            <span className="truncate">{label}</span>
            <b>{kind} · {name}</b>
            <span>{timing}</span>
          </button>
          <span className="truncate" title={trigger(item)}>
            {index === 0 && (item.trigger === 'with' || item.trigger === 'after') ? '入页' : trigger(item)}
          </span>
          <div className="slide-cue-track">
            <div {...slider(index, 'delayMs', item)} className="slide-cue-bar"
              style={{ left: pct(start), width: pct(Math.min(item.durationMs, span - start)) }} />
            <div {...slider(index, 'durationMs', item)} className="slide-cue-end"
              style={{ left: pct(start + item.durationMs) }} />
          </div>
        </div>;
      }))}
    </div>
  </section>;
}
