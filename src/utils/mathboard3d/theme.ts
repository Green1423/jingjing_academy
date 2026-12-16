/**
 * Resolve M3 theme tokens for the SVG 3D renderer. No color literals live here:
 * computed CSS vars are read at runtime and fall back to the shared palette.
 */
import type { MathBoardColor } from '@/types/mathboard';
import { FIXED_COLORS } from '@/theme/palette';

export interface MathBoard3DTheme {
  primary: string;
  secondary: string;
  tertiary: string;
  error: string;
  muted: string;
  text: string;
  axis: string;
  grid: string;
  background: string;
  surface: string;
  semantic: Record<MathBoardColor, string>;
}

function parseChannels(color: string): [number, number, number, number] | null {
  const value = color.trim().toLowerCase();
  if (!value || value === 'transparent') return null;
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(value);
  if (hex) {
    const raw = hex[1];
    const full = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw;
    const a = full.length === 8 ? parseInt(full.slice(6, 8), 16) / 255 : 1;
    return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16), a];
  }
  const rgb = /^rgba?\(([^)]+)\)$/.exec(value);
  if (rgb) {
    const parts = rgb[1].split(/[\s,/]+/).filter(Boolean).map((p) => parseFloat(p));
    if (parts.length >= 3 && parts.slice(0, 3).every((n) => Number.isFinite(n))) {
      const a = parts.length >= 4 && Number.isFinite(parts[3]) ? Math.max(0, Math.min(1, parts[3])) : 1;
      return [parts[0], parts[1], parts[2], a];
    }
  }
  return null;
}

/**
 * Multiply an existing CSS color's alpha by `alpha` (returns the input when
 * unparseable). M3 outline tokens already carry low alpha; multiplying keeps
 * the grid subtle in both light and dark themes.
 */
export function mathBoard3DAlpha(color: string, alpha: number): string {
  const channels = parseChannels(color);
  if (!channels) return color;
  const a = Math.max(0, Math.min(1, channels[3] * Math.max(0, Math.min(1, alpha))));
  return `rgba(${Math.round(channels[0])}, ${Math.round(channels[1])}, ${Math.round(channels[2])}, ${a})`;
}

function isTransparent(color: string): boolean {
  if (!color) return true;
  const lower = color.replace(/\s+/g, '').toLowerCase();
  return lower === 'transparent' || /^rgba\([^)]*,0(\.0+)?\)$/.test(lower);
}

/**
 * Read the resolved theme from computed styles. `host` should be an element
 * inside the themed app root so M3 CSS variables are inherited; falls back to
 * the shared fixed palette when no DOM stylesheet is present.
 */
export function readMathBoard3DTheme(host?: HTMLElement | null): MathBoard3DTheme {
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
      // ignore unreadable computed styles
    }
  }
  return {
    primary,
    secondary,
    tertiary,
    error,
    muted,
    text,
    axis: mathBoard3DAlpha(muted, 0.72),
    grid: mathBoard3DAlpha(outline, 0.5),
    background,
    surface,
    semantic: {
      primary,
      secondary,
      tertiary,
      error,
      muted: mathBoard3DAlpha(muted, 0.92),
    },
  };
}
