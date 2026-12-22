import { useSyncExternalStore } from 'react';

export type Theme = 'light' | 'dark';
/** The user's choice; `system` follows the OS setting (the default). */
export type ThemePreference = Theme | 'system';

/** localStorage key; index.html reads the same key before first paint (no flash). */
export const THEME_STORAGE_KEY = 'cpm-theme';

const media = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : null;
const listeners = new Set<() => void>();
let memoryTheme: Theme | null = null;

function storedTheme(): Theme | null {
  try {
    const value = window.localStorage.getItem(THEME_STORAGE_KEY);
    return value === 'light' || value === 'dark' ? value : memoryTheme;
  } catch {
    // Storage can be blocked (privacy mode): fall back to the system setting.
    return memoryTheme;
  }
}

function currentTheme(): Theme {
  return storedTheme() ?? (media?.matches ? 'dark' : 'light');
}

function apply(): void {
  document.documentElement.classList.toggle('dark', currentTheme() === 'dark');
  listeners.forEach((listener) => {
    listener();
  });
}

// Follow the OS setting while the user hasn't picked a theme explicitly.
media?.addEventListener('change', () => {
  if (storedTheme() === null) apply();
});

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Sets the theme preference and persists it (D-47). `system` clears the stored choice. */
export function setTheme(preference: ThemePreference): void {
  memoryTheme = preference === 'system' ? null : preference;
  try {
    if (preference === 'system') window.localStorage.removeItem(THEME_STORAGE_KEY);
    else window.localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // Not persisted when storage is blocked; the class still changes for this session.
  }
  apply();
}

function currentPreference(): ThemePreference {
  return storedTheme() ?? 'system';
}

/** The stored preference (light, dark or system). */
export function useThemePreference(): ThemePreference {
  return useSyncExternalStore(subscribe, currentPreference, () => 'system');
}

/** The active theme: the stored choice, else the system preference. */
export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, currentTheme, () => 'light');
}

/** Called once at startup so the class matches the store even without the index.html script (tests). */
export function initTheme(): void {
  apply();
}
