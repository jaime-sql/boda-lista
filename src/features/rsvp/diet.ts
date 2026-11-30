import type { UiLang } from '../qa/sheetView';
import type { SavedRsvp } from './save';

/** Diet tags already allowed on an RSVP. `gluten_free` is the gluten-free checkbox. */
export const DIET_OPTIONS = ['vegetarian', 'vegan', 'gluten_free', 'kids_menu'] as const;
/** Common allergens stored as `allergy:<id>` so existing Firestore rules still accept them. */
export const ALLERGEN_OPTIONS = ['dairy', 'nuts', 'shellfish', 'egg', 'soy', 'sesame'] as const;

export const MAX_MEAL_TAGS = 8;

const MEAL_TAG = /^(vegetarian|vegan|gluten_free|kids_menu|allergy:[a-z][a-z0-9_]{0,31})$/;

type DietOption = (typeof DIET_OPTIONS)[number];
type AllergenOption = (typeof ALLERGEN_OPTIONS)[number];
type LabelKey = DietOption | AllergenOption;

const ALLERGEN_ALIASES: Record<string, AllergenOption | 'gluten_free'> = {
  dairy: 'dairy',
  milk: 'dairy',
  leche: 'dairy',
  lacteos: 'dairy',
  lactose: 'dairy',
  nuts: 'nuts',
  nut: 'nuts',
  nuez: 'nuts',
  nueces: 'nuts',
  peanut: 'nuts',
  peanuts: 'nuts',
  mani: 'nuts',
  manies: 'nuts',
  shellfish: 'shellfish',
  marisco: 'shellfish',
  mariscos: 'shellfish',
  shrimp: 'shellfish',
  prawn: 'shellfish',
  camaron: 'shellfish',
  camarones: 'shellfish',
  egg: 'egg',
  eggs: 'egg',
  huevo: 'egg',
  huevos: 'egg',
  soy: 'soy',
  soya: 'soy',
  soja: 'soy',
  sesame: 'sesame',
  sesamo: 'sesame',
  ajonjoli: 'sesame',
  gluten: 'gluten_free',
  gluten_free: 'gluten_free',
};

export const DIET_COPY: Record<
  UiLang,
  {
    section: string;
    diets: string;
    allergens: string;
    other: string;
    otherHint: string;
    cap: string;
    labels: Record<LabelKey, string>;
  }
> = {
  es: {
    section: 'Alergias y alimentación',
    diets: 'Alimentación',
    allergens: 'Alergias frecuentes',
    other: 'Otra alergia o nota',
    otherHint: 'Ej. mostaza',
    cap: 'Máximo 8 notas. Lo demás no se guarda.',
    labels: {
      vegetarian: 'Vegetariano',
      vegan: 'Vegano',
      gluten_free: 'Sin gluten',
      kids_menu: 'Menú infantil',
      dairy: 'Lácteos',
      nuts: 'Frutos secos',
      shellfish: 'Mariscos',
      egg: 'Huevo',
      soy: 'Soya',
      sesame: 'Ajonjolí',
    },
  },
  en: {
    section: 'Allergies and dietary needs',
    diets: 'Diet',
    allergens: 'Common allergies',
    other: 'Other allergy or note',
    otherHint: 'e.g. mustard',
    cap: 'Up to 8 notes. Anything past that is not saved.',
    labels: {
      vegetarian: 'Vegetarian',
      vegan: 'Vegan',
      gluten_free: 'Gluten free',
      kids_menu: 'Kids menu',
      dairy: 'Dairy',
      nuts: 'Nuts',
      shellfish: 'Shellfish',
      egg: 'Egg',
      soy: 'Soy',
      sesame: 'Sesame',
    },
  },
};

export interface DietForm {
  /** Checkbox tags: diet ids and `allergy:<canonical>`. */
  selected: string[];
  /** Free-text allergens that are not one of the common checkboxes. */
  other: string;
}

function isDietOption(tag: string): tag is DietOption {
  return (DIET_OPTIONS as readonly string[]).includes(tag);
}

function isAllergenOption(tag: string): tag is AllergenOption {
  return (ALLERGEN_OPTIONS as readonly string[]).includes(tag);
}

/** Lowercase slug that matches the Firestore `allergy:` pattern, or empty. */
export function slugAllergen(raw: string): string {
  const folded = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const slug = folded
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  return /^[a-z][a-z0-9_]{0,31}$/.test(slug) ? slug : '';
}

function pushTag(tags: string[], seen: Set<string>, tag: string): void {
  if (tags.length >= MAX_MEAL_TAGS) return;
  if (!MEAL_TAG.test(tag) || seen.has(tag)) return;
  seen.add(tag);
  tags.push(tag);
}

function remember(selected: string[], seen: Set<string>, tag: string): void {
  if (seen.has(tag)) return;
  seen.add(tag);
  selected.push(tag);
}

/**
 * Maps model tags onto the checkboxes. Known aliases (`allergy:peanuts`,
 * `allergy:mani`, `allergy:gluten`) pre-check Nuts or Gluten free. Anything
 * else stays in the free-text field for the guest to edit.
 */
export function dietFormFromTags(tags: string[]): DietForm {
  const selected: string[] = [];
  const seen = new Set<string>();
  const otherParts: string[] = [];
  for (const tag of tags) {
    if (isDietOption(tag)) {
      remember(selected, seen, tag);
      continue;
    }
    if (!tag.startsWith('allergy:')) continue;
    const raw = tag.slice('allergy:'.length);
    const mapped = ALLERGEN_ALIASES[raw];
    if (mapped === 'gluten_free') {
      remember(selected, seen, 'gluten_free');
      continue;
    }
    if (mapped && isAllergenOption(mapped)) {
      remember(selected, seen, `allergy:${mapped}`);
      continue;
    }
    if (raw) otherParts.push(raw.replaceAll('_', ' '));
  }
  return { selected, other: otherParts.join(', ') };
}

/** Checkbox state plus the free-text field, capped at the 8 tags Firestore accepts. */
export function tagsFromDietForm(selected: readonly string[], other: string): string[] {
  const tags: string[] = [];
  const seen = new Set<string>();
  for (const tag of selected) {
    if (isDietOption(tag)) pushTag(tags, seen, tag);
    else if (tag.startsWith('allergy:')) {
      const id = tag.slice('allergy:'.length);
      if (isAllergenOption(id)) pushTag(tags, seen, tag);
    }
  }
  for (const piece of other.split(/[,;/]+/)) {
    const slug = slugAllergen(piece);
    if (!slug) continue;
    const mapped = ALLERGEN_ALIASES[slug];
    if (mapped === 'gluten_free') {
      pushTag(tags, seen, 'gluten_free');
      continue;
    }
    if (mapped && isAllergenOption(mapped)) {
      pushTag(tags, seen, `allergy:${mapped}`);
      continue;
    }
    pushTag(tags, seen, `allergy:${slug}`);
  }
  return tags;
}

/** One canonical tag list, used when the guest does not edit the extraction. */
export function canonicalMealTags(tags: readonly string[]): string[] {
  const form = dietFormFromTags([...tags]);
  return tagsFromDietForm(form.selected, form.other);
}

export function dietLabel(tag: string, lang: UiLang): string {
  if (isDietOption(tag)) return DIET_COPY[lang].labels[tag];
  if (tag.startsWith('allergy:')) {
    const id = tag.slice('allergy:'.length);
    if (isAllergenOption(id)) return DIET_COPY[lang].labels[id];
    return id.replaceAll('_', ' ');
  }
  return tag;
}

export interface DietHousehold {
  household_id: string;
  attending: SavedRsvp['attending'];
}

export interface DietGroup {
  tag: string;
  count: number;
  households: DietHousehold[];
}

function tagOrder(tag: string): number {
  if (isDietOption(tag)) return DIET_OPTIONS.indexOf(tag);
  if (tag.startsWith('allergy:')) {
    const id = tag.slice('allergy:'.length);
    if (isAllergenOption(id)) return 100 + ALLERGEN_OPTIONS.indexOf(id);
  }
  return 200;
}

/**
 * Counts distinct invite codes per restriction. Repeat RSVPs from the same
 * code count once. Guest names are not stored, so the list is the code.
 */
export function summarizeDiet(rows: readonly SavedRsvp[]): DietGroup[] {
  const groups = new Map<string, Map<string, DietHousehold>>();
  const ordered = [...rows].sort((a, b) => a.ts.localeCompare(b.ts));
  for (const row of ordered) {
    for (const tag of canonicalMealTags(row.meal_restrictions)) {
      let homes = groups.get(tag);
      if (!homes) {
        homes = new Map();
        groups.set(tag, homes);
      }
      if (!homes.has(row.household_id)) {
        homes.set(row.household_id, { household_id: row.household_id, attending: row.attending });
      }
    }
  }
  return [...groups.entries()]
    .map(([tag, homes]) => ({
      tag,
      count: homes.size,
      households: [...homes.values()].sort((a, b) => a.household_id.localeCompare(b.household_id)),
    }))
    .sort((a, b) => tagOrder(a.tag) - tagOrder(b.tag) || a.tag.localeCompare(b.tag));
}

function escapeCsvCell(value: string | number): string {
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\n\r]/.test(text) || text.startsWith("'")) return `"${text.replaceAll('"', '""')}"`;
  return text;
}

/** One row per restriction: label, distinct households, and their invite codes. */
export function dietToCsv(groups: readonly DietGroup[], lang: UiLang): string {
  const header =
    lang === 'es'
      ? ['restriccion', 'etiqueta', 'hogares', 'codigos', 'asistencia']
      : ['restriction', 'label', 'households', 'codes', 'attending'];
  const rows = [header.join(',')];
  for (const group of groups) {
    rows.push(
      [
        group.tag,
        dietLabel(group.tag, lang),
        group.count,
        group.households.map((home) => home.household_id).join(';'),
        group.households.map((home) => home.attending).join(';'),
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  }
  return rows.join('\r\n');
}

/** Downloads the dietary list. Separate from the DJ song CSV. */
export function downloadDietCsv(groups: readonly DietGroup[], lang: UiLang, filename = 'boda-lista-alimentacion.csv'): void {
  const csv = dietToCsv(groups, lang);
  const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
