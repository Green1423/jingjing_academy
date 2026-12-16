import type { FC } from 'react';

export type MathBoardDimension = '2d' | '3d';

export interface MathBoardModeSwitchProps {
  mode: MathBoardDimension;
  onChange?: (mode: MathBoardDimension) => void;
  /**
   * Enabled by the 3D integration once a 3D board engine/view is wired into
   * MathBoardView (see the `threeDView` prop). Until then the 3D tab is shown
   * disabled so the header layout is already final.
   */
  enable3d?: boolean;
  className?: string;
}

/**
 * Compact 2D / 3D dimension switcher for the math-board header. Shared seam
 * for the 2D engine and the incoming 3D engine: pass `enable3d` and an
 * `onChange` that swaps the workspace view.
 */
export const MathBoardModeSwitch: FC<MathBoardModeSwitchProps> = ({
  mode,
  onChange,
  enable3d = false,
  className = '',
}) => {
  const base = 'inline-flex items-center justify-center gap-1 min-w-[38px] px-2.5 py-1 rounded-full text-jj-11 font-semibold transition-colors';
  return (
    <div
      role="tablist"
      aria-label="画板维度"
      data-testid="mb-mode-switch"
      className={`inline-flex items-center p-0.5 rounded-full bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] shrink-0 ${className}`}
    >
      <button
        type="button"
        role="tab"
        data-testid="mb-mode-2d"
        aria-selected={mode === '2d'}
        onClick={() => onChange?.('2d')}
        className={`${base} ${
          mode === '2d'
            ? 'bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] shadow-sm'
            : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]'
        }`}
      >
        2D
      </button>
      <button
        type="button"
        role="tab"
        data-testid="mb-mode-3d"
        aria-selected={mode === '3d'}
        disabled={!enable3d}
        title={enable3d ? '切换到 3D 数学画板' : '3D 数学画板即将接入（等待 3D 引擎）'}
        onClick={() => { if (enable3d) onChange?.('3d'); }}
        className={`${base} ${
          mode === '3d'
            ? 'bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] shadow-sm'
            : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]'
        } disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-transparent`}
      >
        3D
      </button>
    </div>
  );
};

export default MathBoardModeSwitch;
