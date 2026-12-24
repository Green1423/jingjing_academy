import { placeContextMenu } from '@/components/ui/SafeMenuContent';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Crosshair,
  Eye,
  EyeOff,
  Magnet,
  Maximize2,
  Palette,
  RotateCcw,
  Sigma,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { SNAP_KINDS, SNAP_LABELS, type SnapKind } from '@/utils/mathboard/snap';
import type { MathBoardColor, MathBoardSpec } from '@/types/mathboard';
import { mathBoardObjectEquation, mathBoardObjectMeta, mathBoardObjectOriginalExpression } from '@/utils/mathboard/algebra';

export interface MathBoardContextMenuData {
  clientX: number;
  clientY: number;
  objectId: string | null;
  worldX: number | null;
  worldY: number | null;
}

export interface MathBoardColorOption {
  value: MathBoardColor;
  label: string;
  dotClass: string;
}

export interface MathBoardContextMenuProps {
  menu: MathBoardContextMenuData;
  spec: MathBoardSpec;
  colorOptions: MathBoardColorOption[];
  snapEnabled: boolean;
  snapKinds: readonly SnapKind[];
  onToggleSnapKind: (kind: SnapKind) => void;
  onClose: () => void;
  onEditObject: (id: string) => void;
  onEditExpression: (id: string) => void;
  onSetObjectColor: (id: string, color: MathBoardColor) => void;
  onToggleHidden: (id: string) => void;
  onDelete: (id: string) => void;
  onAddPointAt: (x: number, y: number) => void;
  onAddFunction: () => void;
  onAddSlider: () => void;
  onToggleSnap: () => void;
  onResetView: () => void;
  onFitView: () => void;
  onClear: () => void;
}

const MENU_ITEM_CLASS =
  'jj-menu-item jj-press-scale w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-left text-jj-11 font-medium text-[var(--md-sys-color-on-surface)] outline-none transition-colors hover:bg-[var(--md-sys-color-surface-container-highest)] focus-visible:bg-[var(--md-sys-color-surface-container-highest)] disabled:opacity-40 disabled:cursor-not-allowed';

function formatCoord(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

/**
 * Custom 2D math-board context menu. Rendered into a portal so it can never be
 * clipped by the rounded `overflow-hidden` canvas shell, and positioned inside
 * the browser viewport (even near the right/bottom edge).
 */
export const MathBoardContextMenu: React.FC<MathBoardContextMenuProps> = ({
  menu,
  spec,
  colorOptions,
  snapEnabled,
  snapKinds,
  onToggleSnapKind,
  onClose,
  onEditObject,
  onEditExpression,
  onSetObjectColor,
  onToggleHidden,
  onDelete,
  onAddPointAt,
  onAddFunction,
  onAddSlider,
  onToggleSnap,
  onResetView,
  onFitView,
  onClear,
}) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: menu.clientX, top: menu.clientY, origin: 'top left' });
  const object = menu.objectId
    ? spec.objects.find((item) => item.id === menu.objectId) ?? null
    : null;
  const isObjectMenu = Boolean(object);
  const canEditExpression = Boolean(object && mathBoardObjectOriginalExpression(object, spec));

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    setPosition(placeContextMenu(el, menu.clientX, menu.clientY));
  }, [menu.clientX, menu.clientY, menu.objectId]);

  useEffect(() => {
    const el = menuRef.current;
    if (el) {
      el.focus({ preventScroll: true });
      // Put focus on the first actionable item for keyboard users, without
      // stealing the browser's normal tab order.
      (el.querySelector('button:not([disabled])') as HTMLButtonElement | null)?.focus({
        preventScroll: true,
      });
    }
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing && event.keyCode !== 229) {
        event.stopPropagation();
        onClose();
      }
    };
    const onBlur = () => onClose();
    const onResize = () => onClose();
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('blur', onBlur);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('resize', onResize);
    };
  }, [onClose, menu.objectId]);

  const run = (action: () => void) => () => {
    action();
    onClose();
  };

  const moveItemFocus = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>('button:not([disabled])') ?? [],
    );
    if (items.length === 0) return;
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    const step = event.key === 'ArrowDown' ? 1 : -1;
    const next = (current + step + items.length) % items.length;
    items[next]?.focus();
  };

  const content = isObjectMenu && object ? (
    <div
      ref={menuRef}
      role="menu"
      aria-label="数学画板对象菜单"
      tabIndex={-1}
      data-testid="mb-context-menu"
      data-mb-context-kind="object"
      data-mb-context-id={object.id}
      onKeyDown={moveItemFocus}
      onContextMenu={(event) => event.preventDefault()}
      className="ui-motion-pop jj-menu-stagger overflow-y-auto overscroll-contain fixed z-[90] w-64 max-w-[calc(100vw-20px)] rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-high)] p-1.5 text-[var(--md-sys-color-on-surface)] shadow-2xl outline-none"
      style={{ left: position.left, top: position.top, transformOrigin: position.origin }}
    >
      <div className="px-2.5 pt-1.5 pb-1">
        <div className="truncate text-jj-11-5 font-semibold" data-testid="mb-context-title">
          {mathBoardObjectEquation(object, spec)}
        </div>
        {mathBoardObjectMeta(object, spec) && (
          <div className="mt-0.5 truncate text-jj-10 text-[var(--md-sys-color-on-surface-variant)]">
            {mathBoardObjectMeta(object, spec)}
          </div>
        )}
      </div>
      <div className="my-1 h-px bg-[var(--md-sys-color-outline-variant)]" />
      <button
        type="button"
        role="menuitem"
        data-testid="mb-context-edit-expression"
        disabled={!canEditExpression}
        title={canEditExpression ? '修改此对象在代数区中的原始表达式' : '派生几何对象没有独立的代数原始表达式，请编辑它引用的对象'}
        onClick={run(() => onEditExpression(object.id))}
        className={MENU_ITEM_CLASS}
      >
        <Sigma className="w-3.5 h-3.5 shrink-0 text-[var(--md-sys-color-primary)]" />
        <span>编辑原始表达式</span>
      </button>
      <button
        type="button"
        role="menuitem"
        data-testid="mb-context-edit"
        onClick={run(() => onEditObject(object.id))}
        className={MENU_ITEM_CLASS}
      >
        <Palette className="w-3.5 h-3.5 shrink-0 text-[var(--md-sys-color-primary)]" />
        <span>编辑属性（代数区）</span>
      </button>
      <div className="px-2.5 pt-1.5 pb-1 text-jj-10 font-medium text-[var(--md-sys-color-on-surface-variant)]">
        颜色
      </div>
      <div className="flex items-center gap-1 px-2.5 pb-1.5" role="group" aria-label="更改对象颜色">
        {colorOptions.map((option) => {
          const active = (object.color ?? 'primary') === option.value;
          return (
            <button
              key={option.value}
              type="button"
              role="menuitemradio"
              aria-checked={active}
              aria-label={`设为${option.label}`}
              title={option.label}
              data-testid={`mb-context-color-${option.value}`}
              onClick={run(() => onSetObjectColor(object.id, option.value))}
              className={`relative flex h-7 w-7 items-center justify-center rounded-full border transition-colors ${
                active
                  ? 'border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary-container)]'
                  : 'border-[var(--md-sys-color-outline-variant)] hover:bg-[var(--md-sys-color-surface-container-highest)]'
              }`}
            >
              <span className={`h-3.5 w-3.5 rounded-full ${option.dotClass}`} />
              {active && <Check className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]" />}
            </button>
          );
        })}
      </div>
      <button
        type="button"
        role="menuitem"
        data-testid="mb-context-hide"
        onClick={run(() => onToggleHidden(object.id))}
        className={MENU_ITEM_CLASS}
      >
        {object.hidden ? (
          <Eye className="w-3.5 h-3.5 shrink-0 text-[var(--md-sys-color-primary)]" />
        ) : (
          <EyeOff className="w-3.5 h-3.5 shrink-0 text-[var(--md-sys-color-on-surface-variant)]" />
        )}
        <span>{object.hidden ? '显示对象' : '隐藏对象'}</span>
      </button>
      <button
        type="button"
        role="menuitem"
        data-testid="mb-context-delete"
        onClick={run(() => onDelete(object.id))}
        className={`${MENU_ITEM_CLASS} text-jj-pink hover:bg-jj-pink/10 focus-visible:bg-jj-pink/10`}
      >
        <Trash2 className="w-3.5 h-3.5 shrink-0" />
        <span>删除此对象</span>
      </button>
    </div>
  ) : (
    <div
      ref={menuRef}
      role="menu"
      aria-label="数学画板菜单"
      tabIndex={-1}
      data-testid="mb-context-menu"
      data-mb-context-kind="canvas"
      onKeyDown={moveItemFocus}
      onContextMenu={(event) => event.preventDefault()}
      className="ui-motion-pop jj-menu-stagger overflow-y-auto overscroll-contain fixed z-[90] w-64 max-w-[calc(100vw-20px)] rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-high)] p-1.5 text-[var(--md-sys-color-on-surface)] shadow-2xl outline-none"
      style={{ left: position.left, top: position.top, transformOrigin: position.origin }}
    >
      <div className="px-2.5 pt-1.5 pb-1 text-jj-10 font-medium text-[var(--md-sys-color-on-surface-variant)]">
        数学画板
      </div>
      {menu.worldX !== null && menu.worldY !== null && (
        <button
          type="button"
          role="menuitem"
          data-testid="mb-context-add-point"
          onClick={run(() => onAddPointAt(menu.worldX as number, menu.worldY as number))}
          className={MENU_ITEM_CLASS}
        >
          <Crosshair className="w-3.5 h-3.5 shrink-0 text-[var(--md-sys-color-primary)]" />
          <span>在此添加点 ({formatCoord(menu.worldX)}, {formatCoord(menu.worldY)})</span>
        </button>
      )}
      <button
        type="button"
        role="menuitem"
        data-testid="mb-context-add-function"
        onClick={run(onAddFunction)}
        className={MENU_ITEM_CLASS}
      >
        <Sigma className="w-3.5 h-3.5 shrink-0 text-[var(--md-sys-color-primary)]" />
        <span>添加函数 y = x²</span>
      </button>
      <button
        type="button"
        role="menuitem"
        data-testid="mb-context-add-slider"
        onClick={run(onAddSlider)}
        className={MENU_ITEM_CLASS}
      >
        <SlidersHorizontal className="w-3.5 h-3.5 shrink-0 text-[var(--md-sys-color-tertiary)]" />
        <span>添加滑动条</span>
      </button>
      <button
        type="button"
        role="menuitemcheckbox"
        aria-checked={snapEnabled}
        data-testid="mb-context-toggle-snap"
        onClick={run(onToggleSnap)}
        className={MENU_ITEM_CLASS}
      >
        <Magnet className={`w-3.5 h-3.5 shrink-0 ${snapEnabled ? 'text-[var(--md-sys-color-primary)]' : 'text-[var(--md-sys-color-on-surface-variant)]'}`} />
        <span className="flex-1">自动吸附：{snapEnabled ? '开' : '关'}</span>
        {snapEnabled && <Check className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />}
      </button>
      <div role="group" aria-label="吸附类型" className="grid grid-cols-2 gap-1">
        {SNAP_KINDS.map(kind => (
          <button key={kind} type="button" role="menuitemcheckbox" aria-checked={snapKinds.includes(kind)}
            data-testid={'mb-context-snap-'+kind} onClick={() => onToggleSnapKind(kind)}
            className={MENU_ITEM_CLASS + ' aria-checked:bg-[var(--md-sys-color-secondary-container)] aria-checked:text-[var(--md-sys-color-on-secondary-container)]'}>
            <Check aria-hidden className={snapKinds.includes(kind) ? 'size-3.5' : 'size-3.5 invisible'} />
            {SNAP_LABELS[kind]}
          </button>
        ))}
      </div>
      <div className="my-1 h-px bg-[var(--md-sys-color-outline-variant)]" />
      <button
        type="button"
        role="menuitem"
        data-testid="mb-context-fit"
        onClick={run(onFitView)}
        className={MENU_ITEM_CLASS}
      >
        <Maximize2 className="w-3.5 h-3.5 shrink-0 text-[var(--md-sys-color-on-surface-variant)]" />
        <span>适配内容到视图</span>
      </button>
      <button
        type="button"
        role="menuitem"
        data-testid="mb-context-reset-view"
        onClick={run(onResetView)}
        className={MENU_ITEM_CLASS}
      >
        <RotateCcw className="w-3.5 h-3.5 shrink-0 text-[var(--md-sys-color-on-surface-variant)]" />
        <span>重置视图</span>
      </button>
      <div className="my-1 h-px bg-[var(--md-sys-color-outline-variant)]" />
      <button
        type="button"
        role="menuitem"
        data-testid="mb-context-clear"
        disabled={spec.objects.length === 0}
        onClick={run(onClear)}
        className={`${MENU_ITEM_CLASS} text-jj-pink hover:bg-jj-pink/10 focus-visible:bg-jj-pink/10`}
      >
        <Trash2 className="w-3.5 h-3.5 shrink-0" />
        <span>清空画板对象</span>
      </button>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
};

export default MathBoardContextMenu;
