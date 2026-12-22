import * as SecureStore from 'expo-secure-store';
import { useColorScheme } from 'react-native';
import { create } from 'zustand';
import { logger } from '@/lib/logger';
import { darkColors, lightColors, type Palette } from './tokens';

/** Theme preference (P5 bonus, D-23). "system" follows the OS setting. */
export type ThemeMode = 'system' | 'light' | 'dark';
export type ColorScheme = 'light' | 'dark';

const THEME_KEY = 'cpm.theme_mode';
const MODES: readonly ThemeMode[] = ['system', 'light', 'dark'];

function isThemeMode(value: unknown): value is ThemeMode {
  return typeof value === 'string' && (MODES as readonly string[]).includes(value);
}

interface ThemeState {
  mode: ThemeMode;
  setMode: (mode: ThemeMode) => void;
}

/** The preference only (not a secret); persisted with the existing SecureStore dependency. */
export const useThemeStore = create<ThemeState>((set) => ({
  mode: 'system',
  setMode: (mode) => {
    set({ mode });
    SecureStore.setItemAsync(THEME_KEY, mode).catch((error: unknown) => {
      logger.warn('theme preference not saved', { error: String(error) });
    });
  },
}));

/** Reads the saved preference once at start-up. A missing or broken value keeps "system". */
export async function hydrateThemeMode(): Promise<void> {
  try {
    const saved = await SecureStore.getItemAsync(THEME_KEY);
    if (isThemeMode(saved)) useThemeStore.setState({ mode: saved });
  } catch (error: unknown) {
    logger.warn('theme preference not loaded', { error: String(error) });
  }
}

/** The scheme in effect: the saved mode, or the OS scheme when the mode is "system". */
export function useColorSchemeResolved(): ColorScheme {
  const mode = useThemeStore((state) => state.mode);
  const system = useColorScheme();
  if (mode === 'system') return system === 'dark' ? 'dark' : 'light';
  return mode;
}

export function useColors(): Palette {
  return useColorSchemeResolved() === 'dark' ? darkColors : lightColors;
}

/**
 * A memoized style factory: the styles are built once per palette and reused by every render.
 * Usage: `const useStyles = createStyles((c) => StyleSheet.create({ ... }));` then `useStyles()`.
 */
export function createStyles<T>(factory: (colors: Palette) => T): () => T {
  const cache = new Map<Palette, T>();
  return function useStyles(): T {
    const palette = useColors();
    let styles = cache.get(palette);
    if (styles === undefined) {
      styles = factory(palette);
      cache.set(palette, styles);
    }
    return styles;
  };
}
