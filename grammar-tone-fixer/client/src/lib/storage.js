// localStorage helpers. Every access is wrapped: storage can be blocked, full or disabled.
const KEYS = {
  theme: 'polishpen.theme',
  history: 'polishpen.history.v1',
  prefs: 'polishpen.prefs.v1',
  draft: 'polishpen.draft.v1',
};
export const MAX_HISTORY = 25;

function read(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw == null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}
function write(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export const loadTheme = () => {
  try { const t = window.localStorage.getItem(KEYS.theme); return t === 'light' || t === 'dark' ? t : null; } catch { return null; }
};
export const saveTheme = (t) => { try { window.localStorage.setItem(KEYS.theme, t); } catch { /* ignore */ } };

export const loadPrefs = () => {
  const p = read(KEYS.prefs, {});
  return {
    mode: ['formal', 'casual', 'short', 'grammar'].includes(p.mode) ? p.mode : 'formal',
    intensity: [1, 2, 3].includes(p.intensity) ? p.intensity : 2,
    audience: ['general', 'executive', 'customer', 'colleague', 'friend'].includes(p.audience) ? p.audience : 'general',
  };
};
export const savePrefs = (p) => write(KEYS.prefs, p);

export const loadDraft = () => { const d = read(KEYS.draft, ''); return typeof d === 'string' ? d : ''; };
export const saveDraft = (t) => write(KEYS.draft, t);

export const loadHistory = () => {
  const h = read(KEYS.history, []);
  return Array.isArray(h) ? h.filter((e) => e && typeof e.input === 'string' && e.result && typeof e.result.rewritten === 'string').slice(0, MAX_HISTORY) : [];
};
export const saveHistory = (list) => write(KEYS.history, list.slice(0, MAX_HISTORY));

/** Adds an entry to the top; an identical input+mode is replaced rather than duplicated. */
export function pushHistory(list, entry) {
  const rest = list.filter((e) => !(e.input === entry.input && e.mode === entry.mode && e.intensity === entry.intensity));
  return [entry, ...rest].slice(0, MAX_HISTORY);
}
