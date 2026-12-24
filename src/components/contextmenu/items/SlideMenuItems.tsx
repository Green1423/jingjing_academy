import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  AArrowDown, AArrowUp, ArrowDown, ArrowUp, ArrowLeft, BoxSelect, BringToFront, ClipboardPaste, Copy,
  Eye, EyeOff, FilePlus2, Frame, Grid3X3, Group, Layers, LayoutGrid, Lock, LockOpen, MonitorPlay,
  PaintBucket, Pencil, Ruler, Scissors, SendToBack, Sparkles, Square, Trash2, Ungroup,
} from 'lucide-react';
import { boxPresets } from '@/utils/slideHome';
import { slideMarkdownDiagramKind } from '../../slide/slideDiagramMarkdown';
import { dispatchStageMenuAction, type SlideMenuCommand } from '../stageMenuBus';
import { ContextMenuHeader, ContextMenuItem as Item, ContextMenuSeparator as Separator } from '../ContextMenuPrimitives';
import type { SlideBlockTarget, SlideFrameTarget } from '../types';
import type { AppContextMenuController } from '../useAppContextMenuController';

export default function SlideMenuItems({ target, controller }: {
  target: SlideBlockTarget | SlideFrameTarget;
  controller: AppContextMenuController;
}) {
  const { closeMenu, askTutor, addBlankSlideAfter, duplicateSlideAt, deleteSlideAt } = controller;
  return target.kind === 'slide-block'
    ? <SlideBlockMenuItems target={target} onClose={closeMenu} askTutor={askTutor} />
    : <SlideFrameMenuItems target={target} onClose={closeMenu} addBlankSlideAfter={addBlankSlideAfter}
        duplicateSlideAt={duplicateSlideAt} deleteSlideAt={deleteSlideAt} />;
}

// Swap a single page of commands in place so submenus also fit in portrait and short landscape.
function MenuPage({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    el?.closest('[role="menu"]')?.scrollTo(0, 0);
    el?.querySelector<HTMLElement>('button:not(:disabled)')?.focus({ preventScroll: true });
  }, []);
  return <div ref={ref} className="space-y-0.5">{children}</div>;
}

function commands(target: SlideBlockTarget | SlideFrameTarget, close: () => void) {
  return (command: SlideMenuCommand) => () => {
    close();
    dispatchStageMenuAction({ type: 'slide:command', frameId: target.frameId,
      blockId: target.kind === 'slide-block' ? target.block.id : undefined, command });
  };
}

const quick = 'flex min-h-12 flex-col items-center justify-center gap-1 rounded-lg text-xs hover:bg-[var(--md-sys-color-surface-container-highest)] aria-pressed:bg-[var(--md-sys-color-primary-container)]';

function SlideBlockMenuItems({ target, onClose, askTutor }: {
  target: SlideBlockTarget;
  onClose: () => void;
  askTutor: (prompt: string) => void;
}) {
  const [page, setPage] = useState('');
  const { block, grouped, multi } = target;
  const run = commands(target, onClose);
  const media = block.content.kind === 'text' && slideMarkdownDiagramKind(block.content.markdown);
  const kind = media === 'chart' ? '图表' : media === 'flowchart' ? '流程图'
    : block.content.kind === 'table' ? '表格' : block.content.kind === 'image' ? '图片' : '文字';
  const text = kind === '文字' && !block.style?.pageNumber;
  const lock = <Item icon={block.locked ? <LockOpen size={15}/> : <Lock size={15}/>} onClick={run({name:'lock'})}>
    {block.locked ? '解锁' : '锁定'}
  </Item>;
  if (block.locked) return <MenuPage>{lock}
    <Item icon={<Layers size={15}/>} onClick={run({name:'layers'})}>层级管理窗格</Item>
  </MenuPage>;
  if (page) return <MenuPage key={page}>
    <Item icon={<ArrowLeft size={15}/>} onClick={() => setPage('')}>返回</Item>
    <Separator />
    {page === '样式' && <>
      {boxPresets.map(({label, style}) => <Item key={label} icon={<Frame size={15}/>}
        onClick={run({name:'style',patch:{...style,tone:style.tone}})}>{label}</Item>)}
      <Separator />
      <Item icon={<AArrowUp size={15}/>} onClick={run({name:'font',delta:3})}>放大块内字号</Item>
      <Item icon={<AArrowDown size={15}/>} onClick={run({name:'font',delta:-3})}>缩小块内字号</Item>
    </>}
    {page === '组合' && <>
      <Item disabled={!multi || grouped} icon={<Group size={15}/>} onClick={run({name:'group'})}>组合所选对象</Item>
      <Item disabled={!grouped} icon={<Ungroup size={15}/>} onClick={run({name:'ungroup'})}>取消组合</Item>
    </>}
    {page === '置于顶层' && <>
      <Item icon={<BringToFront size={15}/>} onClick={run({name:'order',order:'front'})}>置于顶层</Item>
      <Item icon={<ArrowUp size={15}/>} onClick={run({name:'order',order:'forward'})}>上移一层</Item>
    </>}
    {page === '置于底层' && <>
      <Item icon={<SendToBack size={15}/>} onClick={run({name:'order',order:'back'})}>置于底层</Item>
      <Item icon={<ArrowDown size={15}/>} onClick={run({name:'order',order:'backward'})}>下移一层</Item>
    </>}
  </MenuPage>;
  return <MenuPage key="main">
    {text && <div role="group" aria-label="快捷样式" className="grid grid-cols-3 gap-1">
      <button type="button" className={quick} onClick={() => setPage('样式')}><Frame size={17}/>样式</button>
      <button type="button" className={quick} aria-pressed={block.style?.fill !== false}
        onClick={run({name:'style',patch:{fill:block.style?.fill === false}})}><PaintBucket size={17}/>填充</button>
      <button type="button" className={quick} aria-pressed={block.style?.border !== false}
        onClick={run({name:'style',patch:{border:block.style?.border === false}})}><Square size={17}/>边框</button>
    </div>}
    <Item icon={<Scissors size={15}/>} onClick={run({name:'cut'})}>剪切</Item>
    <Item icon={<Copy size={15}/>} onClick={run({name:'copy'})}>复制</Item>
    <Item icon={<ClipboardPaste size={15}/>} onClick={run({name:'paste'})} disabled={!target.canPaste}>粘贴</Item>
    <Separator />
    {!block.style?.pageNumber && <Item icon={<Pencil size={15}/>} onClick={run({name:'edit'})}>编辑{kind}</Item>}
    <Item icon={<Group size={15}/>} disabled={!multi && !grouped} hint="›" onClick={() => setPage('组合')}>组合</Item>
    <Item icon={<BringToFront size={15}/>} hint="›" onClick={() => setPage('置于顶层')}>置于顶层</Item>
    <Item icon={<SendToBack size={15}/>} hint="›" onClick={() => setPage('置于底层')}>置于底层</Item>
    {lock}
    <Item icon={<BoxSelect size={15}/>} onClick={run({name:'geometry'})}>大小和位置</Item>
    <Separator />
    <Item icon={<Sparkles size={15}/>} onClick={() => {
      onClose();
      askTutor('请优化或详细讲解当前 Slide 页 ' + target.frameId + ' 中的内容块 ' + block.id + '。');
    }}>让 AI 优化 / 讲解此块</Item>
    <Item icon={<Trash2 size={15}/>} tone="danger" onClick={run({name:'delete'})}>删除对象</Item>
  </MenuPage>;
}

function SlideFrameMenuItems({ target, onClose, addBlankSlideAfter, duplicateSlideAt, deleteSlideAt }: {
  target: SlideFrameTarget;
  onClose: () => void;
  addBlankSlideAfter: (idx: number) => void;
  duplicateSlideAt: (idx: number) => void;
  deleteSlideAt: (idx: number) => void;
}) {
  const [page, setPage] = useState('');
  const run = commands(target, onClose);
  const afterClose = (fn: (idx: number) => void) => () => { onClose(); fn(target.frameIdx); };
  if (page) return <MenuPage key={page}>
    <Item icon={<ArrowLeft size={15}/>} onClick={() => setPage('')}>返回</Item>
    <Separator />
    {page === '版式' ? <>
      <Item icon={<LayoutGrid size={15}/>} onClick={run({name:'layout',layout:'title'})}>标题和内容</Item>
      <Item icon={<LayoutGrid size={15}/>} onClick={run({name:'layout',layout:'columns'})}>并排分栏</Item>
      <Item icon={<LayoutGrid size={15}/>} onClick={run({name:'layout',layout:'rows'})}>上下分行</Item>
    </> : ([['grid','网格线'],['guides','参考线'],['autoAlign','自动对齐线']] as const).map(([key,label]) =>
      <Item key={key} icon={<Grid3X3 size={15}/>} checked={target.aids.includes(key)}
        onClick={run({name:'aid', key})}>{label}</Item>)}
  </MenuPage>;
  const insert = <>
    <Item icon={<ClipboardPaste size={15}/>} disabled={!target.canPaste} onClick={run({name:'paste'})}>粘贴</Item>
    <Item icon={<FilePlus2 size={15}/>} onClick={afterClose(addBlankSlideAfter)}>新建幻灯片</Item>
  </>;
  if (target.strip) return <MenuPage>{insert}</MenuPage>;
  return <MenuPage key="page">
    <ContextMenuHeader label={'Slide 第 ' + (target.frameIdx + 1) + ' 页'} subtitle={target.title} />
    {insert}
    <Item icon={<Copy size={15}/>} onClick={afterClose(duplicateSlideAt)}>复制幻灯片</Item>
    <Item icon={<Trash2 size={15}/>} disabled={target.totalFrames < 2} onClick={afterClose(deleteSlideAt)}>删除幻灯片</Item>
    <Item icon={target.hidden ? <Eye size={15}/> : <EyeOff size={15}/>} onClick={run({name:'hidePage'})}>
      {target.hidden ? '显示幻灯片' : '隐藏幻灯片'}
    </Item>
    <Separator />
    <Item icon={<LayoutGrid size={15}/>} hint="›" disabled={!target.canLayout} onClick={() => setPage('版式')}>版式</Item>
    <Item icon={<Grid3X3 size={15}/>} hint="›" onClick={() => setPage('网格')}>网格和参考线</Item>
    <Item icon={<Ruler size={15}/>} checked={target.aids.includes('rulers')} onClick={run({name:'aid',key:'rulers'})}>标尺</Item>
    <Item icon={<LayoutGrid size={15}/>} onClick={() => { onClose(); dispatchStageMenuAction({type:'slide:toggle-overview'}); }}>切换页面总览</Item>
    <Item icon={<MonitorPlay size={15}/>} onClick={run({name:'present'})}>幻灯片放映</Item>
  </MenuPage>;
}
