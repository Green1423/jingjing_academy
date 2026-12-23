import React from 'react';
import { useAcademyStore } from '@/store/useAcademyStore';

export function LoadingStatus({ label, inline = false }: { label: string; inline?: boolean }) {
  return (
    <div role="status" aria-live="polite" aria-atomic="true"
      className={inline ? 'pointer-events-none fixed inset-x-0 top-[env(safe-area-inset-top,0px)] z-[110]' :
        'relative grid h-full w-full min-h-0 place-items-center overflow-hidden bg-[var(--md-sys-color-surface)]'}>
      <div aria-hidden="true" className="absolute inset-x-0 top-0 h-0.5 overflow-hidden bg-[var(--md-sys-color-surface-container-high)]">
        <div className="jj-loading-track h-full w-1/3 rounded-full bg-[var(--md-sys-color-primary)]" />
      </div>
      <span className={inline ? 'sr-only' : 'text-xs text-[var(--md-sys-color-on-surface-variant)]'}>{label}</span>
    </div>
  );
}

export function NotebookTransferStatus() {
  const action = useAcademyStore(s => s.notebookTransfer);
  return action ? <LoadingStatus inline label={action === 'import' ? '正在导入笔记本' : '正在导出笔记本'} /> : null;
}

/** Keep draft-bearing dialogs alive after their first use. Each lazy import
 * has its own boundary so loading another dialog cannot hide an active one. */
export function DeferredDialog({ active, label, children, retain = false }: React.PropsWithChildren<{
  active: boolean; label: string; retain?: boolean;
}>) {
  const [used, setUsed] = React.useState(false);
  React.useEffect(() => {
    if (active && retain) setUsed(true);
  }, [active, retain]);
  if (!active && !used) return null;
  return (
    <React.Suspense fallback={active ? <LoadingStatus inline label={label} /> : null}>
      {children}
    </React.Suspense>
  );
}
