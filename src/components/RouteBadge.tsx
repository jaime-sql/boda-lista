import type { Route } from '../ai/types';
import { Icon, type IconName } from './Icon';

const COPY = {
  es: {
    device: { label: 'En tu teléfono', icon: 'phone' as const, badge: 'badge-device' },
    cloud: { label: 'En la nube', icon: 'cloud' as const, badge: 'badge-cloud' },
  },
  en: {
    device: { label: 'On your phone', icon: 'phone' as const, badge: 'badge-device' },
    cloud: { label: 'In the cloud', icon: 'cloud' as const, badge: 'badge-cloud' },
  },
} satisfies Record<'es' | 'en', Record<Exclude<Route, 'sheet'>, { label: string; icon: IconName; badge: string }>>;

const SHEET_LABEL = {
  es: 'De la ficha de la boda',
  en: 'From the wedding info',
} as const;

const OFFLINE_LABEL = {
  es: 'Sin conexión',
  en: 'Offline',
} as const;

type RouteBadgeProps = {
  route: Route;
  lang?: 'es' | 'en';
};

export function OfflineBadge({ lang = 'es' }: { lang?: 'es' | 'en' }) {
  return (
    <span className="badge badge-offline" role="status">
      <Icon name="wifioff" size={18} />
      {OFFLINE_LABEL[lang]}
    </span>
  );
}

export function RouteBadge({ route, lang = 'es' }: RouteBadgeProps) {
  const copy =
    route === 'sheet'
      ? { label: SHEET_LABEL[lang], icon: 'info' as const, badge: 'badge-sheet' }
      : COPY[lang][route];
  return (
    <span className={`badge ${copy.badge}`} role="status">
      <Icon name={copy.icon} size={18} />
      {copy.label}
    </span>
  );
}
