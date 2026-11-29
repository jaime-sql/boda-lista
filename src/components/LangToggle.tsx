import type { UiLang } from '../features/qa/sheetView';

type LangToggleProps = {
  lang: UiLang;
  onChange: (lang: UiLang) => void;
};

export function LangToggle({ lang, onChange }: LangToggleProps) {
  return (
    <div className="seg" role="group" aria-label={lang === 'es' ? 'Idioma' : 'Language'}>
      <button type="button" aria-pressed={lang === 'es'} onClick={() => onChange('es')}>
        ES
      </button>
      <button type="button" aria-pressed={lang === 'en'} onClick={() => onChange('en')}>
        EN
      </button>
    </div>
  );
}
