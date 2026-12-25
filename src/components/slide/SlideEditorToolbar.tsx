import { SlideHomeRibbon, type HomeProps } from './SlideHomeRibbon';
import { DocumentHistoryButtons } from '@/components/DocumentHistoryButtons';
import { SlideInsertRibbon } from './SlideInsertRibbon';
import { Eye, EyeOff, Grid3X3, Layers, LayoutGrid, PanelLeft,
  Presentation, Type, type LucideIcon } from 'lucide-react';
import type { SlideBlockContent, SlideFrame, SlideTransition } from '@/types/models';
import { SlideAnimationRibbon } from './SlideAnimationRibbon';
import type { SlideAnimationEditor } from './useSlideAnimationEditor';
import { SlideTransitionRibbon } from './SlideTransitionRibbon';
import type { InsertFlowchart } from '@/components/diagram/FlowchartInsertButton';
import { SlideSettingsMenu } from './SlideSettingsMenu';
import type { SlideThemeId } from './slidePresets';
import type { PlaybackMode } from './slidePlayer';

const tabs = ['开始','插入','切换','动画','视图'] as const;
export type SlideTab = typeof tabs[number];

export const displayLabels = { rulers: '标尺', grid: '网格线', guides: '参考线', autoAlign: '自动对齐线' } as const;
export type SlideAids = Record<keyof typeof displayLabels, boolean>;
const displayKeys = Object.keys(displayLabels) as (keyof SlideAids)[];

interface Props extends HomeProps {
  tab: SlideTab;
  onTab: (tab: SlideTab) => void;
  onAddBlock: (kind: Exclude<SlideBlockContent['kind'], 'callout'>) => void;
  onInsertImage: (file: File | null) => void;
  onOpenChartBuilder: () => void;
  onInsertFlowchart: InsertFlowchart;
  onAddFrame: () => void;
  onDuplicate: () => void;
  aids: SlideAids;
  onToggleAid: (key: keyof SlideAids) => void;
  overviewMode: boolean;
  onToggleOverview: () => void;
  slideTheme: SlideThemeId;
  onSelectTheme: (theme: SlideThemeId) => void;
  maxRevealInFrame: number;
  previewStep: number | null;
  onAdvancePreview: () => void;
  onStartPresent: (mode: PlaybackMode, first?: boolean) => void;
  onExport: (fmt: 'pptx' | 'pdf') => void;
  canRecord: boolean;
  activeFrame?: SlideFrame;
  animationEditor: SlideAnimationEditor;
  paneOpen: boolean;
  layersOpen: boolean;
  onToggleLayers: () => void;
  onToggleHidden: () => void;
  onTogglePane: () => void;
  onShowPane: () => void;
  onTransition: (transition: SlideTransition) => void;
  onPreviewTransition: () => void;
  onApplyTransition: () => void;
}

const button = 'inline-flex shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-lg text-xs hover:bg-[var(--md-sys-color-surface-container-high)] disabled:opacity-40';
const active = 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]';
function Action({ icon: Icon, title, children, onClick, disabled, pressed, hasPopup }: {
  icon?: LucideIcon; title: string; children?: string; onClick: () => void; disabled?: boolean; pressed?: boolean; hasPopup?: 'dialog';
}) {
  return <button type="button" className={button + (pressed ? ' ' + active : '')}
    aria-label={title} aria-pressed={pressed} aria-haspopup={hasPopup} title={title} onClick={onClick} disabled={disabled}>
    {Icon && <Icon size={15} aria-hidden="true" />}{Icon && children ? <span className="slide-label">{children}</span> : children}
  </button>;
}

export function SlideEditorToolbar(p: Props) {
  const { tab, onTab, onStartPresent, onAddBlock } = p;
  const text = <Action icon={Type} title="添加文字" onClick={() => onAddBlock('text')}>文字</Action>;
  const grid = <Action icon={Grid3X3} title={p.aids.guides ? '隐藏参考线' : '显示参考线'}
    pressed={p.aids.guides} onClick={() => p.onToggleAid('guides')}>参考线</Action>;
  const controls = () => {
    switch (tab) {
      case '开始': return <SlideHomeRibbon {...p} theme={p.slideTheme} add={p.onAddFrame} duplicate={p.onDuplicate} text={text} grid={grid} />;
      case '插入': return <SlideInsertRibbon {...p} />;
      case '切换': return <SlideTransitionRibbon frame={p.activeFrame} frames={p.deck.frames}
        onChange={p.onTransition} onPreview={p.onPreviewTransition} onApply={p.onApplyTransition} />;
      case '动画': return <SlideAnimationRibbon editor={p.animationEditor} frame={p.activeFrame}
        paneOpen={p.paneOpen} togglePane={p.onTogglePane} showPane={p.onShowPane} preview={() => onStartPresent('preview')} />;
      case '视图': return <>
        <div role="group" aria-label="显示" className="slide-display">
          {displayKeys.map(key => <label key={key}>
            <input type="checkbox" checked={p.aids[key]} onChange={() => p.onToggleAid(key)} />
            {displayLabels[key]}
          </label>)}
          <small>显示</small>
        </div>
        <div className="grid grid-cols-2 gap-0.5">
        <Action icon={PanelLeft} title="普通视图" pressed={!p.overviewMode} onClick={() => { if (p.overviewMode) p.onToggleOverview(); }}>普通视图</Action>
        <Action icon={LayoutGrid} title="页面总览" pressed={p.overviewMode} onClick={() => { if (!p.overviewMode) p.onToggleOverview(); }}>页面总览</Action>
        <Action icon={Layers} title="层级管理窗格" pressed={p.layersOpen} onClick={p.onToggleLayers}>层级管理窗格</Action>
        <Action icon={p.activeFrame?.hidden ? Eye : EyeOff} title={p.activeFrame?.hidden ? '显示幻灯片' : '隐藏幻灯片'}
          pressed={!!p.activeFrame?.hidden} disabled={!p.activeFrame} onClick={p.onToggleHidden}>
          {p.activeFrame?.hidden ? '显示幻灯片' : '隐藏幻灯片'}
        </Action>
        </div>
      </>;
    }
  };
  return <div data-testid="slide-editor-toolbar" className="jj-toolbar jj-slide-tools no-print min-w-0 shrink-0 border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] px-2 py-0.5 text-[var(--md-sys-color-on-surface)]">
    <div className="flex items-center gap-1">
      <select aria-label="幻灯片功能区分类" className="slide-compact-tab mr-auto h-8 rounded-lg bg-[var(--md-sys-color-surface-container-high)] px-2 text-xs font-semibold" value={tab} onChange={e => onTab(e.target.value as SlideTab)}>
        {tabs.map(t => <option key={t}>{t}</option>)}
      </select>
      <nav aria-label="幻灯片功能区" className="flex min-w-0 flex-1 overflow-x-auto overscroll-x-contain [scrollbar-width:none]">
        {tabs.map(t => <button type="button" key={t} onClick={e => {
          e.currentTarget.scrollIntoView({ inline: 'nearest', block: 'nearest' });
          onTab(t);
        }} aria-pressed={tab === t} className={'shrink-0 whitespace-nowrap border-b-2 px-2 text-xs ' +
          (t === tab ? 'border-[var(--md-sys-color-primary)] font-bold text-[var(--md-sys-color-primary)]' : 'border-transparent')}>
          {t}
        </button>)}
      </nav>
      <Action icon={LayoutGrid} title="幻灯片总览" pressed={p.overviewMode} onClick={p.onToggleOverview} />
      <button type="button" aria-label="播放演示" title="播放演示 (F5)" className={button + ' ' + active}
        onClick={() => onStartPresent('show')}>
        <Presentation size={14} /><span className="slide-play-label">播放演示</span>
      </button>
      <SlideSettingsMenu onStartPresent={onStartPresent} canRecord={p.canRecord} slideTheme={p.slideTheme} onSelectTheme={p.onSelectTheme} maxRevealInFrame={p.maxRevealInFrame}
        previewStep={p.previewStep} onAdvancePreview={p.onAdvancePreview} onExport={p.onExport} />
      <DocumentHistoryButtons className={button} testIdPrefix="slide" />
    </div>
    <div key={tab} role="toolbar" aria-label="幻灯片编辑工具" className="flex min-w-0 items-center gap-1 overflow-x-auto overscroll-x-contain [scrollbar-width:none]">
      {controls()}
    </div>
  </div>;
}
