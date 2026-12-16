/**
 * Resolve JSXGraph colors from the live M3 theme tokens (computed CSS vars).
 * The palette module is the single source of fixed fallback colors — this file
 * intentionally contains no color literals.
 */
import type { MathBoardColor } from '@/types/mathboard';
import { FIXED_COLORS } from '@/theme/palette';

export interface MathBoardTheme {
  primary: string;
  secondary: string;
  tertiary: string;
  error: string;
  muted: string;
  text: string;
  grid: string;
  axis: string;
  background: string;
  surface: string;
  /** Resolved color for each semantic MathBoardColor token. */
  semantic: Record<MathBoardColor, string>;
}

function parseColorToChannels(color: string): [number, number, number] | null {
  const value = color.trim().toLowerCase();
  if (!value || value === 'transparent') return null;
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(value);
  if (hex) {
    const raw = hex[1];
    const full = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw;
    return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
  }
  const rgb = /^rgba?\(([^)]+)\)$/.exec(value);
  if (rgb) {
    const parts = rgb[1].split(/[\s,/]+/).filter(Boolean).map((p) => parseFloat(p));
    if (parts.length >= 3 && parts.slice(0, 3).every((n) => Number.isFinite(n))) {
      return [parts[0], parts[1], parts[2]];
    }
  }
  return null;
}

/** Add alpha to any computed CSS color; returns the original value when unparseable. */
export function colorWithAlpha(color: string, alpha: number): string {
  const channels = parseColorToChannels(color);
  if (!channels) return color;
  const a = Math.max(0, Math.min(1, alpha));
  return `rgba(${Math.round(channels[0])}, ${Math.round(channels[1])}, ${Math.round(channels[2])}, ${a})`;
}

function isTransparent(color: string): boolean {
  if (!color) return true;
  const lower = color.replace(/\s+/g, '').toLowerCase();
  return lower === 'transparent' || /^rgba\([^)]*,0(\.0+)?\)$/.test(lower);
}

/**
 * Read the resolved theme from computed styles. `host` should be an element
 * inside the app root (so the M3 CSS variables are inherited); falls back to
 * fixed palette colors when no stylesheet is present (e.g. unit tests).
 */
export function readMathBoardTheme(host?: HTMLElement | null): MathBoardTheme {
  const element = host ?? (typeof document !== 'undefined' ? document.body : null);
  const readVar = (name: string, fallback: string): string => {
    if (!element || typeof getComputedStyle !== 'function') return fallback;
    try {
      const value = getComputedStyle(element).getPropertyValue(name).trim();
      return value || fallback;
    } catch {
      return fallback;
    }
  };
  const primary = readVar('--md-sys-color-primary', FIXED_COLORS.sky);
  const secondary = readVar('--md-sys-color-secondary', FIXED_COLORS.amber);
  const tertiary = readVar('--md-sys-color-tertiary', FIXED_COLORS.gold);
  const error = readVar('--md-sys-color-error', FIXED_COLORS.pink);
  const muted = readVar('--md-sys-color-on-surface-variant', FIXED_COLORS.slateText);
  const text = readVar('--md-sys-color-on-surface', FIXED_COLORS.ink);
  const outline = readVar('--md-sys-color-outline-variant', FIXED_COLORS.mistLower);
  const surface = readVar('--md-sys-color-surface-container', FIXED_COLORS.paper);
  let background = readVar('--md-sys-color-surface-container-lowest', FIXED_COLORS.white);
  if (element && typeof getComputedStyle === 'function') {
    try {
      const own = getComputedStyle(element).backgroundColor;
      if (!isTransparent(own)) background = own;
    } catch {
      // ignore
    }
  }
  return {
    primary,
    secondary,
    tertiary,
    error,
    muted,
    text,
    grid: colorWithAlpha(outline, 0.55),
    axis: colorWithAlpha(muted, 0.55),
    background,
    surface,
    semantic: {
      primary,
      secondary,
      tertiary,
      error,
      muted: colorWithAlpha(muted, 0.9),
    },
  };
}
