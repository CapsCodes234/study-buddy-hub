import { useEffect, useState } from 'react';
import { dateKey } from './model';

// Also refresh when a suspended tab is brought back after midnight.
export function useToday() {
  const [today, setToday] = useState(() => dateKey());
  useEffect(() => {
    const check = () => setToday(dateKey());
    const timer = window.setInterval(check, 60000);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);
  return today;
}
