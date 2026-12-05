import { describe, expect, it } from 'vitest';
import {
  applyThemeToDocument,
  getStoredThemePreference,
  getSystemPrefersDark,
  isValidThemePreference,
  resolveTheme,
  saveThemePreference,
  THEME_STORAGE_KEY,
} from '../../src/utils/theme';

function createMemoryStorage(): Pick<Storage, 'getItem' | 'setItem'> {
  const store = new Map<string, string>();
  return {
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

describe('Theme preference and resolution logic', () => {
  it('validates supported theme options only', () => {
    expect(isValidThemePreference('light')).toBe(true);
    expect(isValidThemePreference('dark')).toBe(true);
    expect(isValidThemePreference('system')).toBe(true);
    expect(isValidThemePreference('high-contrast')).toBe(false);
    expect(isValidThemePreference(null)).toBe(false);
  });

  it('resolves explicit and system theme preferences accurately', () => {
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('light', false)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
    expect(resolveTheme('dark', true)).toBe('dark');
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
  });

  it('persists and retrieves theme preferences from storage with safe fallback', () => {
    const storage = createMemoryStorage();
    expect(getStoredThemePreference(storage)).toBe('system');

    saveThemePreference('dark', storage);
    expect(storage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(getStoredThemePreference(storage)).toBe('dark');

    saveThemePreference('light', storage);
    expect(getStoredThemePreference(storage)).toBe('light');

    storage.setItem(THEME_STORAGE_KEY, 'invalid-value');
    expect(getStoredThemePreference(storage)).toBe('system');
  });

  it('reads system color-scheme preference cleanly via matchMedia', () => {
    expect(getSystemPrefersDark(() => ({ matches: true }))).toBe(true);
    expect(getSystemPrefersDark(() => ({ matches: false }))).toBe(false);
  });

  it('applies dark and light classes and attributes to the root element', () => {
    const classes = new Set<string>();
    const fakeRoot = {
      classList: {
        add: (cls: string) => classes.add(cls),
        remove: (cls: string) => classes.delete(cls),
      },
      dataset: {} as DOMStringMap,
      style: { colorScheme: '' },
    } as unknown as HTMLElement;

    applyThemeToDocument('dark', fakeRoot);
    expect(classes.has('dark')).toBe(true);
    expect(fakeRoot.dataset.theme).toBe('dark');
    expect(fakeRoot.style.colorScheme).toBe('dark');

    applyThemeToDocument('light', fakeRoot);
    expect(classes.has('dark')).toBe(false);
    expect(fakeRoot.dataset.theme).toBe('light');
    expect(fakeRoot.style.colorScheme).toBe('light');
  });
});
