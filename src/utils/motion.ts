import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';

/** User-selectable motion policy persisted locally and mirrored to <html data-motion>. */
export type MotionPreference = 'system' | 'full' | 'reduced' | 'off';

export const MOTION_PREFERENCE_EVENT = 'jj-motion-preference-change';
const QUERY = '(prefers-reduced-motion: reduce)';

function observeMotion(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const mq = window.matchMedia?.(QUERY);
  const observer = new MutationObserver(callback);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-motion'],
  });
  mq?.addEventListener?.('change', callback);
  window.addEventListener(MOTION_PREFERENCE_EVENT, callback);
  return () => {
    observer.disconnect();
    mq?.removeEventListener?.('change', callback);
    window.removeEventListener(MOTION_PREFERENCE_EVENT, callback);
  };
}

// All panels, including repeated pin badges, share one media listener and observer.
const motionListeners = new Set<() => void>();
let detachMotion: (() => void) | undefined;
function subscribe(callback: () => void): () => void {
  motionListeners.add(callback);
  detachMotion ??= observeMotion(() => {
    for (const listener of motionListeners) listener();
  });
  return () => {
    motionListeners.delete(callback);
    if (!motionListeners.size) {
      detachMotion?.();
      detachMotion = undefined;
    }
  };
}

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return true;
  const preference = document.documentElement.dataset.motion;
  if (preference === 'off' || preference === 'reduced') return true;
  if (preference === 'full') return false;
  return Boolean(window.matchMedia?.(QUERY).matches);
}

export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, prefersReducedMotion, () => false);
}

/** JS-driven camera/FLIP duration; reduced/off policies execute immediately. */
export const motionMs = (ms: number): number => (prefersReducedMotion() ? 0 : ms);

export function applyMotionPreference(preference: MotionPreference): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.motion = preference;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(MOTION_PREFERENCE_EVENT));
  }
}

// Read the shared ms tokens only at transition boundaries, never on each render.
function motionDuration(token: 'fast' | 'base'): number {
  const value = getComputedStyle(document.documentElement).getPropertyValue('--motion-jj-' + token);
  const ms = Number.parseFloat(value);
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Keeps a conditional panel mounted long enough to paint its exit animation.
 * `state` is immediately `closed` so CSS can react, while `mounted` stays true
 * for exitMs (zero under reduced/off). Rapid reopen cancels the pending unmount.
 */
export function usePresence(
  open: boolean,
  exitMs?: number,
): { mounted: boolean; state: 'open' | 'closed' } {
  const reduced = useReducedMotion();
  const [mounted, setMounted] = useState(open);
  // Mount a newly opened panel in its closed style for one paint, then flip
  // to open on the next animation frame so CSS transitions have a start value.
  // A panel that was already open on first render is shown immediately.
  const [entered, setEntered] = useState(open);
  useEffect(() => {
    if (open) {
      setMounted(true);
      if (reduced) {
        setEntered(true);
        return;
      }
      if (entered) return;
      const frame = window.requestAnimationFrame(() => setEntered(true));
      return () => window.cancelAnimationFrame(frame);
    }
    setEntered(false);
    if (!mounted) return;
    const delay = reduced ? 0 : exitMs ?? motionDuration('fast');
    if (delay <= 0) {
      setMounted(false);
      return;
    }
    const timer = window.setTimeout(() => setMounted(false), delay);
    return () => window.clearTimeout(timer);
  }, [open, exitMs, mounted, entered, reduced]);
  if (reduced) return { mounted: open, state: open ? 'open' : 'closed' };
  return { mounted, state: resolvePresenceState(open, entered) } as const;
}

/** Open styling is deferred until the frame after a closed-to-open mount. */
export function resolvePresenceState(open: boolean, entered: boolean): 'open' | 'closed' {
  return open && entered ? 'open' : 'closed';
}

/**
 * Keep the layout footprint through --motion-jj-fast. Interactivity follows
 * intent immediately, so autofocus works on mount and exits cannot trap Tab.
 */
export function usePanelPresence(open: boolean) {
  const { mounted, state } = usePresence(open);
  return {
    mounted: open || mounted,
    props: { 'data-state': state, inert: !open, 'aria-hidden': !open },
  };
}

// Deselecting an item must not empty its outgoing panel before the fade ends.
export function usePanelContent<T>(content: T | null) {
  const presence = usePanelPresence(content !== null);
  const last = useRef(content);
  useLayoutEffect(() => {
    if (content !== null || !presence.mounted) last.current = content;
  }, [content, presence.mounted]);
  return { ...presence, content: content ?? last.current };
}

/**
 * Drive several count-up values with one shared rAF loop. Progress cards show
 * four linked totals; separate hooks meant four browser callbacks per frame.
 */
export function useCountUpMany(targets: readonly number[], durationMs = 600): number[] {
  const reduced = useReducedMotion();
  const safeTargets = targets.map((target) => (Number.isFinite(target) ? target : 0));
  const targetSignature = safeTargets.join('\u001f');
  const [values, setValues] = useState(() => (reduced ? safeTargets : safeTargets.map(() => 0)));
  const previousRef = useRef(reduced ? safeTargets : safeTargets.map(() => 0));
  useEffect(() => {
    if (reduced || durationMs <= 0 || typeof requestAnimationFrame === 'undefined') {
      previousRef.current = safeTargets;
      setValues(safeTargets);
      return;
    }
    const from = previousRef.current;
    const deltas = safeTargets.map((target, index) => target - (from[index] ?? 0));
    if (deltas.every((delta) => Math.abs(delta) < 1e-9)) {
      previousRef.current = safeTargets;
      setValues(safeTargets);
      return;
    }
    let frame = 0;
    const started = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - started) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = safeTargets.map((target, index) =>
        progress >= 1 ? target : (from[index] ?? 0) + deltas[index] * eased,
      );
      previousRef.current = next;
      setValues(next);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [targetSignature, durationMs, reduced]);
  return values;
}

export function useCountUp(target: number, durationMs = 600): number {
  return useCountUpMany([target], durationMs)[0] ?? 0;
}

/** Returns ids that arrived after the first render; historical rows never animate in. */
const EMPTY_FRESH_IDS: ReadonlySet<string> = new Set();

export function useFreshIds(ids: readonly string[]): ReadonlySet<string> {
  const reduced = useReducedMotion();
  const seenRef = useRef<Set<string> | null>(null);
  if (seenRef.current === null) seenRef.current = new Set(ids);
  const signature = ids.join('\u001f');
  const cacheRef = useRef<{ signature: string; fresh: ReadonlySet<string> } | null>(null);
  const [settledSignature, setSettledSignature] = useState<string | null>(null);
  if (cacheRef.current?.signature !== signature) {
    cacheRef.current = {
      signature,
      fresh: new Set(ids.filter((id) => !seenRef.current?.has(id))),
    };
  }
  useEffect(() => {
    for (const id of signature ? signature.split('\u001f') : []) seenRef.current?.add(id);
    if (reduced || !signature || cacheRef.current?.fresh.size === 0) return;
    // Entrance styling is temporary. WebView may throttle/pause a CSS animation
    // while freshly generated nodes are still outside the first-paint viewport;
    // its backwards fill would otherwise leave `opacity: 0` indefinitely. Remove
    // the marker after the animation window so the natural visible style wins.
    const timer = window.setTimeout(() => setSettledSignature(signature), 700);
    return () => window.clearTimeout(timer);
  }, [signature, reduced]);
  return reduced || settledSignature === signature ? EMPTY_FRESH_IDS : cacheRef.current.fresh;
}

const captureFreezeCounts = new WeakMap<Element, { depth: number; previous: string | null }>();

/** Marks a DOM subtree as a screenshot/export surface so CSS motion freezes. */
export async function withMotionFrozen<T>(
  task: () => Promise<T>,
  target?: Element | null,
): Promise<T> {
  const root = target ?? (typeof document !== 'undefined' ? document.documentElement : null);
  if (!root) return task();
  const state = captureFreezeCounts.get(root);
  if (state) {
    state.depth += 1;
  } else {
    captureFreezeCounts.set(root, { depth: 1, previous: root.getAttribute('data-jj-capturing') });
    root.setAttribute('data-jj-capturing', '');
  }
  try {
    return await task();
  } finally {
    const current = captureFreezeCounts.get(root);
    if (current) {
      current.depth -= 1;
      if (current.depth <= 0) {
        captureFreezeCounts.delete(root);
        if (current.previous === null) root.removeAttribute('data-jj-capturing');
        else root.setAttribute('data-jj-capturing', current.previous);
      }
    }
  }
}

/** The native root snapshot intercepts pointer hits. Apply the palette in one
 * step and limit feedback to the theme control that initiated the change. */
export function switchThemeWithReveal(
  apply: () => void,
  origin?: { x: number; y: number },
): void {
  apply();
  if (!origin || prefersReducedMotion() || document.documentElement.hasAttribute('data-jj-capturing')) return;
  const control = document.elementFromPoint(origin.x, origin.y)?.closest('button');
  if (control && control === document.activeElement) {
    control.animate?.({ opacity: [0.92, 1] }, { duration: motionDuration('base'), easing: getComputedStyle(control).getPropertyValue('--ease-jj-standard').trim() || 'linear' });
  }
}
