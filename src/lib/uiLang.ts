import { useEffect, useState } from 'react';
import type { UiLang } from '../features/qa/sheetView';

export const UI_LANG_KEY = 'boda-lista.lang';

/** Stored ES/EN choice. A missing or unknown value is English. Never reads navigator.language. */
export function readUiLang(storage: Storage = localStorage): UiLang {
  try {
    const stored = storage.getItem(UI_LANG_KEY);
    if (stored === 'es' || stored === 'en') return stored;
  } catch {
    // Private mode can reject storage reads.
  }
  return 'en';
}

export function writeUiLang(lang: UiLang, storage: Storage = localStorage): void {
  try {
    storage.setItem(UI_LANG_KEY, lang);
  } catch {
    // The in-memory choice still applies for this visit.
  }
}

export function useUiLang(): [UiLang, (lang: UiLang) => void] {
  const [lang, setLangState] = useState<UiLang>(() => readUiLang());

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  function setLang(next: UiLang) {
    writeUiLang(next);
    setLangState(next);
  }

  return [lang, setLang];
}
