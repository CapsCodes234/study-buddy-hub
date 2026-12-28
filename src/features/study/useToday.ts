import { useEffect, useState } from 'react';
import { dateKey } from './model';

// Also refresh when a suspended tab is brought back after midnight, or in another time zone.
function useChecked(read: () => string) {
  const [value, setValue] = useState(read);
  useEffect(() => {
    const check = () => setValue(read);
    const timer = window.setInterval(check, 60000);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [read]);
  return value;
}

const today = () => dateKey();
export const useToday = () => useChecked(today);

export const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
export const useTimeZone = () => useChecked(timeZone);

/** Sends the time zone along with a request whose study day depends on it. The server keeps no zone, so none can be out of date. */
export function inZone<T extends { setHeader: (name: string, value: string) => unknown }>(request: T, zone = timeZone()) {
  request.setHeader('x-time-zone', zone);
  return request;
}
