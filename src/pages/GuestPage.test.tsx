import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import * as deviceProbe from '../ai/device';
import * as hybrid from '../ai/hybrid';
import * as sheetLog from '../ai/sheetLog';
import type { AskContext, AskResult } from '../ai/types';
import { ToastProvider } from '../components/ToastProvider';
import * as firebaseConfig from '../firebase/config';
import type { SavedSong } from '../features/song/save';
import { latchOffline, resetOfflineLatch } from '../lib/online';
import * as onlineHook from '../lib/useOnline';
import { UI_LANG_KEY } from '../lib/uiLang';
import { GuestPage, UNSURE_LABEL } from './GuestPage';

const { saveSong } = vi.hoisted(() => ({
  saveSong: vi.fn<(record: SavedSong) => Promise<void>>(async () => undefined),
}));

vi.mock('../features/song/save', async () => {
  const actual = await vi.importActual<typeof import('../features/song/save')>('../features/song/save');
  return { ...actual, saveSong };
});

function deferred() {
  let resolve: (value: AskResult) => void = () => undefined;
  const promise = new Promise<AskResult>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

afterEach(() => {
  cleanup();
  localStorage.removeItem(UI_LANG_KEY);
  saveSong.mockClear();
});

async function chooseSpanish(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: /^ES$/ }));
}

describe('GuestPage', () => {
  it('shows the sheet, the searching state, and the real route', async () => {
    const user = userEvent.setup();
    const pending = deferred();
    const requestAnswer = vi.fn((_prompt: string, _context: AskContext) => pending.promise);
    render(
      <MemoryRouter>
        <ToastProvider>
          <GuestPage requestAnswer={requestAnswer} />
        </ToastProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { level: 1 })).toHaveProperty(
      'textContent',
      expect.stringContaining('Lucía Mendoza'),
    );
    expect(screen.getByText(/Hacienda El Sauce/)).toBeTruthy();
    expect(screen.queryByText(/Jardín El Ejemplo/)).toBeNull();
    expect(screen.getByLabelText('Your question')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Request a song' })).toBeTruthy();
    await chooseSpanish(user);
    await user.type(screen.getByLabelText('Tu pregunta'), '¿A qué hora es la ceremonia?');
    await user.click(screen.getByRole('button', { name: 'Enviar' }));
    expect(await screen.findByText('Buscando en la información de la boda…')).toBeTruthy();

    pending.resolve({
      text: 'La ceremonia es a las 16:00.',
      route: 'cloud',
      fallbackReason: 'no_model',
      latencyMs: 10,
      inputChars: 20,
      outputChars: 28,
      model: 'gemini-3.5-flash-lite',
    });

    expect(await screen.findByText('En la nube')).toBeTruthy();
    expect(screen.getByText('La ceremonia es a las 16:00.')).toBeTruthy();
    expect(screen.queryByText(UNSURE_LABEL)).toBeNull();
    const userTurn = String(requestAnswer.mock.calls[0]?.[0]);
    expect(userTurn).toContain('lang: es');
    expect(userTurn).toContain('Idioma de respuesta: español');
    expect(requestAnswer.mock.calls[0]?.[1]).toMatchObject({ feature: 'guest_question', lang: 'es' });
  });

  it('marks an English question with lang en even when the page is Spanish and the question names a place', async () => {
    const user = userEvent.setup();
    const requestAnswer = vi.fn(async (_prompt: string, _context: AskContext) => ({
      text: 'The ceremony is at 16:00.',
      route: 'cloud' as const,
      fallbackReason: 'no_threshold' as const,
      latencyMs: 8,
      inputChars: 40,
      outputChars: 28,
      model: 'gemini-3.5-flash-lite',
    }));
    render(
      <MemoryRouter>
        <ToastProvider>
          <GuestPage requestAnswer={requestAnswer} />
        </ToastProvider>
      </MemoryRouter>,
    );
    await screen.findByRole('heading', { level: 1 });
    await chooseSpanish(user);
    await user.type(screen.getByLabelText('Tu pregunta'), 'What time is the ceremony at Salón El Encanto?');
    await user.click(screen.getByRole('button', { name: 'Enviar' }));
    const userTurn = String(requestAnswer.mock.calls[0]?.[0]);
    expect(userTurn).toContain('lang: en');
    expect(userTurn).toContain('Answer language: English');
    expect(userTurn).toContain('Salón El Encanto');
    expect(requestAnswer.mock.calls[0]?.[1]).toMatchObject({ lang: 'en' });
  });

  it('does not show a low-confidence label when confidence is missing', async () => {
    const user = userEvent.setup();
    const requestAnswer = vi.fn(async () => ({
      text: 'La ceremonia es a las 16:00.',
      route: 'device' as const,
      fallbackReason: 'offline_no_threshold' as const,
      latencyMs: 4,
      inputChars: 12,
      outputChars: 28,
      model: 'gemini-nano',
    }));
    render(
      <MemoryRouter>
        <ToastProvider>
          <GuestPage requestAnswer={requestAnswer} />
        </ToastProvider>
      </MemoryRouter>,
    );
    await screen.findByRole('heading', { level: 1 });
    await chooseSpanish(user);
    await user.type(screen.getByLabelText('Tu pregunta'), '¿A qué hora es?');
    await user.click(screen.getByRole('button', { name: 'Enviar' }));
    expect(await screen.findByText('La ceremonia es a las 16:00.')).toBeTruthy();
    expect(screen.queryByText('Respuesta poco segura')).toBeNull();
    expect(screen.queryByText('Unsure answer')).toBeNull();
    expect(screen.getByText('En tu teléfono')).toBeTruthy();
    expect(UNSURE_LABEL).toBe('Respuesta poco segura');
  });

  it('answers every quick chip from the sheet when the model cannot', async () => {
    const user = userEvent.setup();
    const requestAnswer = vi.fn(async () => {
      throw new Error('firebase-config-missing');
    });
    const ask = vi.spyOn(hybrid, 'ask');
    const logged = vi.spyOn(sheetLog, 'logSheetDecision');
    render(
      <MemoryRouter>
        <ToastProvider>
          <GuestPage requestAnswer={requestAnswer} />
        </ToastProvider>
      </MemoryRouter>,
    );
    await screen.findByRole('heading', { level: 1 });
    expect(screen.getByRole('button', { name: 'EN' })).toHaveProperty('ariaPressed', 'true');
    expect(screen.getByRole('heading', { name: 'Request a song' })).toBeTruthy();
    await chooseSpanish(user);
    for (const label of ['Horario', 'Lugar', 'Vestimenta', 'Parqueo', 'Regalos', 'Contactos']) {
      await user.click(screen.getByRole('button', { name: label }));
    }
    await waitFor(() => expect(screen.getAllByText('De la ficha de la boda').length).toBe(6));
    expect(screen.queryByText('From the wedding info')).toBeNull();
    expect(screen.queryByText(UNSURE_LABEL)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'EN' }));
    for (const label of ['Schedule', 'Venue', 'Dress code', 'Parking', 'Gifts', 'Contacts']) {
      await user.click(screen.getByRole('button', { name: label }));
    }

    expect(await screen.findByText(/Money envelopes are preferred./)).toBeTruthy();
    expect(requestAnswer).toHaveBeenCalled();
    expect(ask).not.toHaveBeenCalled();
    expect(logged.mock.calls.slice(0, 6).map((call) => call[1])).toEqual(['es', 'es', 'es', 'es', 'es', 'es']);
    expect(logged.mock.calls.slice(6).map((call) => call[1])).toEqual(['en', 'en', 'en', 'en', 'en', 'en']);
    expect(screen.queryByText('Buscando en la información de la boda…')).toBeNull();
    expect(screen.queryByText(/Firebase/)).toBeNull();
    expect(screen.getAllByText('From the wedding info').length).toBe(12);
    expect(screen.queryByText('De la ficha de la boda')).toBeNull();
    expect(screen.queryByText('En la nube')).toBeNull();
    expect(screen.queryByText('En tu teléfono')).toBeNull();
    expect(screen.queryByText(UNSURE_LABEL)).toBeNull();
    expect(screen.getByText(/16:00 Ceremonia, Jardín Principal/)).toBeTruthy();
    expect(screen.getByText(/16:00 Ceremony, Jardín Principal/)).toBeTruthy();
    expect(screen.queryByText(/Ceremonia \/ Ceremony/)).toBeNull();
    expect(screen.getByText(/The wedding is at Hacienda El Sauce, Km 12.5 Carretera a La Libertad/)).toBeTruthy();
    expect(screen.getByText(/25 minutos en carro del centro de Santa Tecla/)).toBeTruthy();
    expect(screen.getByText(/25-minute drive from central Santa Tecla/)).toBeTruthy();
    expect(screen.getByText(/cada 20 minutos de 15:00 a 19:00/)).toBeTruthy();
    expect(screen.getByText(/every 20 minutes from 15:00 to 19:00/)).toBeTruthy();
    expect(screen.getByText(/Cocktail attire. Guayaberas are welcome./)).toBeTruthy();
    expect(screen.getByText(/Do not park on the highway shoulder./)).toBeTruthy();
    expect(screen.getByText(/Money envelopes are preferred./)).toBeTruthy();
    expect(screen.getByText(/Contacts: Elena Castro/)).toBeTruthy();
  });

  it('shows a guest-friendly error and logs the missing env name', async () => {
    const user = userEvent.setup();
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(firebaseConfig, 'missingEnv').mockReturnValue(['VITE_APPCHECK_SITE_KEY']);
    const requestAnswer = vi.fn(async () => {
      throw new Error('firebase-config-missing');
    });
    render(
      <MemoryRouter>
        <ToastProvider>
          <GuestPage requestAnswer={requestAnswer} />
        </ToastProvider>
      </MemoryRouter>,
    );
    await screen.findByRole('heading', { level: 1 });
    await chooseSpanish(user);
    await user.type(screen.getByLabelText('Tu pregunta'), '¿A qué hora es la ceremonia?');
    await user.click(screen.getByRole('button', { name: 'Enviar' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('No pudimos responder ahora. Intenta de nuevo en un momento.');
    expect(alert.textContent).not.toContain('VITE_');
    expect(alert.textContent).not.toContain('Firebase');
    expect(alert.textContent).not.toContain('variables de entorno');
    expect(errorSpy).toHaveBeenCalledWith('Firebase disabled: missing VITE_APPCHECK_SITE_KEY');

    await user.click(screen.getByRole('button', { name: 'EN' }));
    expect(screen.getByRole('alert').textContent).toContain(
      "We couldn't answer right now. Please try again in a moment.",
    );
  });

  it('points to the wedding-info chips when offline and the phone has no model', async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    vi.spyOn(deviceProbe, 'probeDeviceModel').mockResolvedValue('unavailable');
    const requestAnswer = vi.fn(async () => ({
      text: 'Sin conexión. Este teléfono no tiene el asistente. Usa las preguntas rápidas de la ficha.',
      route: 'device' as const,
      fallbackReason: 'no_model' as const,
      latencyMs: 0,
      inputChars: 4,
      outputChars: 80,
      model: 'gemini-nano',
    }));
    render(
      <MemoryRouter>
        <ToastProvider>
          <GuestPage requestAnswer={requestAnswer} />
        </ToastProvider>
      </MemoryRouter>,
    );
    await screen.findByRole('heading', { level: 1 });
    await chooseSpanish(user);
    await user.type(screen.getByLabelText('Tu pregunta'), '¿A qué hora es la ceremonia?');
    await user.click(screen.getByRole('button', { name: 'Enviar' }));
    expect(await screen.findByText(/Sin señal/)).toBeTruthy();
    expect(screen.getByText(/preguntas rápidas de la ficha/)).toBeTruthy();
    expect(screen.queryByText(/respondemos desde la nube/)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('probes the phone model with the UI language options', async () => {
    const user = userEvent.setup();
    const probe = vi.spyOn(deviceProbe, 'probeDeviceModel').mockResolvedValue('available');
    render(
      <MemoryRouter>
        <ToastProvider>
          <GuestPage requestAnswer={vi.fn()} />
        </ToastProvider>
      </MemoryRouter>,
    );
    await screen.findByRole('heading', { level: 1 });
    await waitFor(() => {
      expect(probe).toHaveBeenCalledWith(deviceProbe.deviceProbeOptions('en'));
    });
    await chooseSpanish(user);
    await waitFor(() => {
      expect(probe).toHaveBeenCalledWith(deviceProbe.deviceProbeOptions('es'));
    });
    probe.mockRestore();
  });

  it('shows No signal instead of the cloud banner while the offline latch is set', async () => {
    const hook = vi.spyOn(onlineHook, 'useOnline').mockReturnValue(true);
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    let resolveProbe: (status: 'unavailable') => void = () => undefined;
    const probe = vi.spyOn(deviceProbe, 'probeDeviceModel').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveProbe = resolve;
        }),
    );
    latchOffline();
    try {
      render(
        <MemoryRouter>
          <ToastProvider>
            <GuestPage requestAnswer={vi.fn()} />
          </ToastProvider>
        </MemoryRouter>,
      );
      expect(await screen.findByText(/No signal\./)).toBeTruthy();
      expect(screen.queryByText(/built-in assistant/)).toBeNull();
      await act(async () => {
        resolveProbe('unavailable');
      });
      expect(screen.getByText(/No signal\./)).toBeTruthy();
      expect(screen.queryByText(/built-in assistant/)).toBeNull();
      expect(screen.queryByText(/respondemos desde la nube/)).toBeNull();
      expect(probe).toHaveBeenCalled();
    } finally {
      hook.mockRestore();
      onLine.mockRestore();
      probe.mockRestore();
      resetOfflineLatch();
    }
  });

  it('keeps the searching state while an answer is still pending', async () => {
    const user = userEvent.setup();
    const pending = deferred();
    const requestAnswer = vi.fn(() => pending.promise);
    render(
      <MemoryRouter>
        <ToastProvider>
          <GuestPage requestAnswer={requestAnswer} />
        </ToastProvider>
      </MemoryRouter>,
    );
    await screen.findByRole('heading', { level: 1 });
    await user.type(screen.getByLabelText('Your question'), 'What time is the ceremony?');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Looking through the wedding details…')).toBeTruthy();
    expect(document.querySelector('[aria-busy="true"]')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send' })).toHaveProperty('disabled', true);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('starts in English and keeps an explicit Spanish choice', async () => {
    const user = userEvent.setup();
    const requestAnswer = vi.fn();
    const { unmount } = render(
      <MemoryRouter>
        <ToastProvider>
          <GuestPage requestAnswer={requestAnswer} />
        </ToastProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByLabelText('Your question')).toBeTruthy();
    await chooseSpanish(user);
    expect(screen.getByLabelText('Tu pregunta')).toBeTruthy();
    unmount();
    render(
      <MemoryRouter>
        <ToastProvider>
          <GuestPage requestAnswer={requestAnswer} />
        </ToastProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByLabelText('Tu pregunta')).toBeTruthy();
  });

  it('confirms a parsed dedication and falls back to an empty card', async () => {
    const user = userEvent.setup();
    const requestDedication = vi
      .fn()
      .mockResolvedValueOnce({
        fields: {
          title: 'Vivir mi vida',
          artist: null,
          dedicated_to: 'Karla',
          message: 'she just got engaged',
        },
        route: 'device' as const,
        fallbackReason: null,
        parsed: true,
      })
      .mockResolvedValueOnce({
        fields: { title: null, artist: null, dedicated_to: null, message: null },
        route: 'cloud' as const,
        fallbackReason: 'no_threshold' as const,
        parsed: false,
      });
    render(
      <MemoryRouter>
        <ToastProvider>
          <GuestPage requestDedication={requestDedication} />
        </ToastProvider>
      </MemoryRouter>,
    );
    await screen.findByRole('heading', { name: 'Request a song' });
    await user.click(screen.getByRole('button', { name: 'Request a song' }));
    await user.type(
      screen.getByLabelText('Your request'),
      'Play Vivir mi vida for my sister Karla, she just got engaged!',
    );
    await user.click(screen.getByRole('button', { name: 'Read request' }));
    expect(await screen.findByText('On your phone')).toBeTruthy();
    expect(screen.getByLabelText('Title')).toHaveProperty('value', 'Vivir mi vida');
    expect(screen.getByLabelText('Who is it for?')).toHaveProperty('value', 'Karla');
    expect(screen.getByLabelText('Message to read aloud')).toHaveProperty('value', 'she just got engaged');
    await user.click(screen.getByRole('button', { name: 'Save request' }));
    expect(saveSong).toHaveBeenCalledOnce();
    expect(saveSong.mock.calls[0]?.[0]).toMatchObject({
      slot: 1,
      title: 'Vivir mi vida',
      artist: null,
      dedicated_to: 'Karla',
      dedication_message: 'she just got engaged',
      ambiguous: false,
      raw_text: 'Play Vivir mi vida for my sister Karla, she just got engaged!',
    });
    expect(await screen.findByText('Song saved')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'ES' }));
    await user.type(screen.getByLabelText('Tu pedido'), 'algo que no se lee');
    await user.click(screen.getByRole('button', { name: 'Leer pedido' }));
    expect(await screen.findByText('No pude leer el pedido. Completa los campos.')).toBeTruthy();
    expect(screen.getByText('En la nube')).toBeTruthy();
    expect(screen.getByLabelText('Título')).toHaveProperty('value', '');
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.getByLabelText('Tu pedido')).toBeTruthy();
  });

  it('collapses the song card until it is opened, and keeps a typed draft expanded', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <ToastProvider>
          <GuestPage />
        </ToastProvider>
      </MemoryRouter>,
    );
    const header = await screen.findByRole('button', { name: 'Request a song' });
    expect(header.getAttribute('aria-expanded')).toBe('false');
    expect(header.getAttribute('aria-controls')).toBe('song-request-panel');
    expect(header.textContent).toContain('♪');
    expect(header.textContent).toContain('∨');
    expect(document.getElementById('song-request-panel')?.hasAttribute('hidden')).toBe(true);
    expect(screen.queryByRole('button', { name: 'Read request' })).toBeNull();

    await user.click(header);
    expect(header.getAttribute('aria-expanded')).toBe('true');
    expect(header.textContent).toContain('∧');
    expect(screen.getByText('Type the song and, if you want, who it is for.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Read request' })).toBeTruthy();

    await user.click(header);
    expect(header.getAttribute('aria-expanded')).toBe('false');
    expect(document.getElementById('song-request-panel')?.hasAttribute('hidden')).toBe(true);
    expect(screen.queryByRole('button', { name: 'Read request' })).toBeNull();

    await user.click(header);
    await user.type(screen.getByLabelText('Your request'), 'Vivir mi vida');
    await user.click(header);
    expect(header.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByLabelText('Your request')).toHaveProperty('value', 'Vivir mi vida');

    await chooseSpanish(user);
    const spanish = screen.getByRole('button', { name: 'Pide una canción' });
    expect(spanish.getAttribute('aria-expanded')).toBe('true');
    expect(spanish.textContent).toContain('♪');
    expect(spanish.textContent).toContain('∧');
    expect(screen.getByLabelText('Tu pedido')).toHaveProperty('value', 'Vivir mi vida');
  });

  it('opens the song card from the #song-request deep link', async () => {
    render(
      <MemoryRouter initialEntries={['/#song-request']}>
        <ToastProvider>
          <GuestPage />
        </ToastProvider>
      </MemoryRouter>,
    );
    const header = await screen.findByRole('button', { name: 'Request a song' });
    expect(header.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByLabelText('Your request')).toBeTruthy();
  });
});
