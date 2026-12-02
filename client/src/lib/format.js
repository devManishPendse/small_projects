export function timeAgo(ms) {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}

export function fmtDuration(totalSeconds) {
  const s = Math.max(0, Math.round(totalSeconds));
  const m = Math.floor(s / 60);
  return m ? `${m}m ${String(s % 60).padStart(2, '0')}s` : `${s}s`;
}

export const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

export function sourceLabel(quiz) {
  if (quiz.source === 'claude') return `Claude${quiz.model ? ` · ${quiz.model}` : ''}`;
  if (quiz.source === 'demo-cloze') return 'Demo · fill-in-the-blank from your text';
  return 'Demo · curated question bank';
}
