import { describe, expect, it } from 'vitest';
import sample from '../../data/wedding_info.sample.json';
import wedding from '../../../data/wedding_info.json';
import type { WeddingInfo } from '../../data/types';
import {
  UNKNOWN_ANSWER,
  UNKNOWN_ANSWER_EN,
  buildQaSystemPrompt,
  buildQaUserTurn,
  parseGuestModelAnswer,
  showLowConfidenceLabel,
} from './prompt';

describe('guest prompt', () => {
  it('uses the exact out-of-scope sentence and the sample sheet', () => {
    expect(UNKNOWN_ANSWER).toBe('No tengo esa información, pregúntale a los novios');
    const prompt = buildQaSystemPrompt(sample as WeddingInfo);
    expect(prompt).toContain(UNKNOWN_ANSWER);
    expect(prompt).toContain('{answer, confidence}');
    expect(prompt).toContain('textualmente');
    expect(prompt).toContain('No infieras');
    expect(prompt).toContain('una o dos oraciones');
    expect(prompt).toContain('Jardín El Ejemplo');
    expect(prompt).toContain('Calle Falsa 123');
    expect(prompt).not.toContain('force');
  });

  it('answers in the declared lang and refuses in that language', () => {
    expect(UNKNOWN_ANSWER_EN).toBe("I don't have that information, ask the couple");
    const prompt = buildQaSystemPrompt(sample as WeddingInfo);
    expect(prompt).toContain('No infieras el idioma. Responde siempre en el idioma declarado en el turno del usuario.');
    expect(prompt).toContain('Si lang es en, answer va en inglés. Si lang es es, answer va en español.');
    expect(prompt).toContain(UNKNOWN_ANSWER);
    expect(prompt).toContain(UNKNOWN_ANSWER_EN);
  });

  it('puts lang and the answer-language line on the user turn', () => {
    const sheet = sample as WeddingInfo;
    const english = buildQaUserTurn({
      question: 'What time is Salón El Encanto?',
      lang: 'en',
      sheet,
    });
    expect(english).toContain('lang: en');
    expect(english).toContain('Answer language: English');
    expect(english).toContain('What time is Salón El Encanto?');
    expect(english).toContain('Jardín El Ejemplo');

    const spanish = buildQaUserTurn({
      question: '¿A qué hora es Patio de ceibas?',
      lang: 'es',
      sheet,
    });
    expect(spanish).toContain('lang: es');
    expect(spanish).toContain('Idioma de respuesta: español');
    expect(spanish).toContain('¿A qué hora es Patio de ceibas?');
  });

  it('puts only the active language into bilingual labels', () => {
    const sheet = wedding as WeddingInfo;
    const spanish = buildQaUserTurn({ question: '¿A qué hora es la ceremonia?', lang: 'es', sheet });
    const english = buildQaUserTurn({ question: 'What time is the ceremony?', lang: 'en', sheet });
    const spanishSystem = buildQaSystemPrompt(sheet, 'es');
    const englishSystem = buildQaSystemPrompt(sheet, 'en');

    for (const prompt of [spanish, spanishSystem]) {
      expect(prompt).toContain('Ceremonia');
      expect(prompt).toContain('Llegada de invitados');
      expect(prompt).not.toContain('/ Ceremony');
      expect(prompt).not.toContain('Guest arrival');
      expect(prompt).toContain('traje / guayabera');
    }
    for (const prompt of [english, englishSystem]) {
      expect(prompt).toContain('Ceremony');
      expect(prompt).toContain('Guest arrival');
      expect(prompt).not.toContain('Ceremonia / Ceremony');
      expect(prompt).not.toContain('Llegada de invitados');
    }
  });

  it('reads the answer object and leaves plain text alone', () => {
    expect(parseGuestModelAnswer(`{"answer":"${UNKNOWN_ANSWER}","confidence":0.2}`)).toEqual({
      answer: UNKNOWN_ANSWER,
      confidence: 0.2,
    });
    expect(parseGuestModelAnswer('La ceremonia es a las 16:00.')).toEqual({
      answer: 'La ceremonia es a las 16:00.',
      confidence: null,
    });
  });

  it('reads confidence at the end, inline, or not at all, and strips it from the answer', () => {
    expect(parseGuestModelAnswer('Los novios prefieren una lluvia de sobres. Confidence: 1.0')).toEqual({
      answer: 'Los novios prefieren una lluvia de sobres.',
      confidence: 1,
    });
    expect(parseGuestModelAnswer('Money envelopes are preferred (confidence: 0.8) tonight.')).toEqual({
      answer: 'Money envelopes are preferred tonight.',
      confidence: 0.8,
    });
    expect(parseGuestModelAnswer('The ceremony is at 16:00.')).toEqual({
      answer: 'The ceremony is at 16:00.',
      confidence: null,
    });
    expect(showLowConfidenceLabel(null)).toBe(false);
    expect(showLowConfidenceLabel(1)).toBe(false);
  });

  it('strips a trailing brace or bracket score and keeps braces in the sentence', () => {
    expect(parseGuestModelAnswer('The ceremony is at 16:00 at Jardín Principal. {1, 1}')).toEqual({
      answer: 'The ceremony is at 16:00 at Jardín Principal.',
      confidence: null,
    });
    expect(parseGuestModelAnswer('The ceremony is at 16:00. {1}')).toEqual({
      answer: 'The ceremony is at 16:00.',
      confidence: 1,
    });
    expect(parseGuestModelAnswer('The ceremony is at 16:00. [0.9]')).toEqual({
      answer: 'The ceremony is at 16:00.',
      confidence: 0.9,
    });
    expect(parseGuestModelAnswer('The ceremony is at 16:00. {confidence: 1}')).toEqual({
      answer: 'The ceremony is at 16:00.',
      confidence: 1,
    });
    expect(parseGuestModelAnswer('The ceremony is at 16:00. {2}')).toEqual({
      answer: 'The ceremony is at 16:00.',
      confidence: null,
    });
    expect(parseGuestModelAnswer('The ceremony is at {1} 16:00.')).toEqual({
      answer: 'The ceremony is at {1} 16:00.',
      confidence: null,
    });
    expect(parseGuestModelAnswer('See the map {Jardín Principal}.')).toEqual({
      answer: 'See the map {Jardín Principal}.',
      confidence: null,
    });
  });

  it('selects facts and the answer instruction from the UI language', () => {
    const sheet = wedding as WeddingInfo;
    const english = buildQaUserTurn({ question: 'What can we give as a gift?', lang: 'en', sheet });
    const englishSystem = buildQaSystemPrompt(sheet, 'en');
    for (const prompt of [english, englishSystem]) {
      expect(prompt).toContain('Answer in English.');
      expect(prompt).toContain('Money envelopes are preferred');
      expect(prompt).toContain('Welcome water and coffee.');
      expect(prompt).toContain('The shuttle service ends at 01:15.');
      expect(prompt).toContain('north parking lot');
      expect(prompt).toContain('contribute to the honeymoon');
      expect(prompt).not.toContain('Los novios prefieren una lluvia de sobres');
      expect(prompt).not.toContain('Agua y café de bienvenida');
      expect(prompt).not.toContain('estacionamiento norte');
      expect(prompt).not.toContain('Responde en español.');
    }
    const spanish = buildQaUserTurn({ question: '¿Qué podemos regalar?', lang: 'es', sheet });
    const spanishSystem = buildQaSystemPrompt(sheet, 'es');
    for (const prompt of [spanish, spanishSystem]) {
      expect(prompt).toContain('Responde en español.');
      expect(prompt).toContain('Los novios prefieren una lluvia de sobres');
      expect(prompt).toContain('Agua y café de bienvenida.');
      expect(prompt).toContain('El servicio de shuttle cierra a las 01:15.');
      expect(prompt).toContain('estacionamiento norte');
      expect(prompt).toContain('viaje de novios');
      expect(prompt).not.toContain('Money envelopes are preferred');
      expect(prompt).not.toContain('Welcome water and coffee');
      expect(prompt).not.toContain('contribute to the honeymoon');
      expect(prompt).not.toContain('Answer in English.');
    }
  });
});
