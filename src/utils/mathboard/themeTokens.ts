/**
 * Shared M3 token reader for both math-board renderers. No color literals live
 * here: resolved CSS variables are read from the live host and fall back to the
 * fixed palette only when no stylesheet is present (unit tests / detached SVG).
 */
import { FIXED_COLORS } from '@/theme/palette';
import { isTransparentColor } from '@/utils/color';

export interface MathBoardThemeTokens {
  primary: string;
  secondary: string;
  tertiary: string;
  error: string;
  muted: string;
  text: string;
  outline: string;
  surface: string;
  background: string;
}

interface CssColorChannels {
  red: number;
  green: number;
  blue: number;
  alpha: number;
}

function parseCssColorChannels(color: string): CssColorChannels | null {
  const value = color.trim().toLowerCase();
  if (!value || value === 'transparent') return null;
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(value);
  if (hex) {
    const raw = hex[1];
    const full = raw.length === 3 ? raw.split('').map((ch) => ch + ch).join('') : raw;
    const alpha = full.length === 8 ? parseInt(full.slice(6, 8), 16) / 255 : 1;
    return {
      red: parseInt(full.slice(0, 2), 16),
      green: parseInt(full.slice(2, 4), 16),
      blue: parseInt(full.slice(4, 6), 16),
      alpha,
    };
  }
  const rgb = /^rgba?\(([^)]+)\)$/.exec(value);
  if (rgb) {
    const parts = rgb[1].split(/[\s,/]+/).filter(Boolean).map((part) => parseFloat(part));
    if (parts.length >= 3 && parts.slice(0, 3).every(Number.isFinite)) {
      const alpha = parts.length >= 4 && Number.isFinite(parts[3]) ? Math.max(0, Math.min(1, parts[3])) : 1;
      return { red: parts[0], green: parts[1], blue: parts[2], alpha };
    }
  }
  return null;
}

function formatRgba(channels: CssColorChannels, alpha: number): string {
  return `rgba(${Math.round(channels.red)}, ${Math.round(channels.green)}, ${Math.round(channels.blue)}, ${Math.max(0, Math.min(1, alpha))})`;
}

/** Replace a computed CSS color's alpha; returns the input when unparseable. */
export function withColorAlpha(color: string, alpha: number): string {
  const channels = parseCssColorChannels(color);
  return channels ? formatRgba(channels, alpha) : color;
}

/** Multiply an existing CSS color's alpha (used by the 3D SVG palette). */
export function withMultipliedColorAlpha(color: string, alpha: number): string {
  const channels = parseCssColorChannels(color);
  return channels
    ? formatRgba(channels, channels.alpha * Math.max(0, Math.min(1, alpha)))
    : color;
}

/** Read semantic M3 colors + background from a live host element. */
export function readMathBoardThemeTokens(host?: HTMLElement | null): MathBoardThemeTokens {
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
  let background = readVar('--md-sys-color-surface-container-lowest', FIXED_COLORS.white);
  if (element && typeof getComputedStyle === 'function') {
    try {
      const own = getComputedStyle(element).backgroundColor;
      if (!isTransparentColor(own)) background = own;
    } catch {
      // ignore unreadable computed styles / detached elements
    }
  }
  return {
    primary: readVar('--md-sys-color-primary', FIXED_COLORS.sky),
    secondary: readVar('--md-sys-color-secondary', FIXED_COLORS.amber),
    tertiary: readVar('--md-sys-color-tertiary', FIXED_COLORS.gold),
    error: readVar('--md-sys-color-error', FIXED_COLORS.pink),
    muted: readVar('--md-sys-color-on-surface-variant', FIXED_COLORS.slateText),
    text: readVar('--md-sys-color-on-surface', FIXED_COLORS.ink),
    outline: readVar('--md-sys-color-outline-variant', FIXED_COLORS.mistLower),
    surface: readVar('--md-sys-color-surface-container', FIXED_COLORS.paper),
    background,
  };
}
