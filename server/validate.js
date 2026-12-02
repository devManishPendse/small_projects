// Quiz validation, repair and option shuffling. Used by BOTH the live (Claude) and demo engines,
// so every quiz that leaves the server satisfies the same invariants:
//   - non-empty question text
//   - exactly 4 options, all non-empty and pairwise distinct (case/space-insensitive)
//   - answerIndex is an integer 0..3
//   - option order is shuffled (the correct answer is not always in the same slot)
import crypto from 'node:crypto';

export const DIFFICULTIES = ['easy', 'medium', 'hard'];
export const MIN_COUNT = 3;
export const MAX_COUNT = 20;

/** Small deterministic PRNG (mulberry32) so demo output and tests are reproducible. */
export function makeRng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** FNV-1a string hash -> unsigned 32-bit int. */
export function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function shuffle(arr, rng = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const norm = (s) => String(s).toLowerCase().replace(/\s+/g, ' ').trim();
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
// Models sometimes prefix options with "A) ", "B. ", "1: " - strip it, the UI adds its own labels.
const stripLabel = (s) => s.replace(/^\(?[A-Da-d1-4][).:]\s+/, '');

/**
 * Validates one raw question. Returns { question } (normalised) or { error }.
 * Light, safe repairs only: trim, strip "A) " prefixes, default difficulty, clamp lengths.
 */
export function validateQuestion(raw, fallbackDifficulty = 'medium') {
  if (!raw || typeof raw !== 'object') return { error: 'not an object' };
  const question = clean(raw.question);
  if (question.length < 5) return { error: 'missing question text' };
  if (!Array.isArray(raw.options) || raw.options.length !== 4) {
    return { error: `needs exactly 4 options (got ${Array.isArray(raw.options) ? raw.options.length : 'none'})` };
  }
  const options = raw.options.map((o) => stripLabel(clean(typeof o === 'string' ? o : o?.text ?? '')));
  if (options.some((o) => !o)) return { error: 'empty option' };
  if (new Set(options.map(norm)).size !== 4) return { error: 'duplicate options' };
  const answerIndex = raw.answerIndex;
  if (!Number.isInteger(answerIndex) || answerIndex < 0 || answerIndex > 3) {
    return { error: 'answerIndex must be an integer 0-3' };
  }
  const explanation = clean(raw.explanation);
  const difficulty = DIFFICULTIES.includes(String(raw.difficulty).toLowerCase())
    ? String(raw.difficulty).toLowerCase()
    : fallbackDifficulty;
  return {
    question: {
      question: question.slice(0, 500),
      options: options.map((o) => o.slice(0, 240)),
      answerIndex,
      explanation: (explanation || 'No explanation provided.').slice(0, 800),
      difficulty,
    },
  };
}

/** Shuffles the options of a question and re-points answerIndex at the same text. */
export function shuffleQuestion(q, rng = Math.random) {
  const order = shuffle([0, 1, 2, 3], rng);
  return { ...q, options: order.map((i) => q.options[i]), answerIndex: order.indexOf(q.answerIndex) };
}

/**
 * Validates a raw `{ title, questions }` object.
 * Returns { title, questions (valid, de-duplicated), problems: string[] } - never throws.
 */
export function validateQuizPayload(raw, { difficulty = 'medium' } = {}) {
  const problems = [];
  const title = clean(raw?.title).slice(0, 120);
  const list = Array.isArray(raw?.questions) ? raw.questions : [];
  if (!list.length) problems.push('questions array is empty or missing');
  const seen = new Set();
  const questions = [];
  list.forEach((item, i) => {
    const res = validateQuestion(item, difficulty);
    if (res.error) return problems.push(`question ${i + 1}: ${res.error}`);
    const key = norm(res.question.question);
    if (seen.has(key)) return problems.push(`question ${i + 1}: duplicate question`);
    seen.add(key);
    questions.push(res.question);
  });
  return { title, questions, problems };
}

/** Builds the final quiz object returned by the API: shuffled options, stable ids. */
export function finalizeQuiz({ title, topic, difficulty, questions, source, model = null, notes = [], seed }) {
  const rng = makeRng(seed ?? hashString(`${title}|${questions.map((q) => q.question).join('|')}`));
  return {
    id: crypto.randomUUID(),
    title: title || `${topic || 'Custom'} quiz`,
    topic: topic || '',
    difficulty,
    source, // 'claude' | 'demo-bank' | 'demo-cloze'
    model,
    createdAt: new Date().toISOString(),
    notes, // human-readable caveats, e.g. "Only 15 questions available in the demo bank"
    questions: questions.map((q, i) => ({ id: `q${i + 1}`, ...shuffleQuestion(q, rng) })),
  };
}

/** Validation of the POST /api/quizzes body. Returns { value } or { error }. */
export function parseRequest(body, limits = {}) {
  const maxSource = limits.maxSourceChars ?? 20000;
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'Request body must be a JSON object.' };
  const topic = clean(body.topic);
  const sourceText = typeof body.sourceText === 'string' ? body.sourceText.replace(/\r\n/g, '\n').trim() : '';
  if (body.topic != null && typeof body.topic !== 'string') return { error: '"topic" must be a string.' };
  if (body.sourceText != null && typeof body.sourceText !== 'string') return { error: '"sourceText" must be a string.' };
  if (!topic && !sourceText) return { error: 'Enter a topic or paste some source text.' };
  if (topic.length > 200) return { error: 'Topic is too long (max 200 characters).' };
  if (sourceText.length > maxSource) return { error: `Source text is too long (max ${maxSource} characters).` };

  const difficulty = String(body.difficulty ?? 'medium').toLowerCase();
  if (!DIFFICULTIES.includes(difficulty)) return { error: 'Difficulty must be easy, medium or hard.' };

  const count = body.count === undefined ? 10 : Number(body.count);
  if (!Number.isInteger(count) || count < MIN_COUNT || count > MAX_COUNT) {
    return { error: `Number of questions must be a whole number between ${MIN_COUNT} and ${MAX_COUNT}.` };
  }
  let seed;
  if (body.seed !== undefined) {
    if (!Number.isInteger(body.seed)) return { error: '"seed" must be an integer.' };
    seed = body.seed;
  }
  return { value: { topic, sourceText, difficulty, count, seed } };
}
