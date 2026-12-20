import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface AppErrorBoundaryState {
  error: Error | null;
}

/**
 * Last-resort UI boundary. A malformed persisted document or a view-level
 * render exception must not leave the whole WebView as a blank page.
 */
export class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  AppErrorBoundaryState
> {
  state: AppErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[AppErrorBoundary]', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <main className="h-dvh w-full flex items-center justify-center p-6 bg-[var(--md-sys-color-surface)] text-[var(--md-sys-color-on-surface)]">
        <section
          role="alert"
          className="w-full max-w-lg rounded-3xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] p-6 space-y-3 text-center"
        >
          <AlertTriangle className="w-8 h-8 mx-auto text-[var(--md-sys-color-error)]" aria-hidden="true" />
          <h1 className="text-lg font-semibold">界面遇到了问题</h1>
          <p className="text-jj-13 text-[var(--md-sys-color-on-surface-variant)]">
            已保存的笔记本不会因此删除。请重新加载界面；若仍无法打开，可在重新加载后从笔记本入口导出数据备份。
          </p>
          <p className="text-jj-11 break-words rounded-xl bg-[var(--md-sys-color-error-container)] text-[var(--md-sys-color-on-error-container)] p-2.5">
            {this.state.error.message || String(this.state.error)}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]"
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            重新加载界面
          </button>
        </section>
      </main>
    );
  }
}
