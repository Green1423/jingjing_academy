/** 主题设置的本地存储读写（自 useAcademyStore.ts 顶部原样移出）。 */
import { M3_SEED_PRESETS } from '@/theme/m3Theme';

export const THEME_MODE_KEY = 'jj_theme_mode';
export const THEME_SEED_KEY = 'jj_theme_seed';

export function readStoredSetting(key: string): string | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

export function writeStoredSetting(key: string, value: string): void {
  try {
    if (typeof window !== 'undefined') window.localStorage.setItem(key, value);
  } catch {
    // localStorage can be unavailable in hardened WebViews; ignore.
  }
}

export const initialUiMode: 'dark' | 'light' =
  readStoredSetting(THEME_MODE_KEY) === 'light' ? 'light' : 'dark';
export const initialSeedColor = readStoredSetting(THEME_SEED_KEY) || M3_SEED_PRESETS[0].hex;
