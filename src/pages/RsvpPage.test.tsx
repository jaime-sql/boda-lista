import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import * as deviceProbe from '../ai/device';
import type { SavedRsvp } from '../features/rsvp/save';
import type { SavedSong } from '../features/song/save';
import * as firebaseConfig from '../firebase/config';
import { UI_LANG_KEY } from '../lib/uiLang';
import { RsvpPage, UNSURE_LABEL } from './RsvpPage';

const { extractRsvp, saveRsvp, extractSong, extractSongs, saveSong } = vi.hoisted(() => {
  const extractSong = vi.fn();
  return {
    extractRsvp: vi.fn(),
    saveRsvp: vi.fn<(record: SavedRsvp) => Promise<void>>(async () => undefined),
    extractSong,
    extractSongs: vi.fn(async (items: { text: string }[]) => {
      const attempts = [];
      for (const item of items) attempts.push(await extractSong(item.text));
      return attempts;
    }),
    saveSong: vi.fn<(record: SavedSong) => Promise<void>>(async () => undefined),
  };
});

vi.mock('../features/rsvp/extract', () => ({
  extractRsvp,
}));

vi.mock('../features/rsvp/save', async () => {
  const actual = await vi.importActual<typeof import('../features/rsvp/save')>('../features/rsvp/save');
  return { ...actual, saveRsvp };
});

vi.mock('../features/song/extract', () => ({
  extractSong,
  extractSongs,
}));

vi.mock('../features/song/save', async () => {
  const actual = await vi.importActual<typeof import('../features/song/save')>('../features/song/save');
  return { ...actual, saveSong };
});

const extracted = {
  attending: 'yes' as const,
  party_size: 3,
  meal_restrictions: ['vegetarian'],
  kids_count: 1,
  needs_ride: false,
  ambiguous: false,
  confidence: 0.91,
};

afterEach(() => {
  cleanup();
  extractRsvp.mockReset();
  saveRsvp.mockClear();
  extractSong.mockReset();
  extractSongs.mockClear();
  saveSong.mockClear();
  localStorage.removeItem(UI_LANG_KEY);
  vi.restoreAllMocks();
});

async function renderSpanish(user: ReturnType<typeof userEvent.setup>) {
  renderRsvp();
  await user.click(await screen.findByRole('button', { name: /^ES$/ }));
}

function renderRsvp() {
  render(
    <MemoryRouter initialEntries={['/rsvp?code=FAM1']}>
      <RsvpPage />
    </MemoryRouter>,
  );
}

describe('RsvpPage', () => {
  it('probes the phone model with the UI language options', async () => {
    const user = userEvent.setup();
    const probe = vi.spyOn(deviceProbe, 'probeDeviceModel').mockResolvedValue('available');
    renderRsvp();
    await screen.findByRole('heading', { level: 1 });
    await waitFor(() => {
      expect(probe).toHaveBeenCalledWith(deviceProbe.deviceProbeOptions('en'));
    });
    await user.click(screen.getByRole('button', { name: /^ES$/ }));
    await waitFor(() => {
      expect(probe).toHaveBeenCalledWith(deviceProbe.deviceProbeOptions('es'));
    });
  });

  it('confirms extracted fields, saves requested songs preserving slots, and shows summary', async () => {
    const user = userEvent.setup();
    extractRsvp.mockResolvedValue({
      extraction: extracted,
      result: {
        text: '{}',
        route: 'cloud',
        fallbackReason: 'no_threshold',
        latencyMs: 8,
        inputChars: 20,
        outputChars: 40,
        model: 'gemini-3.5-flash-lite',
      },
      retried: false,
    });
    extractSong
      .mockResolvedValueOnce({
        extraction: {
          title: 'Vivir Mi Vida',
          artist: 'Marc Anthony',
          energy: 'dance',
          ambiguous: false,
          confidence: 0.94,
        },
        result: {
          text: '{}',
          route: 'device',
          fallbackReason: null,
          latencyMs: 6,
          inputChars: 18,
          outputChars: 30,
          model: 'gemini-nano',
        },
        retried: false,
      })
      .mockResolvedValueOnce({
        extraction: {
          title: null,
          artist: 'Marc Anthony',
          energy: 'dance',
          ambiguous: true,
          confidence: 0.4,
        },
        result: {
          text: '{}',
          route: 'cloud',
          fallbackReason: 'low_confidence',
          latencyMs: 9,
          inputChars: 18,
          outputChars: 30,
          model: 'gemini-3.5-flash-lite',
        },
        retried: false,
      });

    await renderSpanish(user);
    expect(await screen.findByRole('heading', { name: 'Tu invitación' })).toBeTruthy();
    expect(
      screen.getByText(
        'Escribe tu respuesta como se la mandarías a los novios: quiénes van y si alguien tiene alguna restricción.',
      ),
    ).toBeTruthy();
    expect(screen.getByLabelText('Código de invitación')).toHaveProperty('placeholder', 'Ej. GARCIA-24');
    await user.click(screen.getByRole('button', { name: /^EN$/ }));
    expect(
      screen.getByText("Write your reply like you'd text the couple: who's coming and any dietary needs."),
    ).toBeTruthy();
    expect(screen.getByLabelText('Invite code')).toHaveProperty('placeholder', 'e.g. GARCIA-24');
    expect(screen.getByLabelText('Reply')).toHaveProperty(
      'placeholder',
      'e.g. Yes, three of us are coming. One is vegetarian.',
    );
    await user.click(screen.getByRole('button', { name: /^ES$/ }));
    await user.type(screen.getByLabelText('Respuesta'), 'Si, vamos tres');
    await user.click(screen.getByRole('button', { name: 'Leer respuesta' }));
    expect(await screen.findByRole('button', { name: 'Sí, ahí estaremos' })).toHaveProperty('ariaPressed', 'true');
    expect(screen.getByText('En la nube')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'EN' }));
    expect(screen.getByText('In the cloud')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'ES' }));
    await user.click(screen.getByRole('button', { name: 'Continuar' }));

    expect(await screen.findByRole('heading', { name: 'Canciones para el DJ' })).toBeTruthy();
    expect(saveRsvp).toHaveBeenCalledOnce();
    const saved = saveRsvp.mock.calls[0]?.[0] as SavedRsvp;
    expect(saved.household_id).toBe('FAM1');
    expect(saved.edited).toBe(false);
    expect(saved).not.toHaveProperty('text');

    await user.type(screen.getByLabelText('Canción 1'), 'Vivir mi vida de Marc Anthony');
    await user.type(screen.getAllByLabelText('¿Para quién?')[0]!, 'Karla');
    await user.type(screen.getAllByLabelText('Mensaje')[0]!, 'Se acaba de comprometer');
    await user.type(screen.getByLabelText('Canción 3'), 'la de Marc Anthony');
    await user.click(screen.getByRole('button', { name: 'Enviar respuesta' }));

    expect(await screen.findByRole('heading', { name: 'Gracias por confirmar' })).toBeTruthy();
    expect(saveSong).toHaveBeenCalledTimes(2);
    expect(saveSong.mock.calls[0]?.[0]).toMatchObject({
      household_id: 'FAM1',
      slot: 1,
      title: 'Vivir Mi Vida',
      artist: 'Marc Anthony',
      energy: 'dance',
      ambiguous: false,
      dedicated_to: 'Karla',
      dedication_message: 'Se acaba de comprometer',
    });
    expect(saveSong.mock.calls[1]?.[0]).toMatchObject({
      household_id: 'FAM1',
      slot: 3,
      title: null,
      artist: 'Marc Anthony',
      ambiguous: true,
      raw_text: 'la de Marc Anthony',
    });
    expect(saveSong.mock.calls[1]?.[0]).not.toHaveProperty('dedicated_to');
    expect(screen.getByText('Vivir Mi Vida · Marc Anthony')).toBeTruthy();
    expect(screen.getByText(/¿Para quién\? Karla/)).toBeTruthy();
    expect(screen.getByText(/Se acaba de comprometer/)).toBeTruthy();
    expect(screen.getByText('“la de Marc Anthony” (Revisar)')).toBeTruthy();
    expect(screen.getByText('En tu teléfono')).toBeTruthy();
    expect(screen.getByText('En la nube')).toBeTruthy();
  });

  it('prefills up to three songs from the same RSVP read', async () => {
    const user = userEvent.setup();
    extractRsvp.mockResolvedValue({
      extraction: extracted,
      songs: ['QA Song 1 - Artist A', 'QA Song 2 - Artist B'],
      result: {
        text: '{}',
        route: 'device',
        fallbackReason: null,
        latencyMs: 8,
        inputChars: 20,
        outputChars: 40,
        model: 'gemini-nano',
      },
      retried: false,
    });
    await renderSpanish(user);
    await screen.findByRole('heading', { name: 'Tu invitación' });
    await user.type(screen.getByLabelText('Respuesta'), 'Sí vamos. Canciones: QA Song 1 - Artist A, QA Song 2 - Artist B');
    await user.click(screen.getByRole('button', { name: 'Leer respuesta' }));
    expect(await screen.findByText('En tu teléfono')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Continuar' }));
    expect(await screen.findByLabelText('Canción 1')).toHaveProperty('value', 'QA Song 1 - Artist A');
    expect(screen.getByLabelText('Canción 2')).toHaveProperty('value', 'QA Song 2 - Artist B');
    expect(screen.getByLabelText('Canción 3')).toHaveProperty('value', '');
  });

  it('tells an offline guest the reply will send when the network returns', async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await renderSpanish(user);
    expect(await screen.findByText('Sin conexión: se enviará al volver')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'EN' }));
    expect(screen.getByText('Offline: will send when back online')).toBeTruthy();
    expect(screen.queryByText('Sin conexión: se enviará al volver')).toBeNull();
  });

  it('renders complétalos and does not keep the misspelling', () => {
    const roots = ['src', 'e2e', 'public', 'data', 'tools'].map((dir) => join(process.cwd(), dir));
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) {
          walk(path);
          continue;
        }
        if (/\.(ts|tsx|js|jsx|json|html|md|css|mjs)$/.test(name)) files.push(path);
      }
    };
    for (const root of roots) walk(root);
    const unaccented = ['completa', 'los'].join('');
    const wrongAccent = `complet${String.fromCharCode(0xe1)}los`;
    const misses: string[] = [];
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      const lower = text.toLowerCase();
      if (lower.includes(unaccented) || lower.includes(wrongAccent)) misses.push(file);
    }
    expect(misses).toEqual([]);
    expect(readFileSync(join(process.cwd(), 'src/pages/RsvpPage.tsx'), 'utf8')).toContain('complétalos');
  });

  it('shows the unread-reply note in the active language', async () => {
    const user = userEvent.setup();
    extractRsvp.mockResolvedValue({
      extraction: null,
      result: {
        text: 'no',
        route: 'device',
        fallbackReason: 'offline_no_threshold',
        latencyMs: 8,
        inputChars: 4,
        outputChars: 2,
        model: 'gemini-nano',
      },
      retried: false,
    });
    renderRsvp();
    await screen.findByRole('heading', { name: 'Your invitation' });
    await user.type(screen.getByLabelText('Reply'), 'hmm');
    await user.click(screen.getByRole('button', { name: 'Read reply' }));
    expect(
      await screen.findByText('I could not read that reply. Check the fields and fill them in.'),
    ).toBeTruthy();
    expect(screen.getByText('Unsure answer')).toBeTruthy();
    expect(screen.queryByText(/No pude leer esa respuesta/)).toBeNull();
    await user.click(screen.getByRole('button', { name: /^ES$/ }));
    expect(screen.getByText('No pude leer esa respuesta. Revisa los campos y complétalos.')).toBeTruthy();
    expect(screen.getByText('Respuesta poco segura')).toBeTruthy();
    expect(screen.queryByText('Unsure answer')).toBeNull();
  });

  it('shows an empty form with a revisa note when extraction fails', async () => {
    const user = userEvent.setup();
    extractRsvp.mockResolvedValue({
      extraction: null,
      result: {
        text: 'no',
        route: 'cloud',
        fallbackReason: 'no_threshold',
        latencyMs: 8,
        inputChars: 20,
        outputChars: 2,
        model: 'gemini-3.5-flash-lite',
      },
      retried: true,
    });
    await renderSpanish(user);
    await screen.findByRole('heading', { name: 'Tu invitación' });
    await user.type(screen.getByLabelText('Respuesta'), 'hmm');
    await user.click(screen.getByRole('button', { name: 'Leer respuesta' }));
    expect(await screen.findByText(/Revisa los campos/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Continuar' })).toHaveProperty('disabled', true);
  });

  it('labels an offline extraction, highlights a maybe reply, and allows skipping songs', async () => {
    const user = userEvent.setup();
    extractRsvp.mockResolvedValue({
      extraction: { ...extracted, attending: 'maybe', ambiguous: true, confidence: 0.2 },
      result: {
        text: '{}',
        route: 'device',
        fallbackReason: 'offline_no_threshold',
        latencyMs: 8,
        inputChars: 20,
        outputChars: 40,
        model: 'gemini-nano',
      },
      retried: false,
    });
    await renderSpanish(user);
    await screen.findByRole('heading', { name: 'Tu invitación' });
    await user.type(screen.getByLabelText('Respuesta'), 'tal vez');
    await user.click(screen.getByRole('button', { name: 'Leer respuesta' }));
    expect(await screen.findByText(UNSURE_LABEL)).toBeTruthy();
    expect(screen.getByText('Revisa estos campos antes de enviar.')).toBeTruthy();
    expect(document.querySelector('.review')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Continuar' }));
    expect(await screen.findByRole('heading', { name: 'Canciones para el DJ' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Omitir canciones' }));
    expect(await screen.findByRole('heading', { name: 'Gracias por confirmar' })).toBeTruthy();
    expect(saveSong).not.toHaveBeenCalled();
    expect(screen.getByText('Sin canciones')).toBeTruthy();
  });

  it('skips songs step directly when guest is not attending', async () => {
    const user = userEvent.setup();
    extractRsvp.mockResolvedValue({
      extraction: { ...extracted, attending: 'no', party_size: null, kids_count: null },
      result: {
        text: '{}',
        route: 'cloud',
        fallbackReason: 'no_threshold',
        latencyMs: 8,
        inputChars: 20,
        outputChars: 40,
        model: 'gemini-3.5-flash-lite',
      },
      retried: false,
    });
    await renderSpanish(user);
    await screen.findByRole('heading', { name: 'Tu invitación' });
    await user.type(screen.getByLabelText('Respuesta'), 'No podremos ir');
    await user.click(screen.getByRole('button', { name: 'Leer respuesta' }));
    await user.click(await screen.findByRole('button', { name: 'Enviar respuesta' }));
    expect(await screen.findByRole('heading', { name: 'Gracias por confirmar' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Canciones para el DJ' })).toBeNull();
  });

  it('shows a guest-friendly error and logs the missing env name when reading fails', async () => {
    const user = userEvent.setup();
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(firebaseConfig, 'missingEnv').mockReturnValue(['VITE_APPCHECK_SITE_KEY']);
    extractRsvp.mockRejectedValue(new Error('firebase-config-missing'));
    await renderSpanish(user);
    await screen.findByRole('heading', { name: 'Tu invitación' });
    await user.type(screen.getByLabelText('Respuesta'), 'Si, vamos tres');
    await user.click(screen.getByRole('button', { name: 'Leer respuesta' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('No pudimos responder ahora. Intenta de nuevo en un momento.');
    expect(alert.textContent).not.toContain('VITE_');
    expect(alert.textContent).not.toContain('variables de entorno');
    expect(screen.queryByText(/Revisa los campos/)).toBeNull();
    expect(errorSpy).toHaveBeenCalledWith('Firebase disabled: missing VITE_APPCHECK_SITE_KEY');

    await user.click(screen.getByRole('button', { name: 'EN' }));
    expect(screen.getByRole('alert').textContent).toContain(
      "We couldn't answer right now. Please try again in a moment.",
    );
  });

  it('pre-checks allergen boxes from the extraction and saves the guest edit', async () => {
    const user = userEvent.setup();
    extractRsvp.mockResolvedValue({
      extraction: {
        ...extracted,
        meal_restrictions: ['vegetarian', 'allergy:peanuts', 'allergy:kiwi'],
      },
      result: {
        text: '{}',
        route: 'cloud',
        fallbackReason: 'no_threshold',
        latencyMs: 8,
        inputChars: 20,
        outputChars: 40,
        model: 'gemini-3.5-flash-lite',
      },
      retried: false,
    });
    await renderSpanish(user);
    await screen.findByRole('heading', { name: 'Tu invitación' });
    await user.type(screen.getByLabelText('Respuesta'), 'Uno vegetariano, alergia al maní y al kiwi');
    await user.click(screen.getByRole('button', { name: 'Leer respuesta' }));
    expect(await screen.findByRole('heading', { name: 'Alergias y alimentación' })).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Vegetariano' })).toHaveProperty('ariaChecked', 'true');
    expect(screen.getByRole('checkbox', { name: 'Frutos secos' })).toHaveProperty('ariaChecked', 'true');
    expect(screen.getByRole('checkbox', { name: 'Lácteos' })).toHaveProperty('ariaChecked', 'false');
    expect(screen.getByLabelText('Otra alergia o nota')).toHaveProperty('value', 'kiwi');

    await user.click(screen.getByRole('checkbox', { name: 'Frutos secos' }));
    await user.click(screen.getByRole('checkbox', { name: 'Vegano' }));
    await user.clear(screen.getByLabelText('Otra alergia o nota'));
    await user.type(screen.getByLabelText('Otra alergia o nota'), 'mostaza');
    await user.click(screen.getByRole('button', { name: 'EN' }));
    expect(screen.getByRole('heading', { name: 'Allergies and dietary needs' })).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Vegan' })).toHaveProperty('ariaChecked', 'true');
    expect(screen.getByLabelText('Other allergy or note')).toHaveProperty('value', 'mostaza');
    await user.click(screen.getByRole('button', { name: 'ES' }));
    await user.click(screen.getByRole('button', { name: 'Continuar' }));

    expect(saveRsvp).toHaveBeenCalledOnce();
    const saved = saveRsvp.mock.calls[0]?.[0] as SavedRsvp;
    expect(saved.meal_restrictions).toEqual(['vegetarian', 'vegan', 'allergy:mostaza']);
    expect(saved.edited).toBe(true);
    expect(saved).not.toHaveProperty('text');
  });

  it('keeps extracted dietary tags when the guest does not edit them', async () => {
    const user = userEvent.setup();
    extractRsvp.mockResolvedValue({
      extraction: { ...extracted, meal_restrictions: ['allergy:peanuts', 'vegan'] },
      result: {
        text: '{}',
        route: 'device',
        fallbackReason: 'offline_no_threshold',
        latencyMs: 8,
        inputChars: 20,
        outputChars: 40,
        model: 'gemini-nano',
      },
      retried: false,
    });
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await renderSpanish(user);
    await screen.findByRole('heading', { name: 'Tu invitación' });
    expect(screen.getByText('Sin conexión: se enviará al volver')).toBeTruthy();
    await user.type(screen.getByLabelText('Respuesta'), 'Vegano y alergia al maní');
    await user.click(screen.getByRole('button', { name: 'Leer respuesta' }));
    expect(await screen.findByRole('checkbox', { name: 'Frutos secos' })).toHaveProperty('ariaChecked', 'true');
    await user.click(screen.getByRole('button', { name: 'Continuar' }));
    const saved = saveRsvp.mock.calls[0]?.[0] as SavedRsvp;
    expect(saved.meal_restrictions).toEqual(['allergy:nuts', 'vegan']);
    expect(saved.edited).toBe(false);
  });

  it('keeps the guest on the form when saving fails', async () => {
    const user = userEvent.setup();
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(firebaseConfig, 'missingEnv').mockReturnValue(['VITE_APPCHECK_SITE_KEY']);
    extractRsvp.mockResolvedValue({
      extraction: extracted,
      result: {
        text: '{}',
        route: 'cloud',
        fallbackReason: 'no_threshold',
        latencyMs: 8,
        inputChars: 20,
        outputChars: 40,
        model: 'gemini-3.5-flash-lite',
      },
      retried: false,
    });
    saveRsvp.mockRejectedValue(new Error('firebase-config-missing'));
    await renderSpanish(user);
    await screen.findByRole('heading', { name: 'Tu invitación' });
    await user.type(screen.getByLabelText('Respuesta'), 'Si, vamos tres');
    await user.click(screen.getByRole('button', { name: 'Leer respuesta' }));
    await user.click(await screen.findByRole('button', { name: 'Continuar' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('No pudimos responder ahora. Intenta de nuevo en un momento.');
    expect(screen.queryByRole('heading', { name: 'Gracias por confirmar' })).toBeNull();
    expect(errorSpy).toHaveBeenCalledWith('Firebase disabled: missing VITE_APPCHECK_SITE_KEY');
  });
});
