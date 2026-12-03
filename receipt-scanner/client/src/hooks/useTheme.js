import { useCallback, useEffect, useState } from 'react';

const KEY = 'receiptlens-theme';
const read = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
const system = () => (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

/** Light/dark theme: follows the OS until the user picks one with the toggle (then it is remembered). */
export function useTheme() {
  const [theme, setTheme] = useState(() => document.documentElement.getAttribute('data-theme') || system());

  useEffect(() => { document.documentElement.setAttribute('data-theme', theme); }, [theme]);

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mq) return undefined;
    const onChange = () => { if (read() !== 'light' && read() !== 'dark') setTheme(system()); };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const toggle = useCallback(() => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    try { localStorage.setItem(KEY, next); } catch { /* storage unavailable: theme still applies for this visit */ }
  }, [theme]);

  return [theme, toggle];
}
