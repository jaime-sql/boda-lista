import { useEffect, useMemo, useState } from 'react';
import type { Feature } from '../../ai/types';
import { Icon } from '../../components/Icon';
import type { UiLang } from '../qa/sheetView';
import { EmptyState, ErrorState, LoadingSkeleton } from '../../components/ScreenState';
import { hasThreshold, thresholdsFor } from '../../config/confidence';
import { fetchAllLogs } from '../../firebase/logs';
import {
  CLOUD_REASONS,
  buildRollup,
  isRollup,
  type CloudReason,
  type Rollup,
  type RollupCell,
  type RollupWindow,
} from './rollup';
import '../../styles/analytics.css';

export const SNAPSHOT_URL = '/analytics/rollup.json';
export const FEW_DATA = 'Pocos datos aún';

const COPY = {
  es: {
    title: 'Cómo responde la IA',
    lede: 'Cada número sale del registro real de preguntas, sin valores de ejemplo.',
    loading: 'Calculando desde el registro…',
    errorTitle: 'No se pudo calcular el resumen',
    errorDetail: 'Entra con la cuenta de la boda e inténtalo de nuevo.',
    retry: 'Reintentar',
    emptyTitle: 'Aún no hay preguntas',
    emptyDetail: 'El resumen aparece cuando alguien usa la página de invitados.',
    liveFailLead: 'No se pudo leer el registro.',
    liveFailRest: 'Mostramos la última copia guardada.',
    period: 'Periodo',
    all: 'Todo',
    last24: 'Últimas 24 h',
    onPhone: 'Respondido en tu teléfono',
    ofAi: (n: number) => `de ${n} respuestas con IA`,
    ofSample: (n: number, min: number) => `${n} de ${min} respuestas`,
    saved: 'Llamadas a la nube ahorradas',
    savedHint: 'respondidas en el teléfono por decisión, no por falta de red',
    speed: 'Rapidez',
    byFeature: 'Por función',
    fromSheet: (n: number) => `Respondido desde la ficha: ${n}. No cuenta en los porcentajes.`,
    whyCloud: 'Por qué pasó a la nube',
    noCloud: 'Todavía ninguna respuesta fue a la nube.',
    few: FEW_DATA,
    fewCloud: (n: number) => `${FEW_DATA}: ${n} en la nube.`,
    fewPercent: `${FEW_DATA}: no se muestra porcentaje.`,
    noneInWindow: 'Sin respuestas con IA en este periodo.',
    phone: 'En tu teléfono',
    cloud: 'En la nube',
    offline: 'Sin conexión, sin umbral',
    noCutoff: 'Sin umbral aún',
    features: {
      guest_question: 'Preguntas de invitados',
      rsvp: 'Confirmaciones',
      song: 'Canciones',
    } satisfies Record<Feature, string>,
    reasons: {
      no_model: 'No había modelo en el teléfono',
      low_confidence: 'Confianza baja, bajo el umbral de cada función',
      long_input: 'El texto era muy largo',
      no_threshold: 'Aún sin umbral calibrado',
    } satisfies Record<CloudReason, string>,
    updated: 'Actualizado:',
    snapshot: 'Copia guardada del',
    zone: '(hora de El Salvador)',
    rows: 'registros',
    download: 'Descargar rollup.json',
    errors: 'Errores',
    bar: (feature: string, device: number, cloud: number, offline: number) =>
      `${feature}: ${device} en tu teléfono, ${cloud} en la nube, ${offline} sin conexión y sin umbral`,
  },
  en: {
    title: 'How the AI answers',
    lede: 'Every number comes from the real question log, with no sample values.',
    loading: 'Calculating from the log…',
    errorTitle: 'Could not calculate the summary',
    errorDetail: 'Sign in with the wedding account and try again.',
    retry: 'Try again',
    emptyTitle: 'No questions yet',
    emptyDetail: 'The summary appears when someone uses the guest page.',
    liveFailLead: 'Could not read the log.',
    liveFailRest: 'Showing the last saved copy.',
    period: 'Period',
    all: 'All',
    last24: 'Last 24 h',
    onPhone: 'Answered on your phone',
    ofAi: (n: number) => `of ${n} AI replies`,
    ofSample: (n: number, min: number) => `${n} of ${min} replies`,
    saved: 'Cloud calls saved',
    savedHint: 'answered on the phone by choice, not because the network was down',
    speed: 'Speed',
    byFeature: 'By feature',
    fromSheet: (n: number) => `Answered from the wedding info: ${n}. Not counted in the percentages.`,
    whyCloud: 'Why it went to the cloud',
    noCloud: 'No reply has gone to the cloud yet.',
    few: 'Not enough data yet',
    fewCloud: (n: number) => `Not enough data yet: ${n} in the cloud.`,
    fewPercent: 'Not enough data yet: no percentage is shown.',
    noneInWindow: 'No AI replies in this period.',
    phone: 'On your phone',
    cloud: 'In the cloud',
    offline: 'Offline, no cutoff',
    noCutoff: 'No cutoff yet',
    features: {
      guest_question: 'Guest questions',
      rsvp: 'RSVPs',
      song: 'Songs',
    } satisfies Record<Feature, string>,
    reasons: {
      no_model: 'No model on the phone',
      low_confidence: "Low confidence, under that feature's cutoff",
      long_input: 'The text was too long',
      no_threshold: 'No calibrated cutoff yet',
    } satisfies Record<CloudReason, string>,
    updated: 'Updated:',
    snapshot: 'Saved copy from',
    zone: '(El Salvador time)',
    rows: 'logs',
    download: 'Download rollup.json',
    errors: 'Errors',
    bar: (feature: string, device: number, cloud: number, offline: number) =>
      `${feature}: ${device} on your phone, ${cloud} in the cloud, ${offline} offline with no cutoff`,
  },
} as const;

type AnalyticsCopy = (typeof COPY)[UiLang];

const FEATURES: Feature[] = ['guest_question', 'rsvp', 'song'];

type WindowKey = 'all' | 'last_24h';
type Source = 'live' | 'snapshot';
type Status = 'loading' | 'ready' | 'empty' | 'error' | 'hidden';

export function formatPercent(value: number): string {
  return `${Math.round(value * 100)}\u00a0%`;
}

export function formatLatency(ms: number): string {
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}

export function formatErrorCount(view: RollupWindow, lang: UiLang = 'es'): string {
  const parts = (['es', 'en', 'unknown'] as const)
    .filter((key) => (view.by_lang[key].errors ?? 0) > 0)
    .map((key) => `${key} ${view.by_lang[key].errors}`);
  const byLang = parts.length > 0 ? ` · ${parts.join(' · ')}` : '';
  return `${COPY[lang].errors}: ${view.total.errors ?? 0}${byLang}`;
}

export function formatSvTime(iso: string, lang: UiLang = 'es'): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'es-SV', {
    timeZone: 'America/El_Salvador',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

async function loadSnapshot(): Promise<Rollup | null> {
  try {
    const response = await fetch(SNAPSHOT_URL, { headers: { accept: 'application/json' } });
    if (!response.ok) return null;
    const body: unknown = await response.json();
    return isRollup(body) ? body : null;
  } catch {
    return null;
  }
}

function downloadRollup(rollup: Rollup): void {
  const blob = new Blob([`${JSON.stringify(rollup, null, 2)}\n`], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'rollup.json';
  link.click();
  URL.revokeObjectURL(url);
}

type Props = {
  signedIn: boolean;
  online: boolean;
  reload: number;
  onRetry: () => void;
  lang?: UiLang;
};

export function AnalyticsPanel({ signedIn, online, reload, onRetry, lang = 'en' }: Props) {
  const copy = COPY[lang];
  const [rollup, setRollup] = useState<Rollup | null>(null);
  const [source, setSource] = useState<Source>('live');
  const [status, setStatus] = useState<Status>('loading');
  const [liveFailed, setLiveFailed] = useState(false);
  const [windowKey, setWindowKey] = useState<WindowKey>('all');

  useEffect(() => {
    let alive = true;
    setStatus('loading');
    setLiveFailed(false);

    async function run() {
      let failed = false;
      if (signedIn && online) {
        try {
          const logs = await fetchAllLogs();
          if (!alive) return;
          setRollup(buildRollup(logs));
          setSource('live');
          setStatus(logs.length === 0 ? 'empty' : 'ready');
          return;
        } catch {
          failed = true;
        }
      }
      const snapshot = await loadSnapshot();
      if (!alive) return;
      if (snapshot) {
        setRollup(snapshot);
        setSource('snapshot');
        setLiveFailed(failed);
        setStatus(snapshot.row_count === 0 ? 'empty' : 'ready');
        return;
      }
      setRollup(null);
      if (failed) setStatus('error');
      else setStatus('hidden');
    }

    void run();
    return () => {
      alive = false;
    };
  }, [signedIn, online, reload]);

  const view = rollup?.windows[windowKey];
  const minSample = rollup?.min_sample ?? 0;

  const cloudTotal = view?.total.cloud_count ?? 0;
  const reasons = useMemo(
    () => (view ? CLOUD_REASONS.filter((reason) => view.total.fallback_reasons[reason] > 0) : []),
    [view],
  );

  if (status === 'hidden') return null;

  return (
    <section className="stack gap-3 no-print" aria-labelledby="ai-title">
      <div className="an-title-row">
        <Icon name="phone" size={22} />
        <h2 id="ai-title" className="section-title">
          {copy.title}
        </h2>
      </div>
      <p className="muted sm">{copy.lede}</p>

      {status === 'loading' ? <LoadingSkeleton label={copy.loading} /> : null}
      {status === 'error' ? (
        <ErrorState title={copy.errorTitle} detail={copy.errorDetail} retryLabel={copy.retry} onRetry={onRetry} />
      ) : null}
      {status === 'empty' ? <EmptyState title={copy.emptyTitle} detail={copy.emptyDetail} /> : null}
      {liveFailed && status === 'ready' ? (
        <div className="banner banner-offline" role="status">
          <div>
            <b>{copy.liveFailLead}</b> {copy.liveFailRest}
          </div>
        </div>
      ) : null}

      {status === 'ready' && rollup && view ? (
        <div className="stack gap-3">
          <div className="row gap-2 an-window" role="group" aria-label={copy.period}>
            <button
              type="button"
              className="chip"
              aria-pressed={windowKey === 'all'}
              onClick={() => setWindowKey('all')}
            >
              {copy.all}
            </button>
            <button
              type="button"
              className="chip"
              aria-pressed={windowKey === 'last_24h'}
              onClick={() => setWindowKey('last_24h')}
            >
              {copy.last24}
            </button>
          </div>

          <div className="an-tiles">
            <div className="card pad an-tile">
              <p className="muted sm">{copy.onPhone}</p>
              {view.total.device_share === null ? (
                <>
                  <p className="an-value an-value-small">{copy.few}</p>
                  <p className="muted sm">{copy.ofSample(view.total.n, minSample)}</p>
                </>
              ) : (
                <>
                  <p className="an-value">{formatPercent(view.total.device_share)}</p>
                  <p className="muted sm">{copy.ofAi(view.total.n)}</p>
                </>
              )}
            </div>
            <div className="card pad an-tile">
              <p className="muted sm">{copy.saved}</p>
              <p className="an-value">{view.total.cloud_calls_saved}</p>
              <p className="muted sm">{copy.savedHint}</p>
            </div>
            <div className="card pad an-tile">
              <p className="muted sm">{copy.speed}</p>
              <LatencyLine cell={view.total} copy={copy} />
            </div>
          </div>
          <p className="muted sm">{formatErrorCount(view, lang)}</p>

          <div className="card pad stack gap-3">
            <h3 className="an-subtitle">{copy.byFeature}</h3>
            {FEATURES.map((feature) => (
              <FeatureBar key={feature} feature={feature} cell={view.by_feature[feature]} copy={copy} />
            ))}
            <p className="muted sm">{copy.fromSheet(view.total.sheet_answers)}</p>
          </div>

          <div className="card pad stack gap-2">
            <h3 className="an-subtitle">{copy.whyCloud}</h3>
            {cloudTotal === 0 ? (
              <p className="muted">{copy.noCloud}</p>
            ) : view.total.cloud_count < minSample ? (
              <p className="muted">{copy.fewCloud(cloudTotal)}</p>
            ) : (
              <ul className="an-reasons">
                {reasons.map((reason) => (
                  <li key={reason}>
                    <span>{copy.reasons[reason]}</span>
                    <b>
                      {view.total.fallback_reasons[reason]} · {formatPercent(view.total.fallback_reasons[reason] / cloudTotal)}
                    </b>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <p className="muted sm an-footer">
            {source === 'snapshot' ? copy.snapshot : copy.updated} {formatSvTime(rollup.generated_at, lang)} {copy.zone} ·{' '}
            {rollup.row_count} {copy.rows}
          </p>
          {source === 'live' ? (
            <button type="button" className="btn btn-secondary" onClick={() => downloadRollup(rollup)}>
              <Icon name="download" size={20} />
              {copy.download}
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function LatencyLine({ cell, copy }: { cell: RollupCell; copy: AnalyticsCopy }) {
  const { device, cloud } = cell.latency_ms;
  if (device.p50 === null && cloud.p50 === null) {
    return <p className="an-value an-value-small">{copy.few}</p>;
  }
  return (
    <dl className="an-speed">
      <div>
        <dt>{copy.phone}</dt>
        <dd>{device.p50 === null ? copy.few : formatLatency(device.p50)}</dd>
      </div>
      <div>
        <dt>{copy.cloud}</dt>
        <dd>{cloud.p50 === null ? copy.few : formatLatency(cloud.p50)}</dd>
      </div>
    </dl>
  );
}

function FeatureBar({ feature, cell, copy }: { feature: Feature; cell: RollupCell; copy: AnalyticsCopy }) {
  const total = cell.device_count + cell.cloud_count + cell.offline_no_threshold;
  const noThreshold = !hasThreshold(thresholdsFor(feature));
  const label = copy.features[feature];
  const pct = (count: number) => `${(count / total) * 100}%`;
  return (
    <div className="stack gap-1">
      <div className="an-feature-head">
        <b>{label}</b>
        {noThreshold ? <span className="badge badge-pending">{copy.noCutoff}</span> : null}
      </div>
      {total === 0 ? (
        <p className="muted sm">{copy.noneInWindow}</p>
      ) : (
        <>
          <div
            className="an-bar"
            role="img"
            aria-label={copy.bar(label, cell.device_count, cell.cloud_count, cell.offline_no_threshold)}
          >
            {cell.device_count > 0 ? <span className="an-seg an-seg-device" style={{ width: pct(cell.device_count) }} /> : null}
            {cell.cloud_count > 0 ? <span className="an-seg an-seg-cloud" style={{ width: pct(cell.cloud_count) }} /> : null}
            {cell.offline_no_threshold > 0 ? (
              <span className="an-seg an-seg-offline" style={{ width: pct(cell.offline_no_threshold) }} />
            ) : null}
          </div>
          <ul className="an-legend">
            <li>
              <span className="badge badge-device">{copy.phone}</span> {cell.device_count}
              {cell.device_share === null ? null : ` · ${formatPercent(cell.device_share)}`}
            </li>
            <li>
              <span className="badge badge-cloud">{copy.cloud}</span> {cell.cloud_count}
            </li>
            {cell.offline_no_threshold > 0 ? (
              <li>
                <span className="badge badge-offline">{copy.offline}</span> {cell.offline_no_threshold}
              </li>
            ) : null}
          </ul>
          {cell.device_share === null ? <p className="muted sm">{copy.fewPercent}</p> : null}
        </>
      )}
    </div>
  );
}
