export interface ConfirmActionOptions {
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
}

export interface PendingConfirmAction {
  id: number;
  options: Required<ConfirmActionOptions>;
}

type Listener = () => void;
let nextId = 1;
let pending: PendingConfirmAction | null = null;
let pendingResolve: ((accepted: boolean) => void) | null = null;
const listeners = new Set<Listener>();

function emit() {
  for (const listener of listeners) listener();
}

export function subscribeConfirmAction(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getPendingConfirmAction(): PendingConfirmAction | null {
  return pending;
}

/**
 * Promise-based in-app confirmation. A newer request replaces the old one and
 * resolves that request as cancelled; no native blocking browser dialog.
 */
export function confirmAction(options: ConfirmActionOptions): Promise<boolean> {
  return new Promise((resolve) => {
    pendingResolve?.(false);
    pendingResolve = resolve;
    pending = {
      id: nextId++,
      options: {
        title: options.title,
        description: options.description,
        confirmLabel: options.confirmLabel ?? '确认',
        cancelLabel: options.cancelLabel ?? '取消',
      },
    };
    emit();
  });
}

export function resolveConfirmAction(id: number, accepted: boolean): void {
  if (!pending || pending.id !== id) return;
  const resolve = pendingResolve;
  pending = null;
  pendingResolve = null;
  resolve?.(accepted);
  emit();
}
