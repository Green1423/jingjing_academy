import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Trash2 } from 'lucide-react';
import { useState, type ComponentPropsWithoutRef } from 'react';
import { createPortal } from 'react-dom';
import { SafeDropdownContent } from '@/components/ui/SafeMenuContent';

type Props = ComponentPropsWithoutRef<'div'> & { name: string; onDelete: () => void };

/** Mount the anchored menu only on demand, including inside the mobile dialog. */
export function SliderContextMenu({ name, onDelete, children, ...props }: Props) {
  const [anchor, setAnchor] = useState<{ left: number; top: number; target: HTMLElement | null } | null>(null);
  return (
    <div {...props} onContextMenu={event => {
      if ((event.target as Element).closest('input:not([type="range"]),textarea,[contenteditable="true"]')) return;
      event.preventDefault();
      event.stopPropagation();
      if ((event.nativeEvent as PointerEvent).pointerType === 'touch') return;
      const bounds = event.currentTarget.getBoundingClientRect();
      const target = document.activeElement instanceof HTMLElement && event.currentTarget.contains(document.activeElement)
        ? document.activeElement : null;
      setAnchor(event.clientX || event.clientY
        ? { left: event.clientX, top: event.clientY, target }
        : { left: bounds.left + 12, top: bounds.top + bounds.height / 2, target });
    }}>
      {children}
      {anchor && createPortal(
        <DropdownMenu.Root open onOpenChange={open => { if (!open) setAnchor(null); }}>
          <DropdownMenu.Trigger aria-hidden="true" tabIndex={-1} style={{ left: anchor.left, top: anchor.top }}
            className="pointer-events-none fixed h-px w-px opacity-0" />
          <DropdownMenu.Portal>
            <SafeDropdownContent align="start" sideOffset={2} aria-label="滑动条操作"
              data-testid="mb-slider-menu" onCloseAutoFocus={event => {
                event.preventDefault();
                if (anchor.target?.isConnected) anchor.target.focus({ preventScroll: true });
              }}
              onContextMenu={event => { event.preventDefault(); event.stopPropagation(); }}
              className="z-[100] max-w-full rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-high)] p-1.5 shadow-xl">
              <DropdownMenu.Item onSelect={onDelete} data-testid="mb-slider-delete"
                className="flex cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-jj-12 text-[var(--md-sys-color-error)] outline-none focus:bg-[var(--md-sys-color-error-container)]">
                <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 [overflow-wrap:anywhere]">删除滑动条 {name}（含依赖）</span>
              </DropdownMenu.Item>
            </SafeDropdownContent>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>,
        document.body,
      )}
    </div>
  );
}
