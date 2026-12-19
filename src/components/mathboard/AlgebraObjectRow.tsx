import React from 'react';
import { Eye, EyeOff, Trash2 } from 'lucide-react';

type DataAttributes = Record<`data-${string}`, string | undefined>;

export interface AlgebraObjectRowTestIds {
  row?: string;
  color?: string;
  select?: string;
  eye?: string;
  delete?: string;
}

export interface AlgebraObjectRowDataAttributes {
  row?: DataAttributes;
  color?: DataAttributes;
  select?: DataAttributes;
  eye?: DataAttributes;
  delete?: DataAttributes;
}

export interface AlgebraObjectRowProps {
  active: boolean;
  hidden?: boolean;
  /** Display name used in accessibility labels. */
  name: string;
  colorLabel: string;
  colorTitle?: string;
  /** Board-specific color dot/circle (theme classes vs resolved 3D CSS var). */
  swatch: React.ReactNode;
  icon?: React.ReactNode;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  badges?: React.ReactNode;
  onCycleColor: () => void;
  onSelect: () => void;
  /** Double-click the equation/name to edit its defining expression. */
  onDoubleClick?: () => void;
  onToggleHidden: () => void;
  /** Row-level context menu (stop browser native menu and open board actions). */
  onContextMenu?: (event: React.MouseEvent<HTMLDivElement>) => void;
  /** 2D has no per-row delete; 3D exposes it here. */
  onDelete?: () => void;
  /** 2D's historic eye button means "visible"; 3D's means "hidden". */
  eyePressedWhenHidden?: boolean;
  testIds?: AlgebraObjectRowTestIds;
  dataAttributes?: AlgebraObjectRowDataAttributes;
  compact?: boolean;
}

/**
 * Shared algebra-list row skeleton: color cycle, selectable equation/title,
 * hidden eye toggle and optional delete. 2D/3D supply their own formula text,
 * icon/badges and test/data hooks without duplicating button behaviour/styles.
 */
export const AlgebraObjectRow: React.FC<AlgebraObjectRowProps> = ({
  active, hidden = false, name, colorLabel, colorTitle, swatch, icon, title, subtitle, badges,
  onCycleColor, onSelect, onDoubleClick, onToggleHidden, onContextMenu, onDelete, eyePressedWhenHidden = true,
  testIds, dataAttributes, compact = false,
}) => (
  <div
    {...dataAttributes?.row}
    data-testid={testIds?.row}
    onContextMenu={onContextMenu}
    className={`group mx-1.5 flex items-start rounded-xl py-1.5 transition-colors ${
      compact ? 'gap-1 px-1.5' : 'gap-1.5 px-2'
    } ${
      active
        ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
        : 'hover:bg-[var(--md-sys-color-surface-container-high)]'
    }`}
  >
    <button
      type="button"
      {...dataAttributes?.color}
      data-testid={testIds?.color}
      title={colorTitle ?? `颜色：${colorLabel}`}
      aria-label={`切换 ${name} 的颜色，当前${colorLabel}`}
      onClick={onCycleColor}
      className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] transition-transform hover:scale-110"
    >
      {swatch}
    </button>
    <button
      type="button"
      {...dataAttributes?.select}
      data-testid={testIds?.select}
      title="选中并在画板上高亮此对象"
      aria-label={`选中 ${name}`}
      onClick={onSelect}
      onDoubleClick={onDoubleClick}
      className="min-w-0 flex-1 py-0.5 text-left"
    >
      <span className="flex min-w-0 items-start gap-1.5">
        {icon}
        <span className="min-w-0 flex-1">
          <span className="block">{title}</span>
          {badges}
        </span>
      </span>
      {subtitle && (
        <span className={`mt-0.5 block break-words ${active ? 'opacity-85' : 'text-[var(--md-sys-color-on-surface-variant)]'}`}>
          {subtitle}
        </span>
      )}
    </button>
    <button
      type="button"
      {...dataAttributes?.eye}
      data-testid={testIds?.eye}
      aria-label={hidden ? `显示 ${name}` : `隐藏 ${name}`}
      aria-pressed={eyePressedWhenHidden ? hidden : !hidden}
      title={hidden ? '显示对象' : '隐藏对象（保留在代数区中）'}
      onClick={onToggleHidden}
      className={`shrink-0 rounded-full p-1 transition-colors ${
        active
          ? 'hover:bg-[var(--md-sys-color-primary)]/20'
          : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)]'
      }`}
    >
      {hidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
    </button>
    {onDelete && (
      <button
        type="button"
        {...dataAttributes?.delete}
        data-testid={testIds?.delete}
        aria-label={`删除 ${name}`}
        title={`删除 ${name}`}
        onClick={onDelete}
        className="shrink-0 rounded-full p-1 text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:bg-jj-pink/10 hover:text-jj-pink"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    )}
  </div>
);
