/** 主题设置的本地存储读写（自 useAcademyStore.ts 顶部原样移出）。 */
import { M3_SEED_PRESETS } from '@/theme/m3Theme';

export const THEME_MODE_KEY = 'jj_theme_mode';
export const THEME_SEED_KEY = 'jj_theme_seed';
export const MOTION_PREF_KEY = 'jj_motion_preference';
export const LAST_NOTEBOOK_KEY = 'jj_last_notebook_id';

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

/** Remember the notebook the learner last selected/created so a cold relaunch reopens it. */
export function rememberLastNotebookId(id: string | null | undefined): void {
  if (id) writeStoredSetting(LAST_NOTEBOOK_KEY, id);
}

export function forgetLastNotebookId(): void {
  try {
    if (typeof window !== 'undefined') window.localStorage.removeItem(LAST_NOTEBOOK_KEY);
  } catch {
    // localStorage can be unavailable in hardened WebViews; ignore.
  }
}

export const initialUiMode: 'dark' | 'light' =
  readStoredSetting(THEME_MODE_KEY) === 'light' ? 'light' : 'dark';
export const initialSeedColor = readStoredSetting(THEME_SEED_KEY) || M3_SEED_PRESETS[0].hex;

export type StoredMotionPreference = 'system' | 'full' | 'reduced' | 'off';
const rawStoredMotion = readStoredSetting(MOTION_PREF_KEY);
export const initialMotionPreference: StoredMotionPreference =
  rawStoredMotion === 'full' || rawStoredMotion === 'reduced' || rawStoredMotion === 'off'
    ? rawStoredMotion
    : 'system';
