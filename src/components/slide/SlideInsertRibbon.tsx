import { useRef, useState, type ReactNode } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { CalendarClock, ChartColumnBig, Hash, Image, FilePlus2, TextCursorInput, Table2, type LucideIcon } from 'lucide-react';
import { ImageSourceMenu } from '../MaterialImagePicker';
import { FlowchartInsertButton } from '@/components/diagram/FlowchartInsertButton';
import type { InsertFlowchart } from '@/components/diagram/FlowchartInsertButton';
import { Menu, ShapeMenu } from './SlideHomeRibbon';
import type { SlideHome } from './useSlideHome';
import { createSlideBlock } from './slideDeckFactory';

interface InsertProps {
  home: SlideHome;
  onAddFrame: () => void;
  onAddBlock: (kind: 'image' | 'table' | 'text') => void;
  onOpenChartBuilder: () => void;
  onInsertFlowchart: InsertFlowchart;
  onInsertImage: (file: File | null) => void;
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return <div className="slide-insert-group" role="group" aria-label={label}>
    <div>{children}</div>
  </div>;
}

function Insert({ icon: Icon, label, name = label, action }: {
  icon: LucideIcon; label: string; name?: string; action: () => void;
}) {
  return <button type="button" className="slide-command" aria-label={name} title={name} onClick={action}>
    <Icon aria-hidden="true" /><span>{label}</span>
  </button>;
}

function TableMenu({ home, onAddBlock }: InsertProps) {
  const [size, setSize] = useState([0, 0]);
  return <Menu label="添加表格" short="表格" icon={Table2}>
    <div className="mb-1 text-center text-xs">{size[0] ? size[0] + ' 行 × ' + size[1] + ' 列' : '选择行和列'}</div>
    <div className="grid grid-cols-8 gap-0.5">
      {Array.from({ length: 48 }, (_, i) => {
        const rows = Math.floor(i / 8) + 1, cols = i % 8 + 1;
        const preview = () => setSize([rows, cols]);
        return <Popover.Close key={i} aria-label={rows + ' 行 ' + cols + ' 列'}
          onFocus={preview} onPointerEnter={preview}
          className={'size-7 rounded border border-[var(--md-sys-color-outline)] ' +
            (rows <= size[0] && cols <= size[1] ? 'bg-[var(--md-sys-color-primary-container)]' : '')}
          onClick={() => home.insert({
            ...createSlideBlock('table', home.count), width: Math.max(820, cols * 175), height: Math.max(240, rows * 76 + 60),
            content: { kind: 'table', headers: Array.from({length: cols}, (_, c) => '列 ' + (c+1)),
              rows: Array.from({length: rows-1}, () => Array<string>(cols).fill('')) },
          })} />;
      })}
    </div>
    <Popover.Close className="slide-command mt-1 w-full" onClick={() => onAddBlock('table')}>插入示例表格</Popover.Close>
  </Menu>;
}

function DateMenu({ home }: { home: SlideHome }) {
  const formats: Intl.DateTimeFormatOptions[] = [
    { dateStyle: 'long' }, { year: 'numeric', month: '2-digit', day: '2-digit' },
    { dateStyle: 'long', timeStyle: 'short' }, { timeStyle: 'short' },
  ];
  const display = (options: Intl.DateTimeFormatOptions) => new Date().toLocaleString('zh-CN', options);
  return <Menu label="日期和时间" short="日期和时间" icon={CalendarClock}>
    <div className="grid">
      {formats.map((options, i) => <Popover.Close key={i} className="slide-command justify-start" onClick={() =>
        home.insert({ ...createSlideBlock('text', home.count), x: 72, y: 908, width: 540, height: 100,
          style: { fill: false, border: false }, content: { kind: 'text', markdown: display(options) } })}>
        {display(options)}
      </Popover.Close>)}
    </div>
  </Menu>;
}

export function SlideInsertRibbon(props: InsertProps) {
  const { home, onAddFrame, onAddBlock, onInsertImage } = props;
  const file = useRef<HTMLInputElement>(null);
  return <div className="slide-insert">
    <Group label="幻灯片">
      <Insert icon={FilePlus2} label="新建幻灯片" action={onAddFrame} />
    </Group>
    <Group label="表格"><TableMenu {...props} /></Group>
    <Group label="图像">
      <input hidden ref={file} type="file" accept="image/*" onChange={e => {
        onInsertImage(e.target.files?.[0] ?? null);
        e.target.value = '';
      }} />
      <ImageSourceMenu onLocal={() => file.current?.click()} onPick={onInsertImage} onLink={() => onAddBlock('image')}>
        <button type="button" className="slide-command" title="添加图片" aria-label="添加图片">
          <Image size={16} aria-hidden="true" /><span className="slide-label">图片</span>
        </button>
      </ImageSourceMenu>
    </Group>
    <Group label="插图">
      <ShapeMenu home={home} />
      <FlowchartInsertButton onInsert={props.onInsertFlowchart} label="流程图" />
      <Insert icon={ChartColumnBig} label="图表" name="插入图表" action={props.onOpenChartBuilder} />
    </Group>
    <Group label="文本">
      <Insert icon={TextCursorInput} label="文本框" name="添加文字" action={() => onAddBlock('text')} />
      <DateMenu home={home} />
      <Insert icon={Hash} label="幻灯片编号" action={() => home.insert({
        ...createSlideBlock('text', home.count), x: 1668, y: 908, width: 180, height: 100,
        style: { pageNumber: true, align: 'right', fill: false, border: false },
        content: { kind: 'text', markdown: String(home.number) },
      })} />
    </Group>
  </div>;
}
