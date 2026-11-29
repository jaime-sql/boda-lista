import { useEffect, useState } from 'react';
import { isOfflineNow } from './online';

export function useOnline(): boolean {
  const [online, setOnline] = useState(() => !isOfflineNow());

  useEffect(() => {
    const sync = () => setOnline(!isOfflineNow());
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
    };
  }, []);

  return online;
}
