// localStorage that never throws (private windows, blocked storage, previews).
export const load = (key, fallback) => {
  try {
    const v = window.localStorage.getItem(key);
    return v === null ? fallback : v;
  } catch { return fallback; }
};
export const save = (key, value) => {
  try { window.localStorage.setItem(key, value); } catch { /* ignore */ }
};
