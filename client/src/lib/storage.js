// localStorage helpers. Every access is wrapped: storage can be blocked (private mode) or full.
const RECENT_KEY = 'quizforge.recent.v1';
const PREFS_KEY = 'quizforge.prefs.v1';
const MAX_RECENT = 8;

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}
function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}

export const loadPrefs = () => ({ difficulty: 'medium', count: 8, feedback: 'instant', timer: 0, ...read(PREFS_KEY, {}) });
export const savePrefs = (prefs) => write(PREFS_KEY, prefs);

export const loadRecent = () => {
  const list = read(RECENT_KEY, []);
  return Array.isArray(list) ? list.filter((r) => r?.quiz?.questions?.length) : [];
};

/** Adds (or replaces) a quiz at the top of the recent list. Returns the new list. */
export function addRecent(quiz) {
  const list = [{ id: quiz.id, savedAt: Date.now(), bestPercent: null, quiz }, ...loadRecent().filter((r) => r.id !== quiz.id)].slice(0, MAX_RECENT);
  write(RECENT_KEY, list);
  return list;
}

export function recordScore(quizId, percent) {
  const list = loadRecent().map((r) => (r.id === quizId ? { ...r, lastPercent: percent, bestPercent: Math.max(r.bestPercent ?? 0, percent) } : r));
  write(RECENT_KEY, list);
  return list;
}

export function removeRecent(quizId) {
  const list = loadRecent().filter((r) => r.id !== quizId);
  write(RECENT_KEY, list);
  return list;
}

export function clearRecent() {
  write(RECENT_KEY, []);
  return [];
}
