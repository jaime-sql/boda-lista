import { useEffect, useMemo, useState } from 'react';
import { GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { deviceProbeOptions, probeDeviceModel, type DeviceAvailability } from '../ai/device';
import type { PromptLog } from '../ai/types';
import { Icon } from '../components/Icon';
import { InfoDialog } from '../components/InfoDialog';
import { LangToggle } from '../components/LangToggle';
import { RouteBadge } from '../components/RouteBadge';
import { EmptyState, ErrorState, LoadingSkeleton, OfflineState } from '../components/ScreenState';
import { useToast } from '../components/ToastProvider';
import { getFirebaseProblem, initFirebase } from '../firebase/client';
import { AnalyticsPanel } from '../features/analytics/AnalyticsPanel';
import { fetchRecentLogs } from '../firebase/logs';
import {
  buildDjPlaylist,
  downloadPlaylistCsv,
  ENERGY_LEVEL,
  energyBucket,
  onlyDedications,
} from '../features/song/playlist';
import { fetchSongs, type SavedSong } from '../features/song/save';
import { dietLabel, downloadDietCsv, summarizeDiet } from '../features/rsvp/diet';
import { fetchRsvps, type SavedRsvp } from '../features/rsvp/save';
import { useUiLang } from '../lib/uiLang';
import { useOnline } from '../lib/useOnline';
import '../styles/admin.css';

const EQ_HEIGHTS = ['dj-eq-1', 'dj-eq-2', 'dj-eq-3', 'dj-eq-4', 'dj-eq-5'] as const;

const COPY = {
  es: {
    title: 'Diagnóstico',
    lede: 'La página de invitados no pide cuenta. Aquí se revisa el modelo y los registros.',
    savedTrigger: 'Qué se guarda',
    savedTitle: 'Qué se guarda',
    savedBody:
      'Hora, función, ruta, motivo, latencia, tamaños, modelo, confianza y un id de sesión. Nunca el texto de la pregunta ni de la respuesta, ni nombres de invitados.',
    close: 'Cerrar',
    offlineLead: 'Sin conexión.',
    offlineDetail: 'Sin red no se pueden leer los registros. El estado del modelo en el teléfono sí se puede ver.',
    deviceTitle: 'Modelo en el dispositivo',
    deviceLoading: 'Revisando el modelo en el dispositivo…',
    deviceErrorTitle: 'No se pudo revisar el modelo',
    deviceErrorDetail: 'Este navegador no respondió al consultar Gemini Nano.',
    retry: 'Reintentar',
    device: {
      available: 'Disponible',
      downloadable: 'Se puede descargar',
      downloading: 'Descargando',
      unavailable: 'No disponible',
      unsupported: 'Este navegador no incluye el modelo',
    },
    authTitle: 'Cuenta de organización',
    authLoading: 'Revisando la sesión…',
    configTitle: 'Falta configuración',
    configDetail: 'Revisa las variables de Firebase y App Check antes de entrar.',
    authErrorTitle: 'No se pudo entrar',
    authErrorDetail: 'Google no completó el acceso. La página de invitados sigue disponible sin cuenta.',
    reservedTitle: 'Los registros están reservados',
    reservedDetail: 'Entra con Google para ver los últimos 20. Quien invita no necesita cuenta.',
    signIn: 'Entrar con Google',
    signOut: 'Salir',
    refresh: 'Actualizar',
    signedInTitle: 'Sesión iniciada',
    signedInBody: 'Ya puedes ver los registros.',
    signInFailTitle: 'No se pudo entrar',
    signInFailBody: 'Inténtalo de nuevo.',
    djTitle: 'Lista para el DJ',
    songsLoading: 'Cargando canciones…',
    songsErrorTitle: 'No se pudieron leer las canciones',
    songsErrorDetail: 'Entra con la cuenta de la boda e inténtalo de nuevo.',
    songsEmptyTitle: 'Todavía no hay canciones',
    songsEmptyDetail: 'Aparecen cuando alguien pide canciones en su confirmación.',
    unique: (n: number) => (n === 1 ? '1 canción única' : `${n} canciones únicas`),
    requests: (n: number) => (n === 1 ? '1 pedido' : `${n} pedidos`),
    of: 'de',
    toReview: (n: number) => `${n} por revisar`,
    slowEnd: 'Lentas',
    danceEnd: 'Para bailar',
    groups: {
      slow: 'Lentas · para la cena',
      medium: 'Para calentar',
      dance: 'Para bailar',
      none: 'Sin ritmo definido',
    },
    artistUnknown: 'Artista sin confirmar',
    energy: (level: number) => `Energía ${level} de 5`,
    reviewHeading: 'Por revisar',
    noTitle: 'Sin título claro',
    review: 'Revisar',
    filter: 'Dedicatorias',
    filterEmpty: 'Ninguna canción tiene dedicatoria.',
    forPerson: (name: string) => `Para ${name}`,
    readAloud: 'Para leer:',
    download: 'Descargar CSV',
    print: 'Imprimir',
    downloadedTitle: 'Lista descargada',
    downloadedBody: 'Archivo CSV listo para el DJ.',
    dietTitle: 'Alimentación',
    dietLoading: 'Cargando confirmaciones…',
    dietErrorTitle: 'No se pudieron leer las confirmaciones',
    dietErrorDetail: 'Entra con la cuenta de la boda e inténtalo de nuevo.',
    dietEmptyTitle: 'Todavía no hay restricciones',
    dietEmptyDetail: 'Aparecen cuando una confirmación trae alergias o alimentación.',
    dietHouseholds: (n: number) => (n === 1 ? '1 hogar' : `${n} hogares`),
    dietDownload: 'Descargar CSV de alimentación',
    dietDownloadedTitle: 'Lista de alimentación descargada',
    dietDownloadedBody: 'Archivo CSV listo para la cocina.',
    dietAttending: { yes: 'Sí', maybe: 'Tal vez', no: 'No' },
    logsTitle: 'Últimos registros',
    logsLoading: 'Cargando registros…',
    logsErrorTitle: 'No se pudieron leer los registros',
    logsErrorDetail: 'Entra con la cuenta de la boda e inténtalo de nuevo.',
    logsEmptyTitle: 'Todavía no hay registros',
    logsEmptyDetail: 'Aparecen cuando alguien hace una pregunta.',
  },
  en: {
    title: 'Diagnostics',
    lede: 'The guest page does not ask for an account. This page reviews the model and the logs.',
    savedTrigger: 'What is saved',
    savedTitle: 'What is saved',
    savedBody:
      'Time, feature, route, reason, latency, sizes, model, confidence, and a session id. Never the question text, the answer text, or guest names.',
    close: 'Close',
    offlineLead: 'Offline.',
    offlineDetail: 'Without a network the logs cannot be read. The on-phone model status can still be seen.',
    deviceTitle: 'On-device model',
    deviceLoading: 'Checking the on-device model…',
    deviceErrorTitle: 'Could not check the model',
    deviceErrorDetail: 'This browser did not answer the Gemini Nano check.',
    retry: 'Try again',
    device: {
      available: 'Available',
      downloadable: 'Can be downloaded',
      downloading: 'Downloading',
      unavailable: 'Unavailable',
      unsupported: 'This browser does not include the model',
    },
    authTitle: 'Organizer account',
    authLoading: 'Checking the session…',
    configTitle: 'Configuration missing',
    configDetail: 'Check the Firebase and App Check settings before signing in.',
    authErrorTitle: 'Could not sign in',
    authErrorDetail: 'Google did not finish signing in. The guest page still works without an account.',
    reservedTitle: 'The logs are reserved',
    reservedDetail: 'Sign in with Google to see the latest 20. Guests do not need an account.',
    signIn: 'Sign in with Google',
    signOut: 'Sign out',
    refresh: 'Refresh',
    signedInTitle: 'Signed in',
    signedInBody: 'You can see the logs now.',
    signInFailTitle: 'Could not sign in',
    signInFailBody: 'Try again.',
    djTitle: 'DJ playlist',
    songsLoading: 'Loading songs…',
    songsErrorTitle: 'Could not read the songs',
    songsErrorDetail: 'Sign in with the wedding account and try again.',
    songsEmptyTitle: 'No songs yet',
    songsEmptyDetail: 'They show up when someone requests songs in their RSVP.',
    unique: (n: number) => (n === 1 ? '1 unique song' : `${n} unique songs`),
    requests: (n: number) => (n === 1 ? '1 request' : `${n} requests`),
    of: 'from',
    toReview: (n: number) => `${n} to review`,
    slowEnd: 'Slow',
    danceEnd: 'For dancing',
    groups: {
      slow: 'Slow · for dinner',
      medium: 'Warm-up',
      dance: 'For dancing',
      none: 'No set tempo',
    },
    artistUnknown: 'Artist not confirmed',
    energy: (level: number) => `Energy ${level} of 5`,
    reviewHeading: 'To review',
    noTitle: 'No clear title',
    review: 'Review',
    filter: 'Dedications',
    filterEmpty: 'No song has a dedication.',
    forPerson: (name: string) => `For ${name}`,
    readAloud: 'Read aloud:',
    download: 'Download CSV',
    print: 'Print',
    downloadedTitle: 'Playlist downloaded',
    downloadedBody: 'CSV file ready for the DJ.',
    dietTitle: 'Dietary needs',
    dietLoading: 'Loading RSVPs…',
    dietErrorTitle: 'Could not read the RSVPs',
    dietErrorDetail: 'Sign in with the wedding account and try again.',
    dietEmptyTitle: 'No dietary notes yet',
    dietEmptyDetail: 'They show up when an RSVP includes an allergy or a diet.',
    dietHouseholds: (n: number) => (n === 1 ? '1 household' : `${n} households`),
    dietDownload: 'Download dietary CSV',
    dietDownloadedTitle: 'Dietary list downloaded',
    dietDownloadedBody: 'CSV file ready for the kitchen.',
    dietAttending: { yes: 'Yes', maybe: 'Maybe', no: 'No' },
    logsTitle: 'Latest logs',
    logsLoading: 'Loading logs…',
    logsErrorTitle: 'Could not read the logs',
    logsErrorDetail: 'Sign in with the wedding account and try again.',
    logsEmptyTitle: 'No logs yet',
    logsEmptyDetail: 'They show up when someone asks a question.',
  },
} as const;

export function AdminPage() {
  const online = useOnline();
  const publish = useToast();
  const [device, setDevice] = useState<DeviceAvailability | 'loading' | 'error'>('loading');
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState(false);
  const [logs, setLogs] = useState<PromptLog[]>([]);
  const [logsStatus, setLogsStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [songs, setSongs] = useState<SavedSong[]>([]);
  const [songsStatus, setSongsStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [rsvps, setRsvps] = useState<SavedRsvp[]>([]);
  const [rsvpStatus, setRsvpStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [reload, setReload] = useState(0);
  const [dedicationsOnly, setDedicationsOnly] = useState(false);
  const [lang, setLang] = useUiLang();
  const copy = COPY[lang];
  const problem = getFirebaseProblem();

  useEffect(() => {
    let alive = true;
    setDevice('loading');
    probeDeviceModel(deviceProbeOptions(lang))
      .then((status) => {
        if (alive) setDevice(status);
      })
      .catch(() => {
        if (alive) setDevice('error');
      });
    return () => {
      alive = false;
    };
  }, [reload, lang]);

  useEffect(() => {
    const services = initFirebase();
    if (!services) {
      setAuthReady(true);
      return;
    }
    return onAuthStateChanged(services.auth, (next) => {
      setUser(next);
      setAuthReady(true);
    });
  }, []);

  useEffect(() => {
    if (!user || !online) return;
    let alive = true;
    setLogsStatus('loading');
    fetchRecentLogs()
      .then((rows) => {
        if (!alive) return;
        setLogs(rows);
        setLogsStatus('ready');
      })
      .catch(() => {
        if (!alive) return;
        setLogsStatus('error');
      });
    return () => {
      alive = false;
    };
  }, [user, online, reload]);

  useEffect(() => {
    if (!user || !online) return;
    let alive = true;
    setSongsStatus('loading');
    fetchSongs()
      .then((rows) => {
        if (!alive) return;
        setSongs(rows);
        setSongsStatus('ready');
      })
      .catch(() => {
        if (!alive) return;
        setSongsStatus('error');
      });
    return () => {
      alive = false;
    };
  }, [user, online, reload]);

  useEffect(() => {
    if (!user || !online) return;
    let alive = true;
    setRsvpStatus('loading');
    fetchRsvps()
      .then((rows) => {
        if (!alive) return;
        setRsvps(rows);
        setRsvpStatus('ready');
      })
      .catch(() => {
        if (!alive) return;
        setRsvpStatus('error');
      });
    return () => {
      alive = false;
    };
  }, [user, online, reload]);

  const playlist = useMemo(() => buildDjPlaylist(songs), [songs]);
  const dietGroups = useMemo(() => summarizeDiet(rsvps), [rsvps]);
  const view = useMemo(
    () => (dedicationsOnly ? onlyDedications(playlist) : playlist),
    [dedicationsOnly, playlist],
  );

  async function signIn() {
    setAuthError(false);
    try {
      const services = initFirebase();
      if (!services) {
        setAuthError(true);
        return;
      }
      await signInWithPopup(services.auth, new GoogleAuthProvider());
      publish({ title: copy.signedInTitle, description: copy.signedInBody });
    } catch {
      setAuthError(true);
      publish({ title: copy.signInFailTitle, description: copy.signInFailBody });
    }
  }

  async function signOutUser() {
    const services = initFirebase();
    if (!services) return;
    await signOut(services.auth);
  }

  function handleDownloadCsv() {
    downloadPlaylistCsv(playlist);
    publish({ title: copy.downloadedTitle, description: copy.downloadedBody });
  }

  function handleDownloadDiet() {
    downloadDietCsv(dietGroups, lang);
    publish({ title: copy.dietDownloadedTitle, description: copy.dietDownloadedBody });
  }

  let trackCounter = 0;

  return (
    <div className="page-narrow">
      <div className="weave no-print" />
      <div className="admin-head no-print">
        <h1 className="page-title">{copy.title}</h1>
        <LangToggle lang={lang} onChange={setLang} />
      </div>
      <p className="muted no-print">{copy.lede}</p>
      <div className="no-print">
        <InfoDialog trigger={copy.savedTrigger} title={copy.savedTitle} closeLabel={copy.close}>
          <p>{copy.savedBody}</p>
        </InfoDialog>
      </div>
      {!online ? (
        <div className="no-print">
          <OfflineState lead={copy.offlineLead} detail={copy.offlineDetail} />
        </div>
      ) : null}
      <section className="stack gap-3 no-print" aria-labelledby="device-title">
        <h2 id="device-title" className="section-title">
          {copy.deviceTitle}
        </h2>
        {device === 'loading' ? <LoadingSkeleton label={copy.deviceLoading} /> : null}
        {device === 'error' ? (
          <ErrorState
            title={copy.deviceErrorTitle}
            detail={copy.deviceErrorDetail}
            retryLabel={copy.retry}
            onRetry={() => setReload((value) => value + 1)}
          />
        ) : null}
        {device !== 'loading' && device !== 'error' ? (
          <p>
            {copy.device[device]}
          </p>
        ) : null}
      </section>
      <section className="stack gap-3 no-print" aria-labelledby="auth-title">
        <h2 id="auth-title" className="section-title">
          {copy.authTitle}
        </h2>
        {!authReady ? <LoadingSkeleton label={copy.authLoading} /> : null}
        {authReady && problem ? (
          <ErrorState
            title={copy.configTitle}
            detail={copy.configDetail}
            retryLabel={copy.retry}
            onRetry={() => window.location.reload()}
          />
        ) : null}
        {authError ? (
          <ErrorState
            title={copy.authErrorTitle}
            detail={copy.authErrorDetail}
            retryLabel={copy.retry}
            onRetry={() => void signIn()}
          />
        ) : null}
        {authReady && !problem && !user ? (
          <EmptyState title={copy.reservedTitle} detail={copy.reservedDetail} />
        ) : null}
        {authReady && !user ? (
          <button type="button" className="btn btn-primary" onClick={() => void signIn()}>
            {copy.signIn}
          </button>
        ) : null}
        {user ? (
          <div className="row gap-2">
            <button type="button" className="btn btn-secondary" onClick={() => void signOutUser()}>
              {copy.signOut}
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => setReload((value) => value + 1)}>
              {copy.refresh}
            </button>
          </div>
        ) : null}
      </section>

      {authReady ? (
        <AnalyticsPanel
          signedIn={Boolean(user)}
          online={online}
          reload={reload}
          lang={lang}
          onRetry={() => setReload((value) => value + 1)}
        />
      ) : null}

      {user ? (
        <section className="stack gap-3 dj-section" aria-labelledby="songs-title">
          <div className="dj-title-row">
            <Icon name="music" size={22} />
            <h2 id="songs-title" className="section-title">
              {copy.djTitle}
            </h2>
          </div>
          {online && songsStatus === 'loading' ? <LoadingSkeleton label={copy.songsLoading} /> : null}
          {online && songsStatus === 'error' ? (
            <ErrorState
              title={copy.songsErrorTitle}
              detail={copy.songsErrorDetail}
              retryLabel={copy.retry}
              onRetry={() => setReload((value) => value + 1)}
            />
          ) : null}
          {songsStatus === 'ready' && songs.length === 0 ? (
            <EmptyState title={copy.songsEmptyTitle} detail={copy.songsEmptyDetail} />
          ) : null}
          {songsStatus === 'ready' && songs.length > 0 ? (
            <div className="card">
              <div className="dj-head">
                <p className="muted sm">
                  {copy.unique(view.uniqueCount)} {copy.of} {copy.requests(view.totalRequests)}
                  {view.ambiguous.length > 0 ? ` · ${copy.toReview(view.ambiguous.length)}` : ''}
                </p>
                <button
                  type="button"
                  className={`chip no-print${dedicationsOnly ? ' on' : ''}`}
                  aria-pressed={dedicationsOnly}
                  onClick={() => setDedicationsOnly((current) => !current)}
                >
                  {copy.filter}
                </button>
              </div>
              {view.tracks.length > 0 ? (
                <div className="dj-arrow">
                  <span>{copy.slowEnd}</span>
                  <span aria-hidden="true">→</span>
                  <span>{copy.danceEnd}</span>
                </div>
              ) : null}
              {view.groups.map((group) => {
                const level = ENERGY_LEVEL[group.bucket];
                return (
                  <div key={group.bucket}>
                    <h3 className="dj-group-title">{copy.groups[group.bucket]}</h3>
                    <ol className="dj-playlist">
                      {group.tracks.map((track) => {
                        trackCounter += 1;
                        const num = String(trackCounter).padStart(2, '0');
                        const trackLevel = ENERGY_LEVEL[energyBucket(track.energy)];
                        return (
                          <li key={track.key} className="dj-trk">
                            <span className="dj-tn">{num}</span>
                            <span className="dj-tt">
                              <b>{track.title}</b>
                              <span className="muted sm">{track.artist ?? copy.artistUnknown}</span>
                              {track.dedications.map((item, index) => (
                                <span key={`${item.dedicatedTo ?? ''}-${item.message ?? ''}-${index}`} className="dj-dedication">
                                  {item.dedicatedTo ? <span>{copy.forPerson(item.dedicatedTo)}</span> : null}
                                  {item.message ? (
                                    <span>
                                      <span className="muted">{copy.readAloud}</span> {item.message}
                                    </span>
                                  ) : null}
                                </span>
                              ))}
                            </span>
                            <span className="dj-eq" role="img" aria-label={copy.energy(level)}>
                              {EQ_HEIGHTS.map((heightClass, index) => (
                                <b
                                  key={heightClass}
                                  className={`${heightClass}${index + 1 <= trackLevel ? ' on' : ''}`}
                                />
                              ))}
                            </span>
                            <span className="dj-req">×{track.requests}</span>
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                );
              })}
              {dedicationsOnly && view.tracks.length === 0 && view.ambiguous.length === 0 ? (
                <p className="hint dj-empty-filter">{copy.filterEmpty}</p>
              ) : null}
              {view.ambiguous.length > 0 ? (
                <div>
                  <h3 className="dj-group-title amb">{copy.reviewHeading}</h3>
                  <ul className="dj-playlist">
                    {view.ambiguous.map((song, index) => (
                      <li key={`${song.household_id}-${song.slot}-${song.ts}-${index}`} className="dj-trk amb">
                        <Icon name="flag" size={18} />
                        <span className="dj-tt">
                          <b>“{song.raw_text}”</b>
                          <span className="sm">
                            {song.artist ? `${song.artist} · ` : ''}
                            {copy.noTitle} · {song.household_id}
                          </span>
                          {song.dedicated_to || song.dedication_message ? (
                            <span className="dj-dedication">
                              {song.dedicated_to ? <span>{copy.forPerson(song.dedicated_to)}</span> : null}
                              {song.dedication_message ? (
                                <span>
                                  <span className="muted">{copy.readAloud}</span> {song.dedication_message}
                                </span>
                              ) : null}
                            </span>
                          ) : null}
                        </span>
                        <span className="badge badge-review">{copy.review}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <div className="dj-actions no-print">
                <button type="button" className="btn btn-primary" onClick={handleDownloadCsv}>
                  <Icon name="download" size={20} />
                  {copy.download}
                </button>
                <button type="button" className="btn btn-secondary" onClick={() => window.print()}>
                  <Icon name="printer" size={20} />
                  {copy.print}
                </button>
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      {user ? (
        <section className="stack gap-3 diet-section" aria-labelledby="diet-title">
          <h2 id="diet-title" className="section-title">
            {copy.dietTitle}
          </h2>
          {online && rsvpStatus === 'loading' ? <LoadingSkeleton label={copy.dietLoading} /> : null}
          {online && rsvpStatus === 'error' ? (
            <ErrorState
              title={copy.dietErrorTitle}
              detail={copy.dietErrorDetail}
              retryLabel={copy.retry}
              onRetry={() => setReload((value) => value + 1)}
            />
          ) : null}
          {rsvpStatus === 'ready' && dietGroups.length === 0 ? (
            <EmptyState title={copy.dietEmptyTitle} detail={copy.dietEmptyDetail} />
          ) : null}
          {rsvpStatus === 'ready' && dietGroups.length > 0 ? (
            <div className="card">
              <ol className="dj-playlist">
                {dietGroups.map((group) => (
                  <li key={group.tag} className="dj-trk">
                    <span className="dj-tt">
                      <b>{dietLabel(group.tag, lang)}</b>
                      <span className="muted sm">{copy.dietHouseholds(group.count)}</span>
                      <span className="sm">
                        {group.households
                          .map((home) => `${home.household_id} · ${copy.dietAttending[home.attending]}`)
                          .join(', ')}
                      </span>
                    </span>
                    <span className="dj-req">{group.count}</span>
                  </li>
                ))}
              </ol>
              <div className="dj-actions no-print">
                <button type="button" className="btn btn-primary" onClick={handleDownloadDiet}>
                  <Icon name="download" size={20} />
                  {copy.dietDownload}
                </button>
                {songs.length === 0 ? (
                  <button type="button" className="btn btn-secondary" onClick={() => window.print()}>
                    <Icon name="printer" size={20} />
                    {copy.print}
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      {user ? (
        <section className="stack gap-3 no-print" aria-labelledby="logs-title">
          <h2 id="logs-title" className="section-title">
            {copy.logsTitle}
          </h2>
          {online && logsStatus === 'loading' ? <LoadingSkeleton label={copy.logsLoading} /> : null}
          {online && logsStatus === 'error' ? (
            <ErrorState
              title={copy.logsErrorTitle}
              detail={copy.logsErrorDetail}
              retryLabel={copy.retry}
              onRetry={() => setReload((value) => value + 1)}
            />
          ) : null}
          {logsStatus === 'ready' && logs.length === 0 ? (
            <EmptyState title={copy.logsEmptyTitle} detail={copy.logsEmptyDetail} />
          ) : null}
          {logsStatus === 'ready' && logs.length > 0 ? (
            <ol className="stack gap-3">
              {logs.map((log, index) => (
                <li key={`${log.ts}-${log.session_id}-${index}`} className="card pad stack gap-2">
                  <RouteBadge route={log.route} lang={lang} />
                  <dl className="kv">
                    <dt>ts</dt>
                    <dd>{log.ts}</dd>
                    <dt>feature</dt>
                    <dd>{log.feature}</dd>
                    <dt>route</dt>
                    <dd>{log.route}</dd>
                    <dt>fallback_reason</dt>
                    <dd>{log.fallback_reason === null ? 'null' : log.fallback_reason}</dd>
                    <dt>latency_ms</dt>
                    <dd>{log.latency_ms}</dd>
                    <dt>input_chars</dt>
                    <dd>{log.input_chars}</dd>
                    <dt>output_chars</dt>
                    <dd>{log.output_chars}</dd>
                    <dt>model</dt>
                    <dd>{log.model === null ? 'null' : log.model}</dd>
                    {log.lang ? (
                      <>
                        <dt>lang</dt>
                        <dd>{log.lang}</dd>
                      </>
                    ) : null}
                    <dt>confidence</dt>
                    <dd>{log.confidence === null ? 'null' : log.confidence}</dd>
                    <dt>session_id</dt>
                    <dd>{log.session_id}</dd>
                  </dl>
                </li>
              ))}
            </ol>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
