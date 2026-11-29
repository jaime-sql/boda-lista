import { describe, expect, it } from 'vitest';
import pack from '../../../data/wedding_info.json';
import type { WeddingInfo } from '../../data/types';
import { CHIP_TOPICS, formatChipAnswer } from './chips';
import { factsForLocale } from './localeSheet';

const info = pack as WeddingInfo;

/** Place and people names that stay in English copy. Longer phrases come first. */
const PROPER_NOUNS = [
  'Centro Comercial El Encuentro',
  'Km 12.5 Carretera a La Libertad',
  'Terraza de los Izotes',
  'Jardín Principal',
  'Salón El Encanto',
  'Hacienda El Sauce',
  'Patio de ceibas',
  'Santa Tecla',
  'La Libertad',
  'El Salvador',
  'Elena Castro',
  'Roberto Solís',
  'Lucía',
  'Andrés',
  'Solís',
];

const SPANISH_WORDS = [
  'café',
  'bienvenida',
  'servicio',
  'cierra',
  'estacionamiento',
  'norte',
  'novios',
  'sobres',
  'luna de miel',
  'traslado',
  'transferencia',
];

function collectStrings(value: unknown, out: string[]): void {
  if (typeof value === 'string') {
    out.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, out);
    return;
  }
  if (value && typeof value === 'object') {
    for (const item of Object.values(value)) collectStrings(item, out);
  }
}

function withoutProperNouns(text: string): string {
  let next = text;
  for (const name of PROPER_NOUNS) next = next.split(name).join(' ');
  return next;
}

describe('English wedding sheet', () => {
  it('keeps Spanish-only words and marks out of English facts and chip templates', () => {
    const strings: string[] = [];
    collectStrings(factsForLocale(info, 'en'), strings);
    for (const topic of CHIP_TOPICS) strings.push(formatChipAnswer(info, topic, 'en'));
    const scanned = withoutProperNouns(strings.join('\n'));
    const folded = scanned.toLowerCase();
    const found = SPANISH_WORDS.filter((word) => folded.includes(word));
    expect(found).toEqual([]);
    expect(scanned).not.toMatch(/[ñÑ¿¡áéíóúÁÉÍÓÚ]/);
    expect(strings.join('\n')).toContain('Welcome water and coffee.');
    expect(strings.join('\n')).toContain('The shuttle service ends at 01:15.');
    expect(strings.join('\n')).toContain('north parking lot');
    expect(strings.join('\n')).toContain('contribute to the honeymoon');
    expect(strings.join('\n')).toContain('by transfer');
  });

  it('leaves the Spanish sheet text unchanged', () => {
    expect(info.schedule[0]?.notes).toBe('Agua y café de bienvenida.');
    expect(info.schedule[info.schedule.length - 1]?.notes).toBe('El servicio de shuttle cierra a las 01:15.');
    expect(info.parking.details).toContain('(estacionamiento norte)');
    expect(info.gifts.details).toContain(
      'Si desean contribuir al viaje de novios, pueden hacerlo en el sobre o por transferencia a la cuenta que indicará la coordinadora el día del evento.',
    );
    const spanish = JSON.stringify(factsForLocale(info, 'es'));
    expect(spanish).toContain('Agua y café de bienvenida.');
    expect(spanish).toContain('El servicio de shuttle cierra a las 01:15.');
    expect(spanish).not.toContain('Welcome water and coffee');
    expect(spanish).not.toContain('The shuttle service ends at 01:15');
  });
});
