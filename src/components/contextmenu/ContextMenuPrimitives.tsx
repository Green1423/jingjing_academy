import type { ReactNode } from 'react';
import { InlineMath } from '@/components/MathMarkdown';

const MENU_BUTTON_CLASS =
  'w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs text-left text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container-highest)] transition-colors disabled:opacity-40';

type MenuItemTone = 'default' | 'danger' | 'confirm';

const TONE_CLASS_NAMES: Record<MenuItemTone, string> = {
  default: MENU_BUTTON_CLASS,
  danger: `${MENU_BUTTON_CLASS} !text-[var(--md-sys-color-error)] hover:!bg-[var(--md-sys-color-error-container)]`,
  confirm: `${MENU_BUTTON_CLASS} !bg-[var(--md-sys-color-error-container)] !text-[var(--md-sys-color-error)] font-medium`,
};

interface ContextMenuItemProps {
  icon: ReactNode;
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  tone?: MenuItemTone;
  labelClassName?: string;
}

export function ContextMenuItem({
  icon,
  children,
  onClick,
  disabled,
  tone = 'default',
  labelClassName,
}: ContextMenuItemProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={TONE_CLASS_NAMES[tone]}
    >
      {icon}
      <span className={labelClassName}>{children}</span>
    </button>
  );
}

interface ContextMenuHeaderProps {
  label: string;
  subtitle?: string;
}

export function ContextMenuHeader({ label, subtitle }: ContextMenuHeaderProps) {
  return (
    <div className="px-3 py-1.5 mb-1 border-b border-[var(--md-sys-color-outline-variant)]/70 flex items-center justify-between gap-2">
      <span className="text-jj-10-5 font-semibold text-[var(--md-sys-color-primary)] truncate">
        <InlineMath text={label} />
      </span>
      {subtitle && (
        <span className="text-jj-10 text-[var(--md-sys-color-on-surface-variant)] truncate max-w-[110px]">
          <InlineMath text={subtitle} />
        </span>
      )}
    </div>
  );
}

export function ContextMenuSeparator() {
  return <div className="my-1 border-t border-[var(--md-sys-color-outline-variant)]" />;
}
