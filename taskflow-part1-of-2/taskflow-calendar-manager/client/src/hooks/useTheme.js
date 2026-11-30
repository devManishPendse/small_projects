import { useCallback, useEffect, useState } from 'react';
import { local } from '../lib/storage.js';

const KEY = 'taskflow.theme';
const THEMES = ['light', 'dark', 'system'];

function applyTheme(theme) {
  const root = document.documentElement;
  if (theme === 'system') delete root.dataset.theme;
  else root.dataset.theme = theme;
}

export function useTheme() {
  const [theme, setTheme] = useState(() => {
    const stored = local.get(KEY);
    return THEMES.includes(stored) ? stored : 'system';
  });

  useEffect(() => {
    applyTheme(theme);
    local.set(KEY, theme);
  }, [theme]);

  const cycle = useCallback(() => setTheme((current) => THEMES[(THEMES.indexOf(current) + 1) % THEMES.length]), []);
  return { theme, cycle };
}
