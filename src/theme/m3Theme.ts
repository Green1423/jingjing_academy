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
    root.style.setProperty('--md-sys-color-tertiary-container', 'rgba(242, 184, 75, 0.16)');
    root.style.setProperty('--md-sys-color-mastery', '#6dd58c');
    root.style.setProperty('--md-sys-color-mastery-container', 'rgba(109, 213, 140, 0.14)');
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
    root.style.setProperty('--md-sys-color-tertiary', '#b87b14');
    root.style.setProperty('--md-sys-color-tertiary-container', 'rgba(217, 155, 38, 0.16)');
    root.style.setProperty('--md-sys-color-mastery', '#3d7a5a');
    root.style.setProperty('--md-sys-color-mastery-container', 'rgba(61, 122, 90, 0.13)');
  }
}
