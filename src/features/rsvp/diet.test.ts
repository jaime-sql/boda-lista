import { describe, expect, it } from 'vitest';
import {
  canonicalMealTags,
  dietFormFromTags,
  dietLabel,
  dietToCsv,
  MAX_MEAL_TAGS,
  summarizeDiet,
  tagsFromDietForm,
} from './diet';
import type { SavedRsvp } from './save';

function rsvp(partial: Pick<SavedRsvp, 'household_id' | 'meal_restrictions' | 'attending' | 'ts'>): SavedRsvp {
  return {
    party_size: 2,
    kids_count: null,
    needs_ride: null,
    ambiguous: false,
    edited: false,
    ...partial,
  };
}

describe('dietary tags', () => {
  it('pre-checks common allergens and diets from extraction aliases', () => {
    const form = dietFormFromTags([
      'vegan',
      'allergy:peanuts',
      'allergy:mani',
      'allergy:dairy',
      'allergy:eggs',
      'allergy:mariscos',
      'allergy:soya',
      'allergy:ajonjoli',
      'allergy:gluten',
      'kids_menu',
    ]);
    expect(form.selected).toEqual([
      'vegan',
      'allergy:nuts',
      'allergy:dairy',
      'allergy:egg',
      'allergy:shellfish',
      'allergy:soy',
      'allergy:sesame',
      'gluten_free',
      'kids_menu',
    ]);
    expect(form.other).toBe('');
    expect(canonicalMealTags(['allergy:peanuts', 'vegetarian'])).toEqual(['allergy:nuts', 'vegetarian']);
  });

  it('keeps an unknown allergen in the free-text field and round-trips it', () => {
    const form = dietFormFromTags(['vegetarian', 'allergy:kiwi', 'allergy:tree_nuts']);
    expect(form.selected).toEqual(['vegetarian']);
    expect(form.other).toBe('kiwi, tree nuts');
    expect(tagsFromDietForm(form.selected, form.other)).toEqual(['vegetarian', 'allergy:kiwi', 'allergy:tree_nuts']);
  });

  it('folds a typed alias into its checkbox and drops accents', () => {
    expect(tagsFromDietForm([], 'sésamo, mostaza')).toEqual(['allergy:sesame', 'allergy:mostaza']);
    expect(tagsFromDietForm(['gluten_free'], 'gluten')).toEqual(['gluten_free']);
  });

  it('stops at the eight tags Firestore accepts', () => {
    const selected = [
      'vegetarian',
      'vegan',
      'gluten_free',
      'kids_menu',
      'allergy:dairy',
      'allergy:nuts',
      'allergy:shellfish',
      'allergy:egg',
    ];
    const tags = tagsFromDietForm(selected, 'soya, mostaza');
    expect(tags).toHaveLength(MAX_MEAL_TAGS);
    expect(tags).not.toContain('allergy:soy');
    expect(tags).not.toContain('allergy:mostaza');
  });

  it('labels tags in Spanish and English', () => {
    expect(dietLabel('allergy:nuts', 'es')).toBe('Frutos secos');
    expect(dietLabel('gluten_free', 'en')).toBe('Gluten free');
    expect(dietLabel('allergy:kiwi', 'en')).toBe('kiwi');
  });
});

describe('admin dietary summary', () => {
  const rows = [
    rsvp({
      household_id: 'FAM1',
      attending: 'yes',
      ts: '2026-11-25T10:00:00.000Z',
      meal_restrictions: ['vegetarian', 'allergy:peanuts'],
    }),
    rsvp({
      household_id: 'FAM1',
      attending: 'no',
      ts: '2026-11-25T12:00:00.000Z',
      meal_restrictions: ['allergy:nuts'],
    }),
    rsvp({
      household_id: 'FAM2',
      attending: 'maybe',
      ts: '2026-11-25T10:05:00.000Z',
      meal_restrictions: ['allergy:dairy', 'allergy:kiwi'],
    }),
    rsvp({
      household_id: 'FAM3',
      attending: 'yes',
      ts: '2026-11-25T10:06:00.000Z',
      meal_restrictions: [],
    }),
  ];

  it('counts each invite code once per restriction and lists who has it', () => {
    expect(summarizeDiet(rows)).toEqual([
      {
        tag: 'vegetarian',
        count: 1,
        households: [{ household_id: 'FAM1', attending: 'yes' }],
      },
      {
        tag: 'allergy:dairy',
        count: 1,
        households: [{ household_id: 'FAM2', attending: 'maybe' }],
      },
      {
        tag: 'allergy:nuts',
        count: 1,
        households: [{ household_id: 'FAM1', attending: 'yes' }],
      },
      {
        tag: 'allergy:kiwi',
        count: 1,
        households: [{ household_id: 'FAM2', attending: 'maybe' }],
      },
    ]);
  });

  it('writes a CSV row per restriction with codes, not guest names', () => {
    const csv = dietToCsv(summarizeDiet(rows), 'es');
    expect(csv.split('\r\n')[0]).toBe('restriccion,etiqueta,hogares,codigos,asistencia');
    expect(csv).toContain('allergy:nuts,Frutos secos,1,FAM1,yes');
    expect(csv).toContain('allergy:kiwi,kiwi,1,FAM2,maybe');
    expect(csv).not.toContain('Lucía');
    const quoted = dietToCsv(
      [
        {
          tag: 'allergy:nuts',
          count: 1,
          households: [{ household_id: '=FAM', attending: 'yes' }],
        },
      ],
      'en',
    );
    expect(quoted).toContain('"\'=FAM"');
  });
});
