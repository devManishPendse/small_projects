import { useCallback, useEffect, useState } from 'react';
import { load, save } from './storage.js';

const systemTheme = () => (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

/** Light/dark theme: follows the OS until the user picks one with the toggle (then it is remembered). */
export function useTheme() {
  const [explicit, setExplicit] = useState(() => { const v = load('codelens-theme', ''); return v === 'light' || v === 'dark' ? v : ''; });
  const [system, setSystem] = useState(systemTheme);

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mq) return undefined;
    const onChange = () => setSystem(mq.matches ? 'dark' : 'light');
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const theme = explicit || system;
  useEffect(() => {
    if (explicit) document.documentElement.setAttribute('data-theme', explicit);
    else document.documentElement.removeAttribute('data-theme');
  }, [explicit]);

  const toggle = useCallback(() => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setExplicit(next);
    save('codelens-theme', next);
  }, [theme]);

  return { theme, toggle };
}
