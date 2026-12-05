import type { ResolvedTheme, ThemePreference } from '../types/theme';

export const THEME_STORAGE_KEY = 'reliefweave-theme';

export function isValidThemePreference(value: unknown): value is ThemePreference {
  return value === 'light' || value === 'dark' || value === 'system';
}

export function getStoredThemePreference(storage?: Pick<Storage, 'getItem'>): ThemePreference {
  try {
    const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!target) {
      return 'system';
    }
    const raw = target.getItem(THEME_STORAGE_KEY);
    return isValidThemePreference(raw) ? raw : 'system';
  } catch {
    return 'system';
  }
}

export function saveThemePreference(
  preference: ThemePreference,
  storage?: Pick<Storage, 'setItem'>
): void {
  try {
    const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!target) {
      return;
    }
    target.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // Ignore storage errors in restricted browsing contexts
  }
}

export function getSystemPrefersDark(
  matchMediaFn?: (query: string) => { matches: boolean }
): boolean {
  try {
    const fn =
      matchMediaFn ??
      (typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia.bind(window)
        : undefined);
    if (!fn) {
      return false;
    }
    return fn('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}

export function resolveTheme(
  preference: ThemePreference,
  systemPrefersDark: boolean
): ResolvedTheme {
  if (preference === 'system') {
    return systemPrefersDark ? 'dark' : 'light';
  }
  return preference;
}

export function applyThemeToDocument(
  resolvedTheme: ResolvedTheme,
  rootElement?: HTMLElement | null
): void {
  const root =
    rootElement ?? (typeof document !== 'undefined' ? document.documentElement : null);
  if (!root) {
    return;
  }

  if (resolvedTheme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
  root.dataset.theme = resolvedTheme;
  root.style.colorScheme = resolvedTheme;
}
