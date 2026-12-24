import { useMemo, useState, type ReactNode } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { AlignCenter, AlignJustify, AlignLeft, AlignRight, ArrowDownAZ, ArrowUpAZ, Bold, CaseSensitive,
  ClipboardPaste, Copy, Eraser, Frame, Highlighter, IndentDecrease, IndentIncrease, Italic, Layers, List,
  ListOrdered, Pilcrow, Plus, Scissors, Search, Shapes, Strikethrough, Type, Underline,
  type LucideIcon } from 'lucide-react';
import { SafePopoverContent } from '@/components/ui/SafeMenuContent';
import type { SlideDeck, SlideShape, SlideTone } from '@/types/models';
import { boxPresets, searchSlides, type Arrange, type SlideMatch } from '@/utils/slideHome';
import { CALLOUT_TONES, SLIDE_THEMES, type SlideThemeId } from './slidePresets';
import { slideFonts, textBoxStyle } from './slideBlockStyle';
import { ShapeIcon, shapes } from './SlideShape';
import type { SlideHome } from './useSlideHome';

function Tool({ label, icon: Icon, run, pressed, disabled, children }: {
  label: string; icon?: LucideIcon; run: () => void; disabled?: boolean; pressed?: boolean; children?: ReactNode;
}) {
  return <button type="button" className="slide-command" disabled={disabled} aria-label={label} title={label}
    aria-pressed={pressed} onClick={run}>{Icon && <Icon aria-hidden="true" size={16} />}{children}</button>;
}

export function Menu({ label, icon: Icon, children, disabled, short, open, onOpenChange, className }: {
  label: string; icon: LucideIcon; children: ReactNode; disabled?: boolean; short?: string;
  open?: boolean; onOpenChange?: (v: boolean) => void; className?: string;
}) {
  return <Popover.Root open={open} onOpenChange={onOpenChange}>
    <Popover.Trigger className={'slide-command ' + (className ?? '')} title={label} aria-label={label} disabled={disabled}>
      <Icon size={16} aria-hidden="true" />{short && <span className="slide-label">{short}</span>}
    </Popover.Trigger>
    <Popover.Portal>
      <SafePopoverContent data-slot="popover-content" className="slide-command-menu" align="start"
        aria-label={label} sideOffset={6}>{children}</SafePopoverContent>
    </Popover.Portal>
  </Popover.Root>;
}

function Group({ label, icon, children }: { label: string; icon: LucideIcon; children: ReactNode }) {
  return <>
    <div role="group" aria-label={label} className="slide-command-group slide-expanded">
      {children}<small>{label}</small>
    </div>
    <Menu className="slide-folded" label={label} short={label} icon={icon}>{children}</Menu>
  </>;
}

export function TextBoxPresets({ home, theme }: { home: SlideHome; theme: SlideThemeId }) {
  const { style, patch } = home;
  return <div className="space-y-1.5 text-jj-11" role="group" aria-label="文字框样式">
    <div className="font-semibold">文字框样式</div>
    <div className="grid grid-cols-2 gap-2 rounded-lg p-2" style={{ backgroundColor: SLIDE_THEMES[theme].bg }}>
      {boxPresets.map(({ label, style: s }) => {
        const pressed = style.tone === s.tone && (style.rounded ?? true) === s.rounded &&
          (style.border ?? true) === s.border && (style.fill ?? true) === s.fill;
        return <button type="button" key={label} aria-pressed={pressed}
          onClick={() => patch({ ...s, tone: s.tone })}
          className="rounded-lg border py-1.5 aria-pressed:ring-2 aria-pressed:ring-[var(--md-sys-color-primary)]"
          style={textBoxStyle(s, SLIDE_THEMES[theme])}>{label}</button>;
      })}
    </div>
    <div className="flex gap-1">
      {([['rounded', '圆角'], ['border', '边框'], ['fill', '底色']] as const).map(([key, label]) =>
        <Tool key={key} label={label} disabled={key === 'rounded' && !!style.shape}
          pressed={style[key] ?? true} run={() => patch({ [key]: style[key] === false })}>{label}</Tool>)}
    </div>
  </div>;
}

function ToneMenu({ home, field }: { home: SlideHome; field: 'ink' | 'highlight' | 'tone' }) {
  const label = { ink: '字体颜色', highlight: '文字高亮', tone: '框配色' }[field];
  return <Menu label={label} short={field === 'tone' ? label : undefined} icon={field === 'ink' ? Type : field === 'tone' ? Frame : Highlighter} disabled={!home.isText}>
    <div className="grid gap-1">
      {Object.entries(CALLOUT_TONES).map(([key, spec]) => <Popover.Close asChild key={key}>
        <button type="button" className="slide-command" aria-pressed={home.style[field] === key}
          onClick={() => home.color(field, key as SlideTone)}>
          <span className="size-3 rounded-full" style={{ backgroundColor: spec.swatch }} />{spec.label}
        </button>
      </Popover.Close>)}
      <Popover.Close className="slide-command" onClick={() => home.color(field, undefined)}>恢复默认</Popover.Close>
    </div>
  </Menu>;
}

function Font({ home: h }: { home: SlideHome }) {
  const { style: s, size, isText } = h;
  return <fieldset disabled={!isText} className="space-y-0.5">
    <div className="flex items-center">
      <select className="w-[4.75rem]" aria-label="字体" value={s.font ?? 'sans'}
        onChange={e => h.patch({ font: e.target.value as keyof typeof slideFonts })}>
        {Object.entries(slideFonts).map(([id, font]) => <option value={id} key={id}>{font[0]}</option>)}
      </select>
      <input aria-label="字号" type="number" min={8} max={200} key={size} defaultValue={size} className="w-14"
        onKeyDown={e => {
          if (e.key === 'Escape') e.currentTarget.value = String(size);
          if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
        }}
        onBlur={e => {
          const n = e.currentTarget.valueAsNumber;
          e.currentTarget.value = String(size);
          if (Number.isFinite(n) && n !== size) h.setSize(n);
        }} />
      <Tool label="增大字号" disabled={size >= 200} run={() => h.setSize(size + 2)}>A⁺</Tool>
      <Tool label="减小字号" disabled={size <= 8} run={() => h.setSize(size - 2)}>A⁻</Tool>
      <Tool label="清除格式" icon={Eraser} run={() => h.format('clear')} />
    </div>
    <div className="flex">
      <Tool label="加粗" icon={Bold} pressed={!!s.bold} run={() => h.format('bold')} />
      <Tool label="倾斜" icon={Italic} pressed={!!s.italic} run={() => h.format('italic')} />
      <Tool label="下划线" icon={Underline} pressed={!!s.underline} run={() => h.format('underline')} />
      <Tool label="文字阴影" pressed={!!s.shadow} run={() => h.patch({ shadow: !s.shadow })}><b className="drop-shadow-md">S</b></Tool>
      <Tool label="删除线" icon={Strikethrough} pressed={!!s.strike} run={() => h.format('strike')} />
      <Menu label="更改大小写" icon={CaseSensitive}>
        <Tool label="大写" icon={ArrowUpAZ} run={() => h.format('upper')}>大写</Tool>
        <Tool label="小写" icon={ArrowDownAZ} run={() => h.format('lower')}>小写</Tool>
      </Menu>
      <ToneMenu home={h} field="highlight" />
      <ToneMenu home={h} field="ink" />
    </div>
  </fieldset>;
}

function Paragraph({ home: h }: { home: SlideHome }) {
  const { style: s } = h;
  const indent = s.indent ?? 0;
  return <fieldset disabled={!h.isText} className="space-y-0.5">
    <div className="flex">
      <Tool label="项目符号" icon={List} run={() => h.format('bullet')} />
      <Tool label="编号" icon={ListOrdered} run={() => h.format('number')} />
      <Tool label="减少缩进" icon={IndentDecrease} run={() => h.patch({ indent: indent - 1 })} disabled={!indent} />
      <Tool label="增加缩进" icon={IndentIncrease} run={() => h.patch({ indent: indent + 1 })} disabled={indent >= 8} />
      <Tool label={s.vertical ? '切换为横排' : '切换为竖排'} pressed={!!s.vertical}
        run={() => h.patch({ vertical: !s.vertical })}>{s.vertical ? '横' : '竖'}</Tool>
    </div>
    <div className="flex">
      {([['left', '左对齐', AlignLeft], ['center', '居中', AlignCenter], ['right', '右对齐', AlignRight],
        ['justify', '两端对齐', AlignJustify], ['distribute', '分散对齐', null]] as const).map(([align, label, icon]) =>
        <Tool key={align} label={label} icon={icon ?? undefined} pressed={(s.align ?? 'left') === align}
          run={() => h.patch({ align })}>{!icon && '↔'}</Tool>)}
    </div>
  </fieldset>;
}

export function ShapeMenu({ home }: { home: SlideHome }) {
  return <Menu label="SVG 形状" icon={Shapes} short="形状">
    <div className="grid grid-cols-4 gap-1">{(Object.keys(shapes) as SlideShape[]).map(key =>
      <Popover.Close className="slide-command" key={key} title={shapes[key][0]} aria-label={shapes[key][0]}
        onClick={() => home.shape(key)}><ShapeIcon shape={key} /></Popover.Close>)}</div>
  </Menu>;
}

const orders: Record<Arrange, string> = { front: '置于顶层', back: '置于底层', forward: '上移一层', backward: '下移一层',
  left: '左对齐', center: '水平居中', right: '右对齐', top: '顶对齐', middle: '垂直居中', bottom: '底对齐' };

export interface HomeProps {
  home: SlideHome;
  deck: SlideDeck;
  onLocate: (match: SlideMatch) => void;
  onReplace: (deck: SlideDeck) => void;
}

export function SearchMenu({ home, deck, onLocate, onReplace }: HomeProps) {
  const [term, setTerm] = useState('');
  const [replacement, setReplacement] = useState('');
  const [index, setIndex] = useState(-1);
  const matches = useMemo(() => home.searchOpen ? searchSlides(deck, term).matches : [], [deck, term, home.searchOpen]);
  const active = matches[index];
  const find = (step: number) => {
    if (!matches.length) return;
    const i = ((index < 0 && step < 0 ? 0 : index) + step + matches.length) % matches.length;
    setIndex(i);
    onLocate(matches[i]);
  };
  const replace = (all: boolean) => {
    if (!all && !active) return;
    onReplace(searchSlides(deck, term, replacement, all ? undefined : index).deck);
    setIndex(-1);
  };
  return <Menu label="查找和替换" short="查找替换" icon={Search} open={home.searchOpen}
    onOpenChange={open => { home.setSearchOpen(open); setIndex(-1); }}>
    <div className="grid gap-2 text-xs">
      <input aria-label="查找内容" placeholder="查找幻灯片内容" value={term} onKeyDown={e => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) find(e.shiftKey ? -1 : 1);
      }} onChange={e => { setTerm(e.target.value); setIndex(-1); }} />
      <input aria-label="替换为" placeholder="替换为" value={replacement} onChange={e => setReplacement(e.target.value)} />
      <div aria-live="polite">{active ? `${index + 1} / ${matches.length} · 第 ${active.frame + 1} 页 · ${active.field}` : `共 ${matches.length} 处`}</div>
      {active && <div className="max-w-56 break-all rounded-lg bg-[var(--md-sys-color-surface)] p-2">
        {active.value.slice(Math.max(0, active.start - 12), active.start)}
        <mark className="bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]">{term}</mark>
        {active.value.slice(active.start + term.length, active.start + term.length + 12)}
      </div>}
      <div className="flex">
        <Tool label="上一处" disabled={!matches.length} run={() => find(-1)}>上一处</Tool>
        <Tool label="下一处" disabled={!matches.length} run={() => find(1)}>下一处</Tool>
        <Tool label="替换" disabled={!active} run={() => replace(false)}>替换</Tool>
        <Tool label="全部替换" disabled={!matches.length} run={() => replace(true)}>全部替换</Tool>
      </div>
    </div>
  </Menu>;
}

export function SlideHomeRibbon(props: HomeProps & { theme: SlideThemeId; add: () => void; duplicate: () => void;
  text: ReactNode; grid: ReactNode }) {
  const { home: h } = props;
  return <div className="slide-home" data-has-text-selection={h.hasRange}>
    {h.hasRange && <span className="sr-only" role="status">已选中文字，可使用字体与段落工具</span>}
    <Group icon={ClipboardPaste} label="剪贴板">
      <div className="slide-clipboard grid grid-cols-2">
        <Tool icon={ClipboardPaste} label="粘贴" disabled={!h.canPaste} run={h.paste}><span>粘贴</span></Tool>
        <Tool icon={Scissors} label="剪切" disabled={!h.selected} run={() => h.copy(true)}><span>剪切</span></Tool>
        <Tool icon={Copy} label="复制" disabled={!h.selected} run={() => h.copy()}><span>复制</span></Tool>
      </div>
    </Group>
    <div className="slide-command-group">
      <Tool icon={Plus} label="新建幻灯片" run={props.add}><span className="slide-label">新建页</span></Tool>
      <Tool icon={Copy} label="复制当前页" disabled={!h.hasFrame} run={props.duplicate}><span className="slide-label">复制页</span></Tool>
      <small>幻灯片</small>
    </div>
    <Group icon={Type} label="字体"><Font home={h} /></Group>
    <Group icon={Pilcrow} label="段落"><Paragraph home={h} /></Group>
    <div className="slide-command-group slide-shape-gallery" role="group" aria-label="常用形状">
      <div className="grid grid-cols-6">{(Object.keys(shapes) as SlideShape[]).map(key =>
        <Tool key={key} label={'插入' + shapes[key][0]} run={() => h.shape(key)}>
          <ShapeIcon shape={key} />
        </Tool>)}</div>
      <small>形状</small>
    </div>
    <div className="slide-command-group">
      <div className="flex">{props.text}<ShapeMenu home={h} /></div>
      <div className="flex">
        <Menu label="文字框样式" short="框样式" icon={Frame} disabled={!h.isText}>
          <div className="w-52"><TextBoxPresets theme={props.theme} home={h} /><ToneMenu home={h} field="tone" /></div>
        </Menu>
        <Menu label="排列" short="排列" icon={Layers} disabled={!h.selected}>
          <div className="grid grid-cols-2">{(Object.keys(orders) as Arrange[]).map(key =>
            <Popover.Close key={key} className="slide-command" onClick={() => h.arrange(key)}>{orders[key]}</Popover.Close>)}</div>
        </Menu>
      </div>
      <small>绘图</small>
    </div>
    <div className="slide-command-group">
      <SearchMenu {...props} />
      {props.grid}
      <small>编辑</small>
    </div>
  </div>;
}
