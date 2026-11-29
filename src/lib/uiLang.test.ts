import { describe, expect, it, vi } from 'vitest';
import { readUiLang, UI_LANG_KEY, writeUiLang } from './uiLang';

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => {
      data.delete(key);
    },
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

describe('ui language', () => {
  it('defaults to English and does not follow navigator.language', () => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('es-SV');
    const storage = memoryStorage();
    expect(readUiLang(storage)).toBe('en');
    expect(storage.getItem(UI_LANG_KEY)).toBeNull();
  });

  it('keeps an explicit choice and ignores any other stored value', () => {
    const storage = memoryStorage();
    writeUiLang('es', storage);
    expect(readUiLang(storage)).toBe('es');
    storage.setItem(UI_LANG_KEY, 'fr');
    expect(readUiLang(storage)).toBe('en');
  });
});
