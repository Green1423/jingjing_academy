import {
  argbFromHex,
  hexFromArgb,
  themeFromSourceColor,
} from '@material/material-color-utilities';

export interface M3SeedPreset {
  id: string;
  label: string;
  hex: string;
}

export const M3_SEED_PRESETS: M3SeedPreset[] = [
  { id: 'cobalt', label: '深海钴蓝', hex: '#365899' },
  { id: 'sky', label: '晴空鲸蓝', hex: '#4A7BC7' },
  { id: 'sage', label: '松石青绿', hex: '#3D7A5A' },
  { id: 'amber', label: '暖纸琥珀', hex: '#B87B14' },
  { id: 'plum', label: '星夜靛紫', hex: '#635699' },
];

let nativeSyncTimer: number | null = null;
let nativeSyncAttempts = 0;

/**
 * Android Tauri may attach its WebView after the first bundle evaluation.
 * Retry only on Android Tauri until the JavascriptInterface is available;
 * the latest document polarity always wins over queued retries.
 */
function syncNativeTheme(dark: boolean) {
  const bridge = (window as unknown as {
    JingjingAndroidTheme?: { setDarkMode?: (dark: boolean) => void };
  }).JingjingAndroidTheme;
  if (typeof bridge?.setDarkMode === 'function') {
    try {
      bridge.setDarkMode(dark);
      return;
    } catch {
      // Fall through to a bounded retry while the native view is transitioning.
    }
  }
  const androidTauri =
    typeof navigator !== 'undefined' &&
    /Android/i.test(navigator.userAgent) &&
    '__TAURI_INTERNALS__' in window;
  if (!androidTauri || typeof window.setTimeout !== 'function') return;
  if (nativeSyncTimer !== null) window.clearTimeout(nativeSyncTimer);
  if (nativeSyncAttempts >= 125) return;
  nativeSyncTimer = window.setTimeout(() => {
    nativeSyncTimer = null;
    nativeSyncAttempts += 1;
    const currentDark = document.documentElement.classList.contains('dark');
    syncNativeTheme(currentDark);
  }, 80);
}

/**
 * Generates authentic Material Design 3 Tonal Palette tokens from a seed color
 * using Google's official `@material/material-color-utilities` algorithm,
 * preserving Gemini's signature calm dark & warm-paper light surfaces.
 */
export function applyM3Theme(seedHex: string, mode: 'dark' | 'light') {
  const theme = themeFromSourceColor(argbFromHex(seedHex));
  const scheme = mode === 'dark' ? theme.schemes.dark : theme.schemes.light;
  const root = document.documentElement;

  root.classList.toggle('dark', mode === 'dark');

  const primary = hexFromArgb(scheme.primary);
  const onPrimary = hexFromArgb(scheme.onPrimary);
  const primaryContainer = hexFromArgb(scheme.primaryContainer);
  const onPrimaryContainer = hexFromArgb(scheme.onPrimaryContainer);
  const secondary = hexFromArgb(scheme.secondary);
  const onSecondary = hexFromArgb(scheme.onSecondary);
  const secondaryContainer = hexFromArgb(scheme.secondaryContainer);
  const onSecondaryContainer = hexFromArgb(scheme.onSecondaryContainer);
  const error = hexFromArgb(scheme.error);
  const onError = hexFromArgb(scheme.onError);
  const errorContainer = hexFromArgb(scheme.errorContainer);
  const onErrorContainer = hexFromArgb(scheme.onErrorContainer);
  const outline = hexFromArgb(scheme.outline);

  // Complete M3 semantic roles for both schemes. Components must not depend on
  // undefined CSS variables (which silently fall back to inherited colors).
  root.style.setProperty('--md-sys-color-secondary', secondary);
  root.style.setProperty('--md-sys-color-on-secondary', onSecondary);
  root.style.setProperty('--md-sys-color-secondary-container', secondaryContainer);
  root.style.setProperty('--md-sys-color-on-secondary-container', onSecondaryContainer);
  root.style.setProperty('--md-sys-color-error', error);
  root.style.setProperty('--md-sys-color-on-error', onError);
  root.style.setProperty('--md-sys-color-error-container', errorContainer);
  root.style.setProperty('--md-sys-color-on-error-container', onErrorContainer);
  root.style.setProperty('--md-sys-color-outline', outline);
  root.style.setProperty('--md-sys-color-scrim', '#000000');
  root.style.setProperty('--md-sys-color-on-dark', '#f5f2f7');
  root.style.setProperty('--md-sys-color-inverse-surface', hexFromArgb(scheme.inverseSurface));
  root.style.setProperty('--md-sys-color-inverse-on-surface', hexFromArgb(scheme.inverseOnSurface));
  root.style.setProperty('--md-sys-color-inverse-primary', hexFromArgb(scheme.inversePrimary));
  root.style.setProperty(
    '--md-sys-color-focus-ring',
    `color-mix(in srgb, ${primary} 68%, transparent)`,
  );
  root.dataset.colorScheme = mode;
  // Keep native Android status/navigation bars and WebView backdrop in sync.
  syncNativeTheme(mode === 'dark');

  if (mode === 'dark') {
    root.style.setProperty('--md-sys-color-background', '#131314');
    root.style.setProperty('--md-sys-color-surface', '#131314');
    root.style.setProperty('--md-sys-color-surface-container-lowest', '#0e0e0f');
    root.style.setProperty('--md-sys-color-surface-container-low', '#1e1f20');
    root.style.setProperty('--md-sys-color-surface-container', '#222427');
    root.style.setProperty('--md-sys-color-surface-container-high', '#282a2c');
    root.style.setProperty('--md-sys-color-surface-container-highest', '#333537');
    root.style.setProperty('--md-sys-color-on-surface', '#e7e5e7');
    root.style.setProperty('--md-sys-color-on-surface-variant', '#9e9ea3');
    root.style.setProperty('--md-sys-color-outline-variant', 'rgba(255, 255, 255, 0.09)');
    root.style.setProperty('--md-sys-color-primary', primary);
    root.style.setProperty('--md-sys-color-on-primary', onPrimary);
    root.style.setProperty('--md-sys-color-primary-container', primaryContainer);
    root.style.setProperty('--md-sys-color-on-primary-container', onPrimaryContainer);
    root.style.setProperty('--md-sys-color-tertiary', '#f2b84b');
    root.style.setProperty('--md-sys-color-on-tertiary', '#3b2600');
    root.style.setProperty('--md-sys-color-tertiary-container', 'rgba(242, 184, 75, 0.16)');
    root.style.setProperty('--md-sys-color-on-tertiary-container', '#ffe0a3');
    root.style.setProperty('--md-sys-color-mastery', '#6dd58c');
    root.style.setProperty('--md-sys-color-mastery-container', 'rgba(109, 213, 140, 0.14)');
    root.style.setProperty('--md-sys-color-on-mastery-container', '#b8f0c8');
  } else {
    root.style.setProperty('--md-sys-color-background', '#faf9f6');
    root.style.setProperty('--md-sys-color-surface', '#faf9f6');
    root.style.setProperty('--md-sys-color-surface-container-lowest', '#ffffff');
    root.style.setProperty('--md-sys-color-surface-container-low', '#f4f4f0');
    root.style.setProperty('--md-sys-color-surface-container', '#eeeeea');
    root.style.setProperty('--md-sys-color-surface-container-high', '#e7e9e4');
    root.style.setProperty('--md-sys-color-surface-container-highest', '#e1e3de');
    root.style.setProperty('--md-sys-color-on-surface', '#1c1b1f');
    root.style.setProperty('--md-sys-color-on-surface-variant', '#5d605c');
    root.style.setProperty('--md-sys-color-outline-variant', 'rgba(28, 27, 31, 0.1)');
    root.style.setProperty('--md-sys-color-primary', primary);
    root.style.setProperty('--md-sys-color-on-primary', onPrimary);
    root.style.setProperty('--md-sys-color-primary-container', primaryContainer);
    root.style.setProperty('--md-sys-color-on-primary-container', onPrimaryContainer);
    // Deeper amber meets 4.5:1 for small labels on warm paper surfaces.
    root.style.setProperty('--md-sys-color-tertiary', '#805300');
    root.style.setProperty('--md-sys-color-on-tertiary', '#ffffff');
    root.style.setProperty('--md-sys-color-tertiary-container', 'rgba(217, 155, 38, 0.16)');
    root.style.setProperty('--md-sys-color-on-tertiary-container', '#3b2600');
    // Light success labels are also used on container-high tonal chips.
    root.style.setProperty('--md-sys-color-mastery', '#2f6448');
    root.style.setProperty('--md-sys-color-mastery-container', 'rgba(61, 122, 90, 0.13)');
    root.style.setProperty('--md-sys-color-on-mastery-container', '#0f3822');
  }
}
