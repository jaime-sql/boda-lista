import type { WeddingContact, WeddingInfo } from '../../data/types';
import type { UiLang } from './sheetView';

const BILINGUAL_LABEL = /^(.+?) \/ (.+)$/;

/** Picks the Spanish or English side of a "Español / English" label. Other text stays as written. */
export function labelForLocale(value: string, lang: UiLang): string {
  const match = BILINGUAL_LABEL.exec(value.trim());
  if (!match) return value;
  const spanish = match[1].trim();
  const english = match[2].trim();
  if (!spanish || !english) return value;
  return lang === 'en' ? english : spanish;
}

function localizeContact(contact: WeddingContact, lang: UiLang): WeddingContact {
  return { ...contact, role: labelForLocale(contact.role, lang) };
}

/** Sheet copy for prompts and answers: schedule titles and contact roles in one language. */
export function sheetForLocale(info: WeddingInfo, lang: UiLang): WeddingInfo {
  return {
    ...info,
    schedule: info.schedule.map((item) => ({ ...item, title: labelForLocale(item.title, lang) })),
    contacts: info.contacts.map((contact) => localizeContact(contact, lang)),
  };
}
