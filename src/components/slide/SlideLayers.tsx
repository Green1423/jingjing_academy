import { useRef } from 'react';
import { ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpToLine, Eye, EyeOff, GripVertical, Group, Lock, LockOpen } from 'lucide-react';
import type { SlideFrame } from '@/types/models';
import { dropLayers, toggleLayerSelection } from '@/utils/slideLayers';
import { blockLabel } from '@/utils/slideAnimations';
import type { SlideHome } from './useSlideHome';
import type { UpdateActiveFrameBlocks } from './slideEditorTypes';

const controls = [
  ['front', '置于顶层', ArrowUpToLine], ['forward', '上移一层', ArrowUp],
  ['backward', '下移一层', ArrowDown], ['back', '置于底层', ArrowDownToLine],
] as const;
const button = 'grid size-8 shrink-0 place-items-center rounded-lg hover:bg-[var(--md-sys-color-surface-container-highest)] disabled:opacity-40';

export function SlideLayers({ frame, home, onEdit, update }: {
  frame: SlideFrame; home: SlideHome; onEdit: () => void; update: UpdateActiveFrameBlocks;
}) {
  const dragging = useRef<string | null>(null);
  const { selectedIds } = home;
  const move = (to: string) => {
    const from = dragging.current;
    dragging.current = null;
    if (!from) return;
    const next = dropLayers(frame.blocks, selectedIds, from, to);
    if (next !== frame.blocks) update(() => next);
  };
  return <div data-testid="slide-layer-pane" className="space-y-2">
    <div className="flex items-center justify-between gap-1 text-xs">
      <span className="text-[var(--md-sys-color-on-surface-variant)]">{frame.blocks.length} 个对象</span>
      <div className="flex" role="group" aria-label="调整层级">
        {controls.map(([order, label, Icon]) => <button key={order} type="button" aria-label={label} title={label}
          className={button} disabled={!home.selected} onClick={() => home.arrange(order)}><Icon size={16}/></button>)}
      </div>
    </div>
    <ol aria-label="从顶层到底层" className="space-y-1">
      {frame.blocks.map((block, index) => {
        const selected = selectedIds.has(block.id);
        const name = blockLabel(block, index);
        const eye = block.hidden ? '显示对象' : '隐藏对象';
        const lock = block.locked ? '解锁对象' : '锁定对象';
        return <li key={block.id} data-slide-layer={block.id} onDragOver={e => { if (dragging.current) e.preventDefault(); }}
          onDrop={e => { e.preventDefault(); move(block.id); }}
          className={'flex min-w-0 items-center rounded-xl px-1 py-1 text-xs ' + (selected
            ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
            : 'bg-[var(--md-sys-color-surface-container)]')}>
          <span draggable={!block.locked} title="拖动调整层级" className="p-1 cursor-grab"
            onDragStart={e => { dragging.current = block.id; e.dataTransfer.effectAllowed = 'move'; }}
            onDragEnd={() => { dragging.current = null; }}><GripVertical size={14}/></span>
          <button type="button" title={name} aria-pressed={selected} disabled={block.hidden || block.locked}
            className="flex h-8 min-w-0 flex-1 items-center gap-1 text-left disabled:opacity-50"
            onClick={e => {
              if (e.ctrlKey || e.metaKey || e.shiftKey) {
                home.selectMany(toggleLayerSelection(frame.blocks, selectedIds, block));
              } else home.onPick(block.id);
            }} onDoubleClick={onEdit}>
            {block.groupId && <Group size={13} aria-label="已组合" className="shrink-0"/>}
            <span className="truncate">{name}</span>
          </button>
          <button type="button" className={button} aria-label={eye} title={eye}
            onClick={() => home.setLayers(new Set([block.id]), { hidden: !block.hidden })}>
            {block.hidden ? <EyeOff size={16}/> : <Eye size={16}/>}
          </button>
          <button type="button" className={button} aria-label={lock} title={lock}
            onClick={() => home.setLayers(new Set([block.id]), { locked: !block.locked })}>
            {block.locked ? <Lock size={16}/> : <LockOpen size={16}/>}
          </button>
        </li>;
      }).reverse()}
    </ol>
  </div>;
}
