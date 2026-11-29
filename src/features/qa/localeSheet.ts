import type { InfoBlock, ScheduleItem, WeddingContact, WeddingInfo } from '../../data/types';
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

function clean(value: string | undefined): string {
  return value?.trim() ?? '';
}

function looksSpanish(text: string): boolean {
  return /[¿¡áéíóúüñ]/i.test(text) || /\b(el|la|los|las|una|unos|de|del|que|por|para|con|novios)\b/i.test(text);
}

function blockForLocale(block: InfoBlock | undefined, lang: UiLang): InfoBlock {
  const summary = clean(block?.summary);
  const details = clean(block?.details);
  const detailsEn = clean(block?.details_en);
  const notes = clean(block?.notes);
  if (lang === 'en') {
    const english = [detailsEn, notes].filter((part) => part.length > 0).join(' ');
    if (english) return { summary: english };
  }
  const local = [summary, details].filter((part) => part.length > 0).join(' ');
  if (local) return { summary: local };
  return { summary: notes || detailsEn };
}

function scheduleForLocale(items: ScheduleItem[], lang: UiLang): ScheduleItem[] {
  return items.map((item) => {
    const titled = { ...item, title: labelForLocale(item.title, lang) };
    if (lang === 'en' && titled.notes && looksSpanish(titled.notes)) {
      const next = { ...titled };
      delete next.notes;
      return next;
    }
    return titled;
  });
}

/** Prompt facts in one language. English omits Spanish paragraphs, and Spanish omits English notes. */
export function factsForLocale(info: WeddingInfo, lang: UiLang): WeddingInfo {
  const localized = sheetForLocale(info, lang);
  const { notes, notes_es: notesEs, ...venue } = info.venue;
  const venueNotes = lang === 'en' ? notes : notesEs || notes;
  return {
    ...localized,
    schedule: scheduleForLocale(info.schedule, lang),
    venue: venueNotes ? { ...venue, notes: venueNotes } : venue,
    dress_code: blockForLocale(info.dress_code, lang),
    parking: blockForLocale(info.parking, lang),
    gifts: blockForLocale(info.gifts, lang),
  };
}
