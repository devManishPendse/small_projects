import { useEffect, useState } from 'react';
import { DateTime } from 'luxon';

/** Re-renders every `intervalMs` so relative times ("Synced 2 min ago") stay fresh. */
export function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => DateTime.now());
  useEffect(() => {
    const id = setInterval(() => setNow(DateTime.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
