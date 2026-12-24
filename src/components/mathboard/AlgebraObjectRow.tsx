import React from 'react';
import { renderKatex } from '@/components/MathMarkdown';
import { algebraDisplayTex } from '@/utils/mathboard/algebraDisplay';
import { Eye, EyeOff, Trash2 } from 'lucide-react';

// Slider previews and selection changes must not reparse unchanged formulas.
const AlgebraFormula = React.memo(function AlgebraFormula({ source }: { source: string }) {
  const tex = algebraDisplayTex(source);
  const html = tex && renderKatex('\\displaystyle ' + tex, false, source);
  if (!html || !html.includes('class="katex"') || html.includes('katex-error')) {
    return <span className="whitespace-pre-wrap font-mono [overflow-wrap:anywhere]">{source}</span>;
  }
  return <span aria-hidden="true" className="block min-w-0 overflow-x-auto px-0.5 py-1"
    dangerouslySetInnerHTML={{ __html: html }} />;
});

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
  warning?: string;
  hidden?: boolean;
  /** Visible definition, also used to identify this row to screen readers. */
  name: string;
  colorLabel: string;
  colorTitle?: string;
  /** Board-specific color dot/circle (theme classes vs resolved 3D CSS var). */
  swatch: React.ReactNode;
  onCycleColor: () => void;
  onSelect: React.MouseEventHandler<HTMLButtonElement>;
  /** Double-click the equation/name to edit its defining expression. */
  onDoubleClick?: () => void;
  onToggleHidden: () => void;
  /** Row-level context menu (stop browser native menu and open board actions). */
  onContextMenu?: (event: React.MouseEvent<HTMLDivElement>) => void;
  /** Warning rows can be removed directly, even without a property editor. */
  onDelete?: () => void;
  /** 2D's historic eye button means "visible"; 3D's means "hidden". */
  eyePressedWhenHidden?: boolean;
  testIds?: AlgebraObjectRowTestIds;
  dataAttributes?: AlgebraObjectRowDataAttributes;
  compact?: boolean;
}

/**
 * One selectable definition, with the same color and visibility controls in both dimensions.
 */
export const AlgebraObjectRow: React.FC<AlgebraObjectRowProps> = ({
  active, warning, hidden = false, name, colorLabel, colorTitle, swatch,
  onCycleColor, onSelect, onDoubleClick, onToggleHidden, onContextMenu, onDelete, eyePressedWhenHidden = true,
  testIds, dataAttributes, compact = false,
}) => (
  <div
    {...dataAttributes?.row}
    data-testid={testIds?.row}
    onContextMenu={onContextMenu}
    className={`group mx-1.5 flex items-center rounded-xl py-1.5 ${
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
      title={warning ?? "选中并编辑属性"} aria-description={warning}
      aria-pressed={active}
      aria-label={`选中 ${name}`}
      onClick={onSelect}
      onDoubleClick={onDoubleClick}
      className="min-w-0 flex-1 py-0.5 text-left"
    >
      <span className={`flex min-w-0 items-center gap-1 text-jj-13 leading-relaxed ${active ? 'font-semibold' : 'font-medium'} ${hidden ? 'opacity-60 line-through' : ''}`}>
        {warning && <span role="img" aria-label={warning} title={warning} data-testid="mb-undrawable" className="shrink-0">⚠️ </span>}
        <AlgebraFormula source={name} />
      </span>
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
