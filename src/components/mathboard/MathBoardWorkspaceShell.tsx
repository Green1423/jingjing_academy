import React from 'react';
import { useBoardTabs } from './useBoardTabs';
import * as Dialog from '@radix-ui/react-dialog';
import { createPortal } from 'react-dom';
import { Boxes, DraftingCompass, ListTree, SlidersHorizontal } from 'lucide-react';

export type MathBoardSidebarTab = 'algebra' | 'tools' | 'sliders';

export interface MathBoardSidebarRailProps {
  dimension: '2d' | '3d';
  tab: MathBoardSidebarTab;
  onTab: (tab: MathBoardSidebarTab) => void;
  objectCount: number;
  sliderCount: number;
  panelId: string;
  collapsed?: boolean;
}

/**
 * Shared vertical 3-tab rail (代数区 / 工具 / 滑动条) used by BOTH the 2D and
 * 3D MathBoard workspaces on desktop sidebars and mobile/tablet bottom sheets.
 */
export const MathBoardSidebarRail: React.FC<MathBoardSidebarRailProps> = ({
  dimension,
  tab,
  onTab,
  objectCount,
  sliderCount,
  panelId,
  collapsed = false,
}) => {
  const { onKeyDown, tabProps } = useBoardTabs(tab, true);
  const is3D = dimension === '3d';
  const prefix = is3D ? 'mb3d' : 'mb';
  const ToolsIcon = is3D ? Boxes : DraftingCompass;
  const tabClass = (active: boolean) =>
    `jj-press-scale w-full flex flex-col items-center justify-center gap-1 py-2.5 rounded-2xl text-jj-10 font-medium leading-none transition-colors ${
      active
        ? 'jj-chip-pop bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] shadow-sm'
        : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container-high)]'
    }`;
  const badgeClass = (active: boolean) =>
    `px-1.5 py-px rounded-full text-jj-9-5 tabular-nums ${
      active
        ? 'bg-[var(--md-sys-color-on-primary)]/15'
        : 'bg-[var(--md-sys-color-surface-container-high)]'
    }`;

  return (
    <div
      role="tablist"
      onKeyDown={onKeyDown}
      aria-label={is3D ? '3D 画板侧边栏' : '画板侧边栏'}
      aria-orientation="vertical"
      data-testid={`${prefix}-sidebar-rail`}
      className="jj-board-rail relative z-10 w-[64px] shrink-0 overflow-y-auto overscroll-contain flex flex-col items-center gap-1.5 p-1.5 bg-[var(--md-sys-color-surface-container)] border-r border-[var(--md-sys-color-outline-variant)]/70"
    >
      <button
        type="button"
        role="tab"
        data-testid={is3D ? 'mb3d-tab-algebra' : 'mb-side-tab-algebra'}
        {...tabProps('algebra')}
        id={panelId + '-algebra'}
        aria-controls={collapsed ? undefined : panelId}
        data-mb-side-tab="algebra"
        aria-selected={!collapsed && tab === 'algebra'}
        aria-expanded={!collapsed && tab === 'algebra'}
        title="代数区：查看原始输入，选中对象编辑属性"
        onClick={() => onTab('algebra')}
        className={tabClass(!collapsed && tab === 'algebra')}
      >
        <ListTree className="w-4 h-4" />
        <span>代数区</span>
        <span className={badgeClass(!collapsed && tab === 'algebra')}>{objectCount}</span>
      </button>
      <button
        type="button"
        role="tab"
        data-testid={is3D ? 'mb3d-tab-tools' : 'mb-side-tab-tools'}
        {...tabProps('tools')}
        id={panelId + '-tools'}
        aria-controls={collapsed ? undefined : panelId}
        data-mb-side-tab="tools"
        aria-selected={!collapsed && tab === 'tools'}
        aria-expanded={!collapsed && tab === 'tools'}
        title={is3D ? '工具：基本立体、函数曲面、场景' : '工具：基本对象、构造、函数与曲线、度量'}
        onClick={() => onTab('tools')}
        className={tabClass(!collapsed && tab === 'tools')}
      >
        <ToolsIcon className="w-4 h-4" />
        <span>工具</span>
      </button>
      <button
        type="button"
        role="tab"
        data-testid={is3D ? 'mb3d-tab-sliders' : 'mb-side-tab-sliders'}
        {...tabProps('sliders')}
        id={panelId + '-sliders'}
        aria-controls={collapsed ? undefined : panelId}
        data-mb-side-tab="sliders"
        aria-selected={!collapsed && tab === 'sliders'}
        aria-expanded={!collapsed && tab === 'sliders'}
        title={is3D ? '滑动条：集中调整 3D 参数当前值' : '滑动条：集中调整参数当前值'}
        onClick={() => onTab('sliders')}
        className={tabClass(!collapsed && tab === 'sliders')}
      >
        <SlidersHorizontal className="w-4 h-4" />
        <span>滑动条</span>
        <span className={badgeClass(!collapsed && tab === 'sliders')}>{sliderCount}</span>
      </button>
    </div>
  );
};

export interface MathBoardBottomSheetProps {
  open: boolean;
  /** The sheet is portalled outside the board and cannot inherit its custom properties. */
  style?: React.CSSProperties;
  dimension: '2d' | '3d';
  tab: MathBoardSidebarTab;
  onTab: (tab: MathBoardSidebarTab) => void;
  objectCount: number;
  sliderCount: number;
  onClose: () => void;
  children: React.ReactNode;
}

/**
 * Shared slide-up bottom sheet used on phones and compact tablets (< lg) by
 * both 2D and 3D MathBoards so the canvas keeps 100% width and height.
 */
export const MathBoardBottomSheet: React.FC<MathBoardBottomSheetProps> = ({
  open,
  style,
  dimension,
  tab,
  onTab,
  objectCount,
  sliderCount,
  onClose,
  children,
}) => {
  React.useEffect(() => {
    if (!open) return;
    const desktop = window.matchMedia('(min-width: 1024px)');
    const closeOnDesktop = () => { if (desktop.matches) onClose(); };
    closeOnDesktop();
    desktop.addEventListener('change', closeOnDesktop);
    return () => desktop.removeEventListener('change', closeOnDesktop);
  }, [open, onClose]);

  const prefix = dimension === '3d' ? 'mb3d' : 'mb';
  const panelId = React.useId();
  const sheet = (
    <Dialog.Root open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <Dialog.Overlay
        className="jj-sheet-overlay no-print lg:hidden fixed inset-0 z-[65] bg-[var(--md-sys-color-scrim)]/50"
        data-testid={`${prefix}-panel-overlay`}
      />
      <Dialog.Content
        style={style}
        className="jj-board-sheet no-print lg:hidden fixed inset-x-0 bottom-0 z-[65] w-full h-[80dvh] max-h-[82dvh] rounded-t-jj-xl bg-[var(--md-sys-color-surface-container-low)] flex flex-col overflow-hidden"
        data-testid={`${prefix}-algebra-sheet`}
        aria-describedby={undefined}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          document.querySelector<HTMLButtonElement>('[data-testid="mb-open-sidebar"]')?.focus({ preventScroll: true });
        }}
      >
        <Dialog.Title className="sr-only">{dimension.toUpperCase()} 画板工具与代数区</Dialog.Title>
        <Dialog.Close
          className="h-8 shrink-0 flex items-center justify-center cursor-pointer"
          title="收起面板" aria-label="收起面板"
        >
          <span className="w-10 h-1 rounded-full bg-[var(--md-sys-color-on-surface-variant)]" />
        </Dialog.Close>
        <div className="flex flex-1 min-h-0">
          <MathBoardSidebarRail
            panelId={panelId}
            dimension={dimension}
            tab={tab}
            onTab={onTab}
            objectCount={objectCount}
            sliderCount={sliderCount}
            collapsed={false}
          />
          <div id={panelId} role="tabpanel" aria-labelledby={panelId + '-' + tab} className="flex-1 min-w-0 flex flex-col min-h-0">
            {children}
          </div>
        </div>
      </Dialog.Content>
    </Dialog.Root>
  );
  return typeof document !== 'undefined' ? createPortal(sheet, document.body) : sheet;
};
