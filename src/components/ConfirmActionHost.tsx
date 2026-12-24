import { MathText } from '@/components/DeferredInlineMath';
import React, { useSyncExternalStore } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  getPendingConfirmAction,
  resolveConfirmAction,
  subscribeConfirmAction,
} from '@/utils/confirmAction';

/** App-level host for destructive actions from editors and unmounted menus. */
export const ConfirmActionHost: React.FC = () => {
  const pending = useSyncExternalStore(subscribeConfirmAction, getPendingConfirmAction, () => null);
  if (!pending) return null;
  const { id, options } = pending;
  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) resolveConfirmAction(id, false); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="jj-overlay fixed inset-0 z-[90] bg-[var(--md-sys-color-scrim)]/55" />
        <Dialog.Content
          data-testid="confirm-action-dialog"
          className="fixed left-1/2 top-1/2 z-[91] w-[min(430px,92vw)] -translate-x-1/2 -translate-y-1/2 jj-dialog-content jj-dialog-surface max-h-[90dvh] overflow-y-auto overscroll-contain p-6 wrap-anywhere space-y-4"
          onEscapeKeyDown={(event) => { event.preventDefault(); resolveConfirmAction(id, false); }}
        >
          <Dialog.Title className="text-jj-headline-small font-normal text-[var(--md-sys-color-on-surface)]">
            <MathText text={options.title} />
          </Dialog.Title>
          <Dialog.Description className="text-sm leading-relaxed whitespace-pre-line text-[var(--md-sys-color-on-surface-variant)]">
            <MathText text={options.description} />
          </Dialog.Description>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              data-testid="confirm-action-cancel"
              onClick={() => resolveConfirmAction(id, false)}
              className="jj-btn-lg jj-state-layer rounded-full min-h-10 px-4 text-sm font-medium text-[var(--md-sys-color-primary)]"
            >
              {options.cancelLabel}
            </button>
            <button
              type="button"
              data-testid="confirm-action-accept"
              onClick={() => resolveConfirmAction(id, true)}
              className="jj-btn-lg jj-state-layer rounded-full bg-[var(--md-sys-color-error)] text-[var(--md-sys-color-on-error)] min-h-10 px-4 text-sm font-medium"
            >
              {options.confirmLabel}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
