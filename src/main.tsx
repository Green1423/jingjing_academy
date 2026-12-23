import React from 'react';
import ReactDOM from 'react-dom/client';
import App from '@/App';
import { isTauriRuntime } from '@/api/kernel';
import { AppErrorBoundary } from '@/components/AppErrorBoundary';
import '@/styles/index.css';

if (isTauriRuntime() && /Windows/i.test(navigator.userAgent)) {
  // WebView2 now delivers touchpad pinches as Ctrl+wheel. Let the target
  // consume them first, then suppress page scaling over the rest of the UI.
  const preventPagePinch = (event: WheelEvent) => {
    if (event.ctrlKey && event.cancelable && !event.defaultPrevented) event.preventDefault();
  };
  window.addEventListener('wheel', preventPagePinch, { passive: false });
  // Keep native touchscreen scrolling without zooming the entire desktop UI.
  document.documentElement.style.touchAction = 'pan-x pan-y';
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </React.StrictMode>,
);
