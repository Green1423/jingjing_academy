import { SlideAnimationPanel } from './SlideAnimationPanel';
import { usePanelPresence } from '@/utils/motion';
import React from 'react';
import { SlideLayers } from './SlideLayers';
import { Copy, Layers, PanelRightClose, PanelRightOpen, Trash2, X } from 'lucide-react';
import type { CanvasDocument, SlideBlock, SlideFrame } from '@/types/models';
import type { SlideThemeId } from './slidePresets';
import type { UpdateActiveFrameBlocks } from './slideEditorTypes';
import { SlideBlockContentEditor } from './SlideBlockContentEditors';
import { SlideBlockGeometryEditor } from './SlideBlockGeometryEditor';
import { SlideDeckProperties } from './SlideDeckProperties';
import { slideMarkdownDiagramKind } from './slideDiagramMarkdown';
import type { SlideAnimationEditor } from './useSlideAnimationEditor';

export type InspectorPane = 'properties' | 'effects' | 'layers';

interface SlideInspectorProps {
  home: import('./useSlideHome').SlideHome;
  pane: InspectorPane;
  onProperties: () => void;
  collapsed: boolean;
  setCollapsed: (value: boolean) => void;
  animationEditor: SlideAnimationEditor;
  stepNarration?: string;
  selectedBlock: SlideBlock | null;
  activeFrame: SlideFrame | undefined;
  framesCount: number;
  safeFrameIdx: number;
  deckTitle: string;
  slideTheme: SlideThemeId;
  updateActiveFrameBlocks: UpdateActiveFrameBlocks;
  onSelectBlock: (id: string | null) => void;
  onBringToFront: () => void;
  onDuplicateBlock: () => void;
  onImageUpload: (file: File | null) => void;
  mutateDocument: (updater: (doc: CanvasDocument) => CanvasDocument) => void;
}

/**
 * Right-hand (or bottom, on small screens) inspector. Shows block properties
 * when a block is selected, otherwise the deck/frame properties.
 */
export const SlideInspector: React.FC<SlideInspectorProps> = ({
  home, pane, onProperties, collapsed, setCollapsed, animationEditor, stepNarration,
  selectedBlock,
  activeFrame,
  framesCount,
  safeFrameIdx,
  deckTitle,
  slideTheme,
  updateActiveFrameBlocks,
  onSelectBlock,
  onBringToFront,
  onDuplicateBlock,
  onImageUpload,
  mutateDocument,
}) => {
  const selectedDiagramKind =
    selectedBlock?.content.kind === 'text'
      ? slideMarkdownDiagramKind(selectedBlock.content.markdown)
      : null;
  const special = pane !== 'properties';
  const inspector = usePanelPresence(!collapsed);
  const kind = selectedDiagramKind === 'chart' ? '图表' : selectedDiagramKind === 'flowchart' ? '流程图'
    : selectedBlock?.style?.pageNumber ? '幻灯片编号' : selectedBlock?.style?.shape ? '形状'
    : selectedBlock?.content.kind === 'table' ? '表格' : selectedBlock?.content.kind === 'image' ? '图片' : '文字';
  const scroll = React.useRef<HTMLElement>(null);
  React.useLayoutEffect(() => { scroll.current?.scrollTo(0, 0); },
    [pane, activeFrame?.id, special ? undefined : selectedBlock?.id]);

  if (!inspector.mounted) {
    return (
      <aside
        data-testid="slide-inspector-collapsed"
        data-collapsed="true"
        aria-label="幻灯片与文稿属性已收起"
        className="no-print flex shrink-0 items-center justify-center border-t border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] p-1.5 md:w-11 md:border-l md:border-t-0 xl:w-11"
      >
        <button
          type="button"
          data-testid="slide-inspector-expand"
          onClick={() => setCollapsed(false)}
          title="展开幻灯片与文稿属性"
          aria-label="展开幻灯片与文稿属性"
          aria-expanded="false"
          className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]/55"
        >
          <PanelRightOpen className="h-4 w-4" aria-hidden="true" />
        </button>
      </aside>
    );
  }

  return (
    <aside
      ref={scroll}
      data-object-kind={pane === 'properties' && selectedBlock ? kind : undefined}
      key="properties"
      {...inspector.props}
      data-panel="inspector"
      data-testid="slide-inspector"
      data-collapsed="false"
      data-inspector-mode={special ? pane : selectedBlock ? 'block' : 'deck'}
      aria-label="幻灯片与文稿属性"
      className="no-print flex w-full md:w-72 xl:w-76 max-h-[45%] md:max-h-none shrink-0 flex-col p-3.5 md:p-4 gap-3.5 bg-[var(--md-sys-color-surface-container-low)] border-t md:border-t-0 md:border-l border-[var(--md-sys-color-outline-variant)] overflow-y-auto"
    >
      {pane !== 'properties' && <button type="button" onClick={onProperties}
        className="self-start rounded-lg text-xs text-[var(--md-sys-color-primary)] py-1 px-1"
        aria-label="返回属性">‹ 返回{selectedBlock ? kind : '页面'}属性</button>}
      {special && activeFrame ? (
        <>
          <div className="flex items-center justify-between text-xs font-semibold">
            {pane === 'layers' ? '层级管理窗格' : '动画窗格'}
            <button type="button" className="jj-btn-sm jj-btn-icon rounded-full"
              data-testid="slide-inspector-collapse" aria-label="收起幻灯片与文稿属性" aria-expanded="true"
              onClick={() => setCollapsed(true)}><PanelRightClose size={15} /></button>
          </div>
          {pane === 'layers' ? <SlideLayers key={activeFrame.id} frame={activeFrame} home={home}
            onEdit={onProperties} update={updateActiveFrameBlocks} /> : <SlideAnimationPanel key={activeFrame.id} frame={activeFrame}
            editor={animationEditor} stepNarration={stepNarration} />}
        </>
      ) : selectedBlock ? (
        <>
          <div className="flex items-center justify-between gap-1">
            <span className="text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
              {home.selectedIds.size > 1 ? `已选 ${home.selectedIds.size} 项` : '元素属性'} ·{' '}
              {kind}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                data-testid="slide-inspector-collapse"
                onClick={() => setCollapsed(true)}
                className="jj-btn-sm jj-btn-icon p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]/55"
                title="收起属性侧栏"
                aria-label="收起幻灯片与文稿属性"
                aria-expanded="true"
              >
                <PanelRightClose className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={onBringToFront}
                className="jj-btn-sm jj-btn-icon p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
                title="置于顶层"
              >
                <Layers className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onDuplicateBlock}
                className="jj-btn-sm jj-btn-icon p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
                title="复制元素"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={home.remove}
                className="jj-btn-sm jj-btn-icon p-1.5 rounded-full text-[var(--md-sys-color-error)] hover:bg-[var(--md-sys-color-error-container)]"
                title="删除元素"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onSelectBlock(null)}
                className="jj-btn-sm jj-btn-icon xl:hidden p-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
                title="收起面板"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <SlideBlockContentEditor key={selectedBlock.id} home={home} slideTheme={slideTheme}
            selectedBlock={selectedBlock}
            updateActiveFrameBlocks={updateActiveFrameBlocks}
            onImageUpload={onImageUpload}
          />

          <SlideBlockGeometryEditor isDiagram={!!selectedDiagramKind} onArrange={home.arrange}
            selectedBlock={selectedBlock}
            updateActiveFrameBlocks={updateActiveFrameBlocks}
          />
        </>
      ) : (
        <SlideDeckProperties
          deckTitle={deckTitle}
          activeFrame={activeFrame}
          framesCount={framesCount}
          safeFrameIdx={safeFrameIdx}
          onCollapse={() => setCollapsed(true)}
          mutateDocument={mutateDocument}
        />
      )}
    </aside>
  );
};
