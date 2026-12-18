/**
 * Resolve JSXGraph colors from the live M3 theme tokens via the shared
 * `themeTokens.ts` reader (no duplicated CSS parsing here).
 */
import type { MathBoardColor } from '@/types/mathboard';
import {
  readMathBoardThemeTokens,
  withColorAlpha,
  type MathBoardThemeTokens,
} from './themeTokens';

export { withColorAlpha as colorWithAlpha } from './themeTokens';

export interface MathBoardTheme extends MathBoardThemeTokens {
  grid: string;
  axis: string;
  background: string;
  surface: string;
  /** Resolved color for each semantic MathBoardColor token. */
  semantic: Record<MathBoardColor, string>;
}

/** Read the 2D JSXGraph palette from computed styles on a host inside the app root. */
export function readMathBoardTheme(host?: HTMLElement | null): MathBoardTheme {
  const tokens = readMathBoardThemeTokens(host);
  return {
    ...tokens,
    grid: withColorAlpha(tokens.outline, 0.55),
    axis: withColorAlpha(tokens.muted, 0.55),
    semantic: {
      primary: tokens.primary,
      secondary: tokens.secondary,
      tertiary: tokens.tertiary,
      error: tokens.error,
      muted: withColorAlpha(tokens.muted, 0.9),
    },
  };
}
