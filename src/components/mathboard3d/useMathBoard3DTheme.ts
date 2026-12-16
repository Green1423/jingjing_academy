import { useLayoutEffect, useState, type RefObject } from 'react';
import { readMathBoard3DTheme, type MathBoard3DTheme } from '@/utils/mathboard3d/theme';

/**
 * Resolve the 3D renderer theme from computed M3 CSS variables and refresh
 * whenever the app theme mutates documentElement style/class.
 */
export function useMathBoard3DTheme(hostRef: RefObject<HTMLElement | null>): MathBoard3DTheme {
  const [theme, setTheme] = useState<MathBoard3DTheme>(() => readMathBoard3DTheme(null));
  useLayoutEffect(() => {
    const update = () => setTheme(readMathBoard3DTheme(hostRef.current));
    update();
    let observer: MutationObserver | null = null;
    if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined') {
      observer = new MutationObserver(update);
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] });
    }
    const mq = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;
    mq?.addEventListener?.('change', update);
    return () => {
      observer?.disconnect();
      mq?.removeEventListener?.('change', update);
    };
  }, [hostRef]);
  return theme;
}
