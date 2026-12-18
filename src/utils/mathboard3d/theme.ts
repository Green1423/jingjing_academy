/**
 * Resolve M3 theme tokens for the SVG 3D renderer. CSS reading and alpha math
 * are shared with the 2D palette in `mathboard/themeTokens.ts`.
 */
import type { MathBoardColor } from '@/types/mathboard';
import {
  readMathBoardThemeTokens,
  withMultipliedColorAlpha,
  type MathBoardThemeTokens,
} from '@/utils/mathboard/themeTokens';

export interface MathBoard3DTheme extends MathBoardThemeTokens {
  grid: string;
  axis: string;
  background: string;
  surface: string;
  semantic: Record<MathBoardColor, string>;
}

/** Multiply an existing CSS color's alpha; retained as the public 3D palette helper. */
export function mathBoard3DAlpha(color: string, alpha: number): string {
  return withMultipliedColorAlpha(color, alpha);
}

/** Read the resolved 3D palette from M3 variables on a host inside the app root. */
export function readMathBoard3DTheme(host?: HTMLElement | null): MathBoard3DTheme {
  const tokens = readMathBoardThemeTokens(host);
  return {
    ...tokens,
    axis: withMultipliedColorAlpha(tokens.muted, 0.72),
    grid: withMultipliedColorAlpha(tokens.outline, 0.5),
    semantic: {
      primary: tokens.primary,
      secondary: tokens.secondary,
      tertiary: tokens.tertiary,
      error: tokens.error,
      muted: withMultipliedColorAlpha(tokens.muted, 0.92),
    },
  };
}
