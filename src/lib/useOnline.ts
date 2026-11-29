import { useEffect, useState } from 'react';
import { isOfflineNow, subscribeOffline } from './online';

export function useOnline(): boolean {
  const [online, setOnline] = useState(() => !isOfflineNow());

  useEffect(() => {
    const sync = () => setOnline(!isOfflineNow());
    const unsubscribe = subscribeOffline(sync);
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    return () => {
      unsubscribe();
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
    };
  }, []);

  return online;
}
