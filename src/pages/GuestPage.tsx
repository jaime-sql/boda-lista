import * as Form from '@radix-ui/react-form';
import { useLocation, useNavigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { useUiLang } from '../lib/uiLang';
import type { FormEvent } from 'react';
import { ask } from '../ai/hybrid';
import { logSheetDecision } from '../ai/sheetLog';
import type { AskContext, AskResult, FallbackReason, Route } from '../ai/types';
import { deviceProbeOptions, probeDeviceModel, type DeviceAvailability } from '../ai/device';
import { Icon, Izote } from '../components/Icon';
import { LangToggle } from '../components/LangToggle';
import { OfflineBadge, RouteBadge } from '../components/RouteBadge';
import { useToast } from '../components/ToastProvider';
import { resolveWeddingInfo } from '../data/loadWeddingInfo';
import type { WeddingInfo } from '../data/types';
import { markLastPromptDetails } from '../debug/sessionLog';
import { GUEST_FAILURE, OFFLINE_NO_MODEL, logGuestFailure } from '../lib/guestFailure';
import { CHIP_TOPICS, formatChipAnswer, type ChipTopic } from '../features/qa/chips';
import { detectQuestionLanguage } from '../features/qa/language';
import {
  UNKNOWN_ANSWER,
  UNKNOWN_ANSWER_EN,
  buildQaSystemPrompt,
  buildQaUserTurn,
  deviceOutputNeedsTemplate,
  parseGuestModelAnswer,
  showLowConfidenceLabel,
} from '../features/qa/prompt';
import {
  calendarUrl,
  ceremonyItem,
  dateLine,
  formatClock,
  mapsUrl,
  partnerInitials,
  personName,
  venueLine,
  whatsAppUrl,
  type UiLang,
} from '../features/qa/sheetView';
import { extractDedication, type DedicationAttempt } from '../features/song/dedication';
import { saveSong, songHouseholdId, toSavedSong } from '../features/song/save';
import { isOfflineNow } from '../lib/online';
import { getSessionId } from '../lib/session';
import { useOnline } from '../lib/useOnline';

type Topic = ChipTopic;

const TOPIC_ICON = {
  schedule: 'clock',
  venue: 'pin',
  dress: 'shirt',
  parking: 'parking',
  gifts: 'gift',
  contacts: 'phonecall',
} as const;

const COPY = {
  es: {
    eyebrow: 'Nos casamos',
    calendar: 'Al calendario',
    directions: 'Cómo llegar',
    quick: 'Preguntas rápidas',
    topics: {
      schedule: 'Horario',
      venue: 'Lugar',
      dress: 'Vestimenta',
      parking: 'Parqueo',
      gifts: 'Regalos',
      contacts: 'Contactos',
    },
    questions: {
      schedule: '¿Cuál es el horario?',
      venue: '¿Dónde es la boda?',
      dress: '¿Cuál es el código de vestimenta?',
      parking: '¿Hay parqueo?',
      gifts: '¿Qué podemos regalar?',
      contacts: '¿A quién contacto?',
    },
    placeholder: 'Escribe tu pregunta…',
    label: 'Tu pregunta',
    send: 'Enviar',
    emptyField: 'Escribe una pregunta.',
    searching: 'Buscando en la información de la boda…',
    cloudBanner: 'Este teléfono no tiene el asistente integrado, así que respondemos desde la nube.',
    offlineLead: 'Sin señal.',
    offlineRest: 'Igual te respondemos desde tu teléfono con la información guardada.',
    idkBody: 'No está en la información de la boda y no queremos inventarte una respuesta.',
    askCouple: 'Pregúntale a los novios',
    another: 'Hacer otra pregunta',
    unsure: 'Respuesta poco segura',
    noSource: 'Sin fuente',
    source: 'Fuente',
    askTab: 'Preguntar',
    confirmTab: 'Confirmar',
    detailsTab: 'Detalles',
    later: 'Esa parte llega después.',
    sheetError: 'No se pudo abrir la hoja de la boda.',
    ready: 'Respuesta lista',
    songTitle: 'Pide una canción',
    songHint: 'Escribe la canción y, si quieres, a quién se la dedicas.',
    songPlaceholder: 'Pon Vivir mi vida para mi hermana Karla, ¡se acaba de comprometer!',
    songLabel: 'Tu pedido',
    songSend: 'Leer pedido',
    songReading: 'Leyendo el pedido…',
    songConfirm: 'Confirma la canción',
    songTitleField: 'Título',
    songArtistField: 'Artista',
    songFor: '¿Para quién?',
    songMessage: 'Mensaje para leer en voz alta',
    songSave: 'Guardar pedido',
    songSaving: 'Guardando…',
    songCancel: 'Cancelar',
    songEmpty: 'No pude leer el pedido. Completa los campos.',
    songSaved: 'Canción guardada',
    songQueued: 'Guardado, se enviará al volver la señal',
    songNeed: 'Escribe al menos el título, el artista o la dedicatoria.',
  },
  en: {
    eyebrow: 'We are getting married',
    calendar: 'Add to calendar',
    directions: 'Get directions',
    quick: 'Quick questions',
    topics: {
      schedule: 'Schedule',
      venue: 'Venue',
      dress: 'Dress code',
      parking: 'Parking',
      gifts: 'Gifts',
      contacts: 'Contacts',
    },
    questions: {
      schedule: 'What is the schedule?',
      venue: 'Where is the wedding?',
      dress: 'What is the dress code?',
      parking: 'Is there parking?',
      gifts: 'What can we give as a gift?',
      contacts: 'Who can I contact?',
    },
    placeholder: 'Write your question…',
    label: 'Your question',
    send: 'Send',
    emptyField: 'Write a question.',
    searching: 'Looking through the wedding details…',
    cloudBanner: 'This phone does not have the built-in assistant, so we answer from the cloud.',
    offlineLead: 'No signal.',
    offlineRest: 'We can still answer from your phone with the saved details.',
    idkBody: 'It is not in the wedding details, and we will not invent an answer.',
    askCouple: 'Ask the couple',
    another: 'Ask another question',
    unsure: 'Unsure answer',
    noSource: 'No source',
    source: 'Source',
    askTab: 'Ask',
    confirmTab: 'RSVP',
    detailsTab: 'Details',
    later: 'That part comes later.',
    sheetError: 'The wedding sheet could not be opened.',
    ready: 'Answer ready',
    songTitle: 'Request a song',
    songHint: 'Type the song and, if you want, who it is for.',
    songPlaceholder: 'Play Vivir mi vida for my sister Karla, she just got engaged!',
    songLabel: 'Your request',
    songSend: 'Read request',
    songReading: 'Reading the request…',
    songConfirm: 'Confirm the song',
    songTitleField: 'Title',
    songArtistField: 'Artist',
    songFor: 'Who is it for?',
    songMessage: 'Message to read aloud',
    songSave: 'Save request',
    songSaving: 'Saving…',
    songCancel: 'Cancel',
    songEmpty: 'Could not read that request. Fill in the fields.',
    songSaved: 'Song saved',
    songQueued: 'Saved, will send when back online',
    songNeed: 'Enter a title, an artist, or a dedication.',
  },
} as const;

export const UNSURE_LABEL = 'Respuesta poco segura';

type ChatTurn = {
  question: string;
  topic: Topic | null;
  answer: string;
  route: Route;
  unknown: boolean;
  unsure: boolean;
  offline?: boolean;
};

type SongDraft = {
  source: string;
  title: string;
  artist: string;
  dedicatedTo: string;
  message: string;
  route: Route | null;
  fallbackReason: FallbackReason | null;
  parsed: boolean;
  offline?: boolean;
};

type GuestPageProps = {
  requestAnswer?: (prompt: string, context: AskContext) => Promise<AskResult>;
  requestDedication?: (text: string, lang: UiLang) => Promise<DedicationAttempt>;
};

const SONG_PANEL_ID = 'song-request-panel';

function songDeepLink(hash: string): boolean {
  return hash === '#song-request' || hash === '#song-request-title';
}

function songDraftInProgress(text: string, draft: SongDraft | null): boolean {
  if (text.trim().length > 0) return true;
  if (!draft) return false;
  return [draft.source, draft.title, draft.artist, draft.dedicatedTo, draft.message].some((part) => part.trim().length > 0);
}

function refusalPhrase(text: string): string | null {
  const normalized = text.trim().replace(/\s+/g, ' ');
  if (normalized === UNKNOWN_ANSWER) return UNKNOWN_ANSWER;
  if (normalized === UNKNOWN_ANSWER_EN) return UNKNOWN_ANSWER_EN;
  return null;
}

function isUnknownAnswer(text: string): boolean {
  return refusalPhrase(text) !== null;
}

export function GuestPage({ requestAnswer = ask, requestDedication = extractDedication }: GuestPageProps) {
  const online = useOnline() && !isOfflineNow();
  const navigate = useNavigate();
  const location = useLocation();
  const publish = useToast();
  const [lang, setLang] = useUiLang();
  const copy = COPY[lang];
  const [sheet, setSheet] = useState<WeddingInfo | null>(null);
  const [sheetStatus, setSheetStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [question, setQuestion] = useState('');
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [activeTopic, setActiveTopic] = useState<Topic | null>(null);
  const [failed, setFailed] = useState(false);
  const [device, setDevice] = useState<DeviceAvailability | null>(null);
  const [songText, setSongText] = useState('');
  const [songBusy, setSongBusy] = useState(false);
  const [songDraft, setSongDraft] = useState<SongDraft | null>(null);
  const songLinked = songDeepLink(location.hash);
  const songDraftOpen = songDraftInProgress(songText, songDraft);
  const [songOpen, setSongOpen] = useState(songLinked);

  useEffect(() => {
    if (songLinked || songDraftOpen) setSongOpen(true);
  }, [songLinked, songDraftOpen]);

  useEffect(() => {
    let alive = true;
    setSheetStatus('loading');
    resolveWeddingInfo({ online: navigator.onLine })
      .then((info) => {
        if (!alive) return;
        setSheet(info);
        setSheetStatus('ready');
      })
      .catch(() => {
        if (alive) setSheetStatus('error');
      });
    return () => {
      alive = false;
    };
  }, [online]);

  useEffect(() => {
    let alive = true;
    probeDeviceModel(deviceProbeOptions(lang))
      .then((status) => {
        if (alive) setDevice(status);
      })
      .catch(() => {
        if (alive) setDevice('unavailable');
      });
    return () => {
      alive = false;
    };
  }, [lang]);

  async function submit(text: string, topic: Topic | null) {
    const trimmed = text.trim();
    if (!trimmed || !sheet) return;
    setFailed(false);
    setPendingQuestion(trimmed);
    setActiveTopic(topic);
    try {
      const questionLang = detectQuestionLanguage(trimmed, lang);
      const result = await requestAnswer(buildQaUserTurn({ question: trimmed, lang: questionLang, sheet }), {
        feature: 'guest_question',
        system: buildQaSystemPrompt(sheet, questionLang),
        lang: questionLang,
      });
      const parsed = parseGuestModelAnswer(result.text);
      const answer = parsed.answer.trim();
      if (parsed.confidence !== null) {
        markLastPromptDetails({ confidence: parsed.confidence });
      }
      setTurns((current) => [
        ...current,
        {
          question: trimmed,
          topic,
          answer,
          route: result.route,
          unknown: answer.length === 0 || isUnknownAnswer(answer),
          unsure: showLowConfidenceLabel(parsed.confidence),
          offline: result.offline === true,
        },
      ]);
      setQuestion('');
      publish({ title: copy.ready });
    } catch (caught) {
      logGuestFailure(caught);
      setFailed(true);
      const failure = !online && device !== 'available' ? OFFLINE_NO_MODEL[lang] : GUEST_FAILURE[lang];
      publish({ title: failure.title, description: failure.body });
    } finally {
      setPendingQuestion(null);
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit(question, null);
  }

  async function readSongRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = songText.trim();
    if (!trimmed || songBusy) return;
    setSongBusy(true);
    setFailed(false);
    try {
      const attempt = await requestDedication(trimmed, lang);
      setSongDraft({
        source: trimmed,
        title: attempt.fields.title ?? '',
        artist: attempt.fields.artist ?? '',
        dedicatedTo: attempt.fields.dedicated_to ?? '',
        message: attempt.fields.message ?? '',
        route: attempt.offline ? null : attempt.route,
        fallbackReason: attempt.fallbackReason,
        parsed: attempt.parsed,
        offline: attempt.offline,
      });
    } catch (caught) {
      logGuestFailure(caught);
      setSongDraft({
        source: trimmed,
        title: '',
        artist: '',
        dedicatedTo: '',
        message: '',
        route: null,
        fallbackReason: null,
        parsed: false,
        offline: !online && device !== 'available',
      });
    } finally {
      setSongBusy(false);
    }
  }

  async function confirmSong() {
    if (!songDraft || songBusy) return;
    const title = songDraft.title.trim();
    const artist = songDraft.artist.trim();
    const dedicatedTo = songDraft.dedicatedTo.trim();
    const message = songDraft.message.trim();
    if (!title && !artist && !dedicatedTo && !message) {
      publish({ title: copy.songNeed });
      return;
    }
    setSongBusy(true);
    setFailed(false);
    try {
      const outcome = await saveSong(
        toSavedSong(
          songHouseholdId(getSessionId()),
          1,
          {
            title: title || null,
            artist: artist || null,
            energy: null,
            ambiguous: title.length === 0,
            confidence: 0,
          },
          songDraft.source,
          { dedicated_to: dedicatedTo || null, dedication_message: message || null },
        ),
      );
      setSongDraft(null);
      setSongText('');
      publish({ title: outcome === 'queued' ? copy.songQueued : copy.songSaved });
    } catch (caught) {
      logGuestFailure(caught);
      setFailed(true);
    } finally {
      setSongBusy(false);
    }
  }

  function pushTurn(turn: ChatTurn, readyTitle: string) {
    setTurns((current) => [...current, turn]);
    publish({ title: readyTitle });
  }

  function sheetChipTurn(info: WeddingInfo, topic: Topic, questionText: string, uiLang: UiLang): ChatTurn {
    const answer = formatChipAnswer(info, topic, uiLang);
    return {
      question: questionText,
      topic,
      answer,
      route: 'sheet',
      unknown: answer.length === 0 || isUnknownAnswer(answer),
      unsure: false,
    };
  }

  async function answerChip(topic: Topic) {
    if (!sheet || pendingQuestion) return;
    const info = sheet;
    const uiLang = lang;
    const readyTitle = copy.ready;
    const questionText = copy.questions[topic];
    setFailed(false);
    setActiveTopic(topic);
    setPendingQuestion(questionText);
    const useSheet = () => {
      const turn = sheetChipTurn(info, topic, questionText, uiLang);
      pushTurn(turn, readyTitle);
      void logSheetDecision(turn.answer.length, uiLang);
    };
    try {
      const result = await requestAnswer(buildQaUserTurn({ question: questionText, lang: uiLang, sheet: info }), {
        feature: 'guest_question',
        system: buildQaSystemPrompt(info, uiLang),
        lang: uiLang,
      });
      const parsed = parseGuestModelAnswer(result.text);
      if (parsed.confidence !== null) {
        markLastPromptDetails({ confidence: parsed.confidence });
      }
      const answer = parsed.answer.trim();
      if (result.offline === true || (result.route === 'device' && deviceOutputNeedsTemplate(answer, uiLang))) {
        useSheet();
        return;
      }
      pushTurn(
        {
          question: questionText,
          topic,
          answer,
          route: result.route,
          unknown: answer.length === 0 || isUnknownAnswer(answer),
          unsure: showLowConfidenceLabel(parsed.confidence),
          offline: false,
        },
        readyTitle,
      );
    } catch {
      useSheet();
    } finally {
      setPendingQuestion(null);
    }
  }

  const ceremony = sheet ? ceremonyItem(sheet) : null;
  const showCloudBanner = !online ? false : device !== null && device !== 'available';

  return (
    <div className="guest">
      <div className="weave" />
      <header className="appbar">
        <div className="mono">{sheet ? partnerInitials(sheet) : '··'}</div>
        <LangToggle lang={lang} onChange={setLang} />
      </header>
      {sheetStatus === 'error' ? (
        <div className="g-main">
          <div className="banner banner-danger" role="alert">
            {copy.sheetError}
          </div>
        </div>
      ) : null}
      {sheet ? (
        <section className="g-hero">
          <div className="g-hero-art">
            <Izote />
          </div>
          <p className="eyebrow">{copy.eyebrow}</p>
          <h1 className="display g-names">
            {personName(sheet.couple.bride)} <i>&amp;</i> {personName(sheet.couple.groom)}
          </h1>
          <p className="date-spaced g-date">{dateLine(sheet.date, lang)}</p>
          <p>
            {ceremony ? formatClock(ceremony.time, lang) : null}
            {ceremony ? <br /> : null}
            {venueLine(sheet)}
          </p>
          <div className="row wrap gap-2 g-hero-actions">
            <a className="btn btn-secondary" href={calendarUrl(sheet, lang)} target="_blank" rel="noreferrer">
              <Icon name="cal" />
              {copy.calendar}
            </a>
            <a className="btn btn-secondary" href={mapsUrl(sheet)} target="_blank" rel="noreferrer">
              <Icon name="pin" />
              {copy.directions}
            </a>
          </div>
        </section>
      ) : null}
      <main id="contenido" className="g-main" aria-live="polite">
        {!online ? (
          <div className="banner banner-offline" role="status">
            <Icon name="wifioff" size={22} />
            <div>
              <b>{copy.offlineLead}</b> {copy.offlineRest}
            </div>
          </div>
        ) : showCloudBanner ? (
          <div className="banner banner-info" role="status">
            <Icon name="info" size={18} />
            <div>{copy.cloudBanner}</div>
          </div>
        ) : null}
        {turns.map((turn, index) => {
          const source = turn.topic ? copy.topics[turn.topic] : null;
          const coupleLink = sheet ? whatsAppUrl(sheet, turn.question) : null;
          return (
            <div className="stack gap-3" key={`${turn.question}-${index}`}>
              <div className="bubble-q">{turn.question}</div>
              {turn.unknown ? (
                <div className="bubble-a bubble-idk">
                  {turn.route !== 'sheet' && turn.unsure ? <p className="unsure-label">{copy.unsure}</p> : null}
                  <h2 className="display">{refusalPhrase(turn.answer) ?? UNKNOWN_ANSWER}</h2>
                  <p>{copy.idkBody}</p>
                  <div className="stack gap-2 idk-actions">
                    {coupleLink ? (
                      <a className="btn btn-primary btn-block" href={coupleLink} target="_blank" rel="noreferrer">
                        <Icon name="chat" />
                        {copy.askCouple}
                      </a>
                    ) : (
                      <button type="button" className="btn btn-primary btn-block" disabled>
                        <Icon name="chat" />
                        {copy.askCouple}
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-quiet btn-block"
                      onClick={() => {
                        setTurns((current) => current.filter((_, item) => item !== index));
                      }}
                    >
                      {copy.another}
                    </button>
                  </div>
                  <div className="foot">
                    {turn.offline ? <OfflineBadge lang={lang} /> : <RouteBadge route={turn.route} lang={lang} />}
                    <span className="sm muted">{copy.noSource}</span>
                  </div>
                </div>
              ) : (
                <div className="bubble-a">
                  {turn.route !== 'sheet' && turn.unsure ? <p className="unsure-label">{copy.unsure}</p> : null}
                  <p>{turn.answer}</p>
                  <div className="foot">
                    {turn.offline ? <OfflineBadge lang={lang} /> : <RouteBadge route={turn.route} lang={lang} />}
                    <span className="sm muted">
                      {source ? `${copy.source}: ${source}` : copy.noSource}
                    </span>
                  </div>
                </div>
              )}
            </div>
          );
        })}
        {pendingQuestion ? (
          <div className="stack gap-3">
            <div className="bubble-q">{pendingQuestion}</div>
            <div className="bubble-a" aria-busy="true">
              <div className="row gap-3">
                <span className="typing">
                  <b />
                  <b />
                  <b />
                </span>
                <span className="muted">{copy.searching}</span>
              </div>
            </div>
          </div>
        ) : null}
        {failed && online ? (
          <div className="banner banner-danger" role="alert">
            <div>
              <b>{(!online && device !== 'available' ? OFFLINE_NO_MODEL[lang] : GUEST_FAILURE[lang]).title}.</b>{' '}
              {(!online && device !== 'available' ? OFFLINE_NO_MODEL[lang] : GUEST_FAILURE[lang]).body}
            </div>
          </div>
        ) : null}
      </main>
      <section className="g-song card" aria-labelledby="song-request-title">
        <h2 id="song-request-title">
          <button
            type="button"
            className="g-song-toggle"
            aria-expanded={songOpen}
            aria-controls={SONG_PANEL_ID}
            onClick={() => setSongOpen((open) => (open && songDraftOpen ? true : !open))}
          >
            <span aria-hidden="true">♪</span>
            <span>{copy.songTitle}</span>
            <span className="g-song-chevron" aria-hidden="true">
              {songOpen ? '∧' : '∨'}
            </span>
          </button>
        </h2>
        <div id={SONG_PANEL_ID} hidden={!songOpen}>
        <p className="hint">{copy.songHint}</p>
        {songDraft ? (
          <form
            className="stack gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              void confirmSong();
            }}
          >
            <h3>{copy.songConfirm}</h3>
            {songDraft.parsed ? null : (
              <p className="hint" role="status">
                {copy.songEmpty}
              </p>
            )}
            {songDraft.offline ? (
              <OfflineBadge lang={lang} />
            ) : songDraft.route ? (
              <RouteBadge route={songDraft.route} lang={lang} />
            ) : null}
            {songDraft.fallbackReason === 'offline_no_threshold' ? (
              <p className="unsure-label">{copy.unsure}</p>
            ) : null}
            <label htmlFor="song-title">{copy.songTitleField}</label>
            <input
              id="song-title"
              className="input"
              maxLength={120}
              value={songDraft.title}
              disabled={songBusy}
              onChange={(event) => setSongDraft({ ...songDraft, title: event.target.value })}
            />
            <label htmlFor="song-artist">{copy.songArtistField}</label>
            <input
              id="song-artist"
              className="input"
              maxLength={120}
              value={songDraft.artist}
              disabled={songBusy}
              onChange={(event) => setSongDraft({ ...songDraft, artist: event.target.value })}
            />
            <label htmlFor="song-for">{copy.songFor}</label>
            <input
              id="song-for"
              className="input"
              maxLength={80}
              value={songDraft.dedicatedTo}
              disabled={songBusy}
              onChange={(event) => setSongDraft({ ...songDraft, dedicatedTo: event.target.value })}
            />
            <label htmlFor="song-message">{copy.songMessage}</label>
            <textarea
              id="song-message"
              className="input"
              maxLength={280}
              value={songDraft.message}
              disabled={songBusy}
              onChange={(event) => setSongDraft({ ...songDraft, message: event.target.value })}
            />
            <div className="g-song-actions">
              <button type="submit" className="btn btn-primary btn-block" disabled={songBusy}>
                {songBusy ? copy.songSaving : copy.songSave}
              </button>
              <button
                type="button"
                className="btn btn-quiet btn-block"
                disabled={songBusy}
                onClick={() => setSongDraft(null)}
              >
                {copy.songCancel}
              </button>
            </div>
          </form>
        ) : (
          <form className="stack gap-3" onSubmit={(event) => void readSongRequest(event)}>
            <label htmlFor="song-request">{copy.songLabel}</label>
            <textarea
              id="song-request"
              className="input"
              required
              maxLength={500}
              value={songText}
              placeholder={copy.songPlaceholder}
              disabled={songBusy}
              onChange={(event) => setSongText(event.target.value)}
            />
            <button type="submit" className="btn btn-primary btn-block" disabled={songBusy || songText.trim().length === 0}>
              {songBusy ? copy.songReading : copy.songSend}
            </button>
          </form>
        )}
        </div>
      </section>
      <section className="g-quick">
        <h2>{copy.quick}</h2>
        <div className="row wrap gap-2">
          {CHIP_TOPICS.map((topic) => (
            <button
              key={topic}
              type="button"
              className="chip"
              aria-pressed={activeTopic === topic}
              onClick={() => void answerChip(topic)}
            >
              <Icon name={TOPIC_ICON[topic]} size={18} />
              {copy.topics[topic]}
            </button>
          ))}
        </div>
      </section>
      <Form.Root className="g-composer" onSubmit={onSubmit}>
        <Form.Field name="question" className="field">
          <Form.Label className="sr-only">{copy.label}</Form.Label>
          <Form.Control asChild>
            <input
              className="input"
              required
              value={question}
              placeholder={copy.placeholder}
              disabled={pendingQuestion !== null || !sheet}
              onChange={(event) => setQuestion(event.target.value)}
            />
          </Form.Control>
          <Form.Message className="hint" match="valueMissing">
            {copy.emptyField}
          </Form.Message>
        </Form.Field>
        <Form.Submit asChild>
          <button className="btn btn-icon" aria-label={copy.send} disabled={pendingQuestion !== null || !sheet}>
            <Icon name="send" size={24} stroke={2.4} />
          </button>
        </Form.Submit>
      </Form.Root>
      <nav className="tabbar" aria-label={copy.askTab}>
        <button type="button" className="on">
          <Icon name="question" size={24} />
          {copy.askTab}
        </button>
        <button type="button" onClick={() => navigate('/rsvp')}>
          <Icon name="heart" size={24} />
          {copy.confirmTab}
        </button>
        <button type="button" onClick={() => publish({ title: copy.later })}>
          <Icon name="info" size={24} />
          {copy.detailsTab}
        </button>
      </nav>
    </div>
  );
}
