import { useSyncExternalStore } from 'react';

export interface ViewportProfile {
  width: number;
  height: number;
  aspect: number;
  /** Portrait or narrow viewport where Tailwind's `md:` breakpoint is inactive. */
  isNarrow: boolean;
  /** Landscape phone or ultra-short wide viewport (e.g. 2.17:1 like 868x400, 844x390, 932x430). */
  isLandscapePhone: boolean;
  /** Ultra-short vertical height where persistent chrome consumes too much of the stage. */
  isUltraShort: boolean;
  /** Moderately short viewport where secondary docks benefit from collapsing. */
  isShortViewport: boolean;
  /** Any phone-class viewport (portrait narrow OR landscape 2.17:1 phone). */
  isPhoneLike: boolean;
  /** Compact viewport where secondary panels, minimaps, outlines, and split panes default collapsed. */
  isCompact: boolean;
}

const DEFAULT_DESKTOP_PROFILE: ViewportProfile = {
  width: 1280,
  height: 800,
  aspect: 1.6,
  isNarrow: false,
  isLandscapePhone: false,
  isUltraShort: false,
  isShortViewport: false,
  isPhoneLike: false,
  isCompact: false,
};

/**
 * Classify a viewport dimension pair into semantic layout buckets.
 *
 * Key case: modern 2.17:1 phones in landscape (e.g. 868×400, 844×390, 932×430,
 * 780×360) cross Tailwind's `md:` (768px) width breakpoint while leaving very
 * little vertical height. `isLandscapePhone` and `isPhoneLike` catch those so
 * secondary chrome auto-collapses/auto-hides instead of crowding the stage.
 */
export function classifyViewportProfile(width: number, height: number): ViewportProfile {
  const safeW = Math.max(1, Number.isFinite(width) ? Math.round(width) : 1280);
  const safeH = Math.max(1, Number.isFinite(height) ? Math.round(height) : 800);
  const aspect = safeW / safeH;
  const isNarrow = safeW < 768;
  const isUltraShort = safeH <= 520;
  const isShortViewport = safeH <= 680;
  const isLandscapePhone =
    safeW >= 480 && (safeH <= 500 || (aspect >= 1.75 && safeH <= 560));
  const isPhoneLike = isNarrow || isLandscapePhone;
  const isCompact = isPhoneLike || isShortViewport;
  return {
    width: safeW,
    height: safeH,
    aspect,
    isNarrow,
    isLandscapePhone,
    isUltraShort,
    isShortViewport,
    isPhoneLike,
    isCompact,
  };
}

// React Flow uses these numeric dimensions for both the SVG viewBox and hit testing.
// Keep the 1px frame outside the content box so it never clips the mask.
export const miniMapStyle = {
  compact: { width: 130, height: 80, boxSizing: 'content-box' },
  regular: { width: 182, height: 118, boxSizing: 'content-box' },
} as const;

export function getViewportProfile(): ViewportProfile {
  if (typeof window === 'undefined') return DEFAULT_DESKTOP_PROFILE;
  return classifyViewportProfile(window.innerWidth, window.innerHeight);
}

// Share one pair of DOM listeners and a single frame across all stage controls.
let snapshot = DEFAULT_DESKTOP_PROFILE;
let frame: number | null = null;
const listeners = new Set<() => void>();

function readProfile(): ViewportProfile {
  if (typeof window === 'undefined') return DEFAULT_DESKTOP_PROFILE;
  const width = Math.max(1, window.innerWidth);
  const height = Math.max(1, window.innerHeight);
  if (snapshot.width !== width || snapshot.height !== height) {
    snapshot = classifyViewportProfile(width, height);
  }
  return snapshot;
}

function scheduleResize() {
  if (frame !== null) return;
  frame = window.requestAnimationFrame(() => {
    frame = null;
    for (const listener of listeners) listener();
  });
}

function subscribe(listener: () => void) {
  if (listeners.size === 0) {
    window.addEventListener('resize', scheduleResize, { passive: true });
    window.addEventListener('orientationchange', scheduleResize, { passive: true });
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size !== 0) return;
    window.removeEventListener('resize', scheduleResize);
    window.removeEventListener('orientationchange', scheduleResize);
    if (frame !== null) window.cancelAnimationFrame(frame);
    frame = null;
  };
}

export function useViewportProfile(): ViewportProfile {
  return useSyncExternalStore(subscribe, readProfile, () => DEFAULT_DESKTOP_PROFILE);
}

// Match the desktop drawer breakpoint without rerendering on keyboard height changes.
export function useNarrowViewport(): boolean {
  return useSyncExternalStore(subscribe, () => readProfile().isNarrow, () => false);
}

/** Heavy canvases only need a notification when crossing a layout breakpoint. */
export function useCompactViewport(): boolean {
  return useSyncExternalStore(subscribe, () => readProfile().isCompact, () => false);
}
