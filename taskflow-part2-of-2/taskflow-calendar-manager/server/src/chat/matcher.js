// Finding an existing task from a free-text reference ("the report", "call john") and
// resolving a follow-up answer ("the second one", "2", "the 5pm one") against a candidate list.
import { parseWhen, resolveStart } from './dates.js';
import { toZoned } from './format.js';

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'my', 'me', 'task', 'tasks', 'reminder', 'reminders', 'event', 'todo', 'to', 'of', 'for',
  'on', 'at', 'in', 'that', 'this', 'it', 'one', 'please', 'about',
]);

const MIN_SCORE = 0.6;

function stem(token) {
  return token.length > 3 && token.endsWith('s') ? token.slice(0, -1) : token;
}

export function tokenize(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .split(' ')
    .filter((token) => token && !STOP_WORDS.has(token))
    .map(stem);
}

function withinOneEdit(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
  if (i === a.length || i === b.length) return true; // one trailing insertion/deletion
  const [x, y] = [a.slice(i), b.slice(i)];
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1);
}

function tokensMatch(query, title) {
  if (query === title) return true;
  if (query.length >= 3 && title.length >= 3 && (title.startsWith(query) || query.startsWith(title))) return true;
  return query.length >= 5 && title.length >= 5 && withinOneEdit(query, title);
}

/** Share of query tokens found in the title (0..1); 2 means the normalised texts are identical. */
export function scoreTitle(queryTokens, titleTokens) {
  if (!queryTokens.length || !titleTokens.length) return 0;
  if (queryTokens.length === titleTokens.length && queryTokens.every((t, i) => t === titleTokens[i])) return 2;
  const hits = queryTokens.filter((q) => titleTokens.some((t) => tokensMatch(q, t))).length;
  return hits / queryTokens.length;
}

const byStart = (a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : a.title.localeCompare(b.title));

/** Best-scoring tasks for the query (all ties are returned so the caller can ask which one). */
export function findMatches(tasks, query) {
  const queryTokens = tokenize(query);
  const scored = tasks
    .map((task) => ({ task, score: scoreTitle(queryTokens, tokenize(task.title)) }))
    .filter(({ score }) => score >= MIN_SCORE);
  const best = Math.max(0, ...scored.map(({ score }) => score));
  return scored
    .filter(({ score }) => score === best)
    .map(({ task }) => task)
    .sort(byStart);
}

const ORDINALS = [
  [/\b(?:first|1st)\b/, 0], [/\b(?:second|2nd)\b/, 1], [/\b(?:third|3rd)\b/, 2],
  [/\b(?:fourth|4th)\b/, 3], [/\b(?:fifth|5th)\b/, 4],
];

/**
 * Chooses one task out of a numbered candidate list based on the user's answer.
 * Accepts ordinals, plain numbers, "last", title words, or a day/time ("the 5pm one").
 * @returns {object|null} the chosen task, or null if the answer does not single one out.
 */
export function pickCandidate(candidates, answer, { now, timezone }) {
  const text = String(answer ?? '').toLowerCase().trim();
  if (!text || !candidates.length) return null;

  const number = text.match(/^(?:the\s+)?(?:#|number\s*|no\.?\s*|option\s*)?(\d{1,2})(?:\s*[.)])?(?:\s+one)?$/);
  if (number) return candidates[Number(number[1]) - 1] ?? null;
  if (/\blast\b/.test(text)) return candidates[candidates.length - 1];
  const ordinal = ORDINALS.find(([pattern]) => pattern.test(text));
  if (ordinal) return candidates[ordinal[1]] ?? null;

  const byTitle = findMatches(candidates, text);
  if (byTitle.length === 1) return byTitle[0];

  const parsed = parseWhen(text, { now, timezone });
  if (parsed) {
    const wanted = resolveStart(parsed.when);
    const narrowed = candidates.filter((task) => {
      const start = toZoned(task.start, timezone);
      const sameDay = parsed.when.dateCertain && start.hasSame(parsed.when.date, 'day');
      const sameTime = wanted && start.hour === wanted.hour && start.minute === wanted.minute;
      return wanted && parsed.when.dateCertain ? sameDay && sameTime : wanted ? sameTime : sameDay;
    });
    if (narrowed.length === 1) return narrowed[0];
  }
  return null;
}

/** Keeps only tasks starting on `date` (a DateTime); returns the input unchanged if that would leave none. */
export function preferDay(tasks, date, timezone) {
  const sameDay = tasks.filter((task) => toZoned(task.start, timezone).hasSame(date, 'day'));
  return sameDay.length ? sameDay : tasks;
}
