// Offline demo engine. Two strategies, both deterministic for a given input + seed:
//   1. Curated bank   - fuzzy-matches the topic against 6 built-in topics and picks questions by difficulty.
//   2. Cloze builder  - turns the user's own pasted text into fill-in-the-blank MCQs: it ranks sentences,
//                       blanks out a key term and builds distractors from other terms in the same text.
import { BANK, TOPIC_SUMMARIES } from './bank.js';
import { splitSentences, termsInSentence, wordCount, similarity, CATEGORIES } from './text.js';
import { makeRng, hashString, shuffle } from '../validate.js';
import { QuizError } from '../errors.js';

const LEVEL = { easy: 0, medium: 1, hard: 2 };
export const MIN_SOURCE_CHARS = 60;

// ---------------------------------------------------------------- topic matching
const FILLER = new Set(['quiz', 'quizzes', 'questions', 'question', 'test', 'about', 'on', 'the', 'of', 'and', 'a', 'an', 'in', 'to', 'for', 'mcq', 'mcqs', 'basics', 'intro', 'introduction', 'general', 'fundamentals', 'with', 'my']);

const tokenize = (s) =>
  String(s).toLowerCase().replace(/[^a-z0-9.+#& ]/g, ' ').split(/\s+/).filter((t) => t.length > 1 && t !== '&');

// words too vague to identify a topic on their own ("world war 2" must not match World Geography)
const GENERIC = new Set(['world', 'basic', 'earth', 'places', 'general']);

function tokenSim(t, c) {
  if (t === c) return 1;
  if (t.length < 4 || c.length < 4) return 0;
  const s = similarity(t, c);
  return s >= 0.75 ? s : 0;
}

/** Scores 0..1 how well `topic` matches a bank entry (typo tolerant, phrase aware). */
export function scoreTopic(entry, topic) {
  const tokens = tokenize(topic).filter((t) => !FILLER.has(t));
  if (!tokens.length) return 0;
  const phrase = tokens.join(' ');
  const candidates = [entry.name.toLowerCase(), ...entry.keywords];
  if (candidates.includes(phrase)) return 1;
  if (candidates.some((c) => c.includes(' ') && ` ${phrase} `.includes(` ${c} `))) return 0.95;
  const candTokens = candidates.flatMap((c) => tokenize(c)).filter((c) => !GENERIC.has(c));
  const per = tokens.map((t) => Math.max(0, ...candTokens.map((c) => tokenSim(t, c))));
  const max = Math.max(...per);
  const mean = per.reduce((a, b) => a + b, 0) / per.length;
  return 0.6 * max + 0.4 * mean;
}

export const MATCH_THRESHOLD = 0.79;

/** Returns { entry, score } for the best bank topic, or null when nothing is close enough. */
export function matchTopic(topic) {
  const ranked = BANK.map((entry) => ({ entry, score: scoreTopic(entry, topic) })).sort((a, b) => b.score - a.score);
  return ranked[0] && ranked[0].score >= MATCH_THRESHOLD ? ranked[0] : null;
}

// ---------------------------------------------------------------- curated bank
export function pickFromBank(entry, difficulty, count, rng) {
  const target = LEVEL[difficulty];
  const ranked = shuffle(entry.questions, rng)
    .map((q) => ({ q, dist: Math.abs(LEVEL[q.difficulty] - target) }))
    .sort((a, b) => a.dist - b.dist)
    .slice(0, count)
    .map((x) => x.q)
    .sort((a, b) => LEVEL[a.difficulty] - LEVEL[b.difficulty]); // gentle ramp: easy -> hard
  return ranked.map((q) => ({
    question: q.question,
    options: [q.correct, ...q.wrong],
    answerIndex: 0, // shuffled later by finalizeQuiz()
    explanation: q.explanation,
    difficulty: q.difficulty,
  }));
}

// ---------------------------------------------------------------- cloze builder
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const WEAK_START = /^(it|this|these|those|they|he|she|its|their|his|her|however|also|but|and|thus|therefore|moreover|furthermore|that|there)\b/i;

function formatNumber(n, { decimals, comma, pct }) {
  let s = decimals ? n.toFixed(decimals) : String(Math.round(n));
  if (comma) { const [i, f] = s.split('.'); s = i.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (f ? `.${f}` : ''); }
  return pct ? `${s}%` : s;
}

function syntheticNumbers(answer) {
  const n = parseFloat(answer.replace(/[,%]/g, ''));
  const fmt = { decimals: (answer.split('.')[1] || '').replace('%', '').length, comma: answer.includes(','), pct: answer.endsWith('%') };
  const isYear = /^\d{4}$/.test(answer) && n >= 1000 && n <= 2100;
  const deltas = isYear ? [-10, 10, -5, 5, -25, 25, -1, 1, -50, 50]
    : fmt.pct ? [5, -5, 10, -10, 15, -15, 20, 25]
    : [1, -1, 2, -2, 10, -10, Math.round(n), Math.round(-n / 2), Math.round(n * 9), 100];
  const out = [];
  for (const d of deltas) {
    const v = n + (fmt.decimals ? d / 2 : d);
    if (v > 0 && v !== n && (!fmt.pct || v <= 100)) out.push(formatNumber(v, fmt));
  }
  return [...new Set(out)].filter((s) => s !== answer);
}

/** Distractors for months, weekdays, planets...: terms from the text first, then the rest of the closed set. */
function categoryDistractors(answer, sentenceKeys, pool, rng) {
  const lowerCase = answer.text === answer.text.toLowerCase();
  const fromText = [...pool.values()].filter((t) => t.category === answer.category && t.key !== answer.key && !sentenceKeys.has(t.key)).map((t) => t.text);
  const fromSet = CATEGORIES[answer.category].filter((w) => w.toLowerCase() !== answer.key && !sentenceKeys.has(w.toLowerCase()));
  const out = [];
  const seen = new Set();
  for (const w of [...shuffle(fromText, rng), ...shuffle(fromSet, rng)]) {
    const text = lowerCase ? w.toLowerCase() : w;
    if (seen.has(text.toLowerCase())) continue;
    seen.add(text.toLowerCase());
    out.push(text);
    if (out.length === 3) break;
  }
  return out;
}

function distractorFor(answer, sentenceKeys, pool, difficulty, rng) {
  if (answer.type === 'number') {
    const own = [...pool.values()].filter((t) => t.type === 'number' && t.key !== answer.key && !sentenceKeys.has(t.key));
    const base = parseFloat(answer.text.replace(/[,%]/g, ''));
    own.sort((a, b) => Math.abs(parseFloat(a.text.replace(/[,%]/g, '')) - base) - Math.abs(parseFloat(b.text.replace(/[,%]/g, '')) - base));
    const picked = (difficulty === 'hard' ? own : shuffle(own, rng)).slice(0, 2).map((t) => t.text);
    const synth = shuffle(syntheticNumbers(answer.text), rng);
    return [...new Set([...picked, ...synth])].filter((s) => s !== answer.text).slice(0, 3);
  }
  const ans = answer.text;
  if (answer.category) return categoryDistractors(answer, sentenceKeys, pool, rng);
  const sameKind = (t) => (answer.type === 'proper' ? t.type === 'proper' : t.type === 'word');
  let cands = [...pool.values()].filter((t) => sameKind(t) && t.key !== answer.key && !sentenceKeys.has(t.key)
    && similarity(t.text, ans) < 0.8 && t.key.slice(0, 5) !== answer.key.slice(0, 5));
  if (cands.length < 3 && answer.type === 'proper') {
    cands = cands.concat([...pool.values()].filter((t) => t.type === 'word' && !sentenceKeys.has(t.key) && t.key.slice(0, 5) !== answer.key.slice(0, 5))
      .map((t) => ({ ...t, text: t.text[0].toUpperCase() + t.text.slice(1) })));
  }
  const ending = (s) => s.toLowerCase().slice(-2);
  const shape = (s) => s.split(' ').length;
  const overlaps = (a, b) => {
    const x = a.toLowerCase(), y = b.toLowerCase();
    return x.includes(y) || y.includes(x);
  };
  cands = cands.filter((t) => !overlaps(t.text, ans));
  const keyness = (t) => Math.min(1, (0.5 * t.count + 0.08 * t.text.length) / 2);
  const scored = cands.map((t) => ({
    t,
    s: 0.3 * similarity(t.text, ans) + 0.2 * (1 - Math.min(1, Math.abs(t.text.length - ans.length) / 8))
      + 0.15 * (ending(t.text) === ending(ans) ? 1 : 0) + 0.15 * (shape(t.text) === shape(ans) ? 1 : 0)
      + 0.2 * keyness(t) + rng() * 0.15,
  }));
  scored.sort((a, b) => b.s - a.s);
  const chosen = difficulty === 'easy' ? shuffle(scored.slice(0, 8), rng).slice(0, 3).map((x) => x.t) : scored.slice(0, 3).map((x) => x.t);
  return [...new Set(chosen.map((t) => t.text))];
}

/**
 * Builds fill-in-the-blank MCQs from arbitrary text.
 * Returns { questions, available } where `available` is how many sentences were usable.
 */
export function clozeFromText(text, { difficulty = 'medium', count = 10, rng = makeRng(1) } = {}) {
  const sentences = splitSentences(text);

  // global pool of terms (with how often each appears across sentences)
  const pool = new Map();
  const perSentence = sentences.map((s) => {
    const terms = termsInSentence(s);
    const seen = new Set();
    for (const t of terms) {
      if (seen.has(t.key)) continue;
      seen.add(t.key);
      const cur = pool.get(t.key);
      if (cur) cur.count++; else pool.set(t.key, { text: t.text, key: t.key, type: t.type, category: t.category, count: 1 });
    }
    return terms;
  });
  const scoreTerm = (t) => {
    const p = pool.get(t.key);
    if (t.type === 'number') return (/^\d{4}$/.test(t.text) ? 2.6 : 2.2) + 0.3 * (p.count - 1);
    if (t.type === 'proper') return 2 + 0.4 * (p.count - 1) + 0.05 * t.text.length;
    return 0.5 * p.count + 0.08 * t.text.length;
  };

  const eligible = [];
  sentences.forEach((s, i) => {
    const wc = wordCount(s);
    if (wc < 7 || wc > 40 || s.length > 320) return;
    const uniq = new Map();
    for (const t of perSentence[i]) if (!uniq.has(t.key) && !/^\d{1,2}$/.test(t.text)) uniq.set(t.key, t);
    const cands = [...uniq.values()].map((t) => ({ ...t, score: scoreTerm(t) })).sort((a, b) => b.score - a.score);
    if (!cands.length) return;
    let score = cands[0].score + (cands[1] ? 0.3 : 0) + (i < 2 ? 0.8 : 0) - (WEAK_START.test(s) ? 1.5 : 0);
    score += difficulty === 'easy' ? -Math.abs(wc - 14) * 0.04 : difficulty === 'hard' ? Math.min(wc, 30) * 0.02 : 0;
    eligible.push({ i, s, cands, score, wc });
  });

  const build = (item, candIdx) => {
    const answer = item.cands[candIdx];
    if (!answer) return null;
    const re = new RegExp(`(?<![A-Za-z0-9])${esc(answer.text)}(?![A-Za-z0-9])`, 'gi');
    if (!re.test(item.s)) return null;
    const blanked = item.s.replace(re, '_____');
    if (wordCount(blanked.replace(/_____/g, '')) < 5) return null;
    const sentenceKeys = new Set(item.cands.map((c) => c.key));
    const wrong = distractorFor(answer, sentenceKeys, pool, difficulty, rng);
    if (wrong.length < 3) return null;
    return {
      question: `Fill in the blank: ${blanked}`,
      options: [answer.text, ...wrong],
      answerIndex: 0,
      explanation: `From your text: “${item.s}”`,
      difficulty,
    };
  };

  const chosen = [...eligible].sort((a, b) => b.score - a.score);
  const questions = [];
  // One question per sentence: blanking two terms of the same sentence would give near-duplicate questions.
  const add = (item, idx) => {
    const q = build(item, idx);
    if (!q) return false;
    questions.push({ ...q, _i: item.i });
    return true;
  };
  const firstIdx = difficulty === 'hard' ? 1 : 0;
  for (const item of chosen) {
    if (questions.length >= count) break;
    add(item, Math.min(firstIdx, item.cands.length - 1)) || add(item, 0);
  }
  questions.sort((a, b) => a._i - b._i); // keep the order of the source text
  return { questions: questions.map(({ _i, ...q }) => q), available: eligible.length };
}

// ---------------------------------------------------------------- public entry point
/** The 422 raised when demo mode has no bank entry for a topic (also used by GET /api/topics/match). */
export const unknownTopicError = () => new QuizError(422, 'unknown_topic',
  `Demo mode only knows these topics: ${BANK.map((b) => b.name).join(', ')}. Pick one, paste your own source text, or add an ANTHROPIC_API_KEY for any topic.`,
  { suggestions: BANK.map((b) => b.name) });

export const DEMO_TOPICS = TOPIC_SUMMARIES;

/** Same contract as the live generator: resolves { title, questions, source, notes } (options unshuffled). */
export async function generateDemoQuiz({ topic, sourceText, difficulty, count, seed }) {
  const rng = makeRng(seed ?? hashString(`${topic}|${difficulty}|${count}|${sourceText.length}`));
  const notes = [];

  if (sourceText.length >= MIN_SOURCE_CHARS) {
    const { questions, available } = clozeFromText(sourceText, { difficulty, count, rng });
    if (!questions.length) {
      throw new QuizError(422, 'text_too_short',
        'Demo mode could not build questions from that text. Paste a few full sentences (a paragraph or more) that contain names, numbers or key terms.');
    }
    if (questions.length < count) {
      notes.push(`Your text supports ${questions.length} fill-in-the-blank question${questions.length === 1 ? '' : 's'} (asked for ${count}). Paste more text for more.`);
    }
    notes.unshift('Demo mode: fill-in-the-blank questions generated offline from your text. Add an API key for richer, free-form questions.');
    return { title: topic ? `${topic} (from your text)` : 'Quiz from your text', questions, source: 'demo-cloze', notes, available };
  }

  if (!topic) {
    throw new QuizError(422, 'text_too_short', `Pasted text is too short (minimum ${MIN_SOURCE_CHARS} characters). Add a few sentences or enter a topic.`);
  }
  const match = matchTopic(topic);
  if (!match) {
    throw unknownTopicError();
  }
  const questions = pickFromBank(match.entry, difficulty, count, rng);
  notes.push(`Demo mode: questions come from the built-in ${match.entry.name} question bank. Add an API key for any topic.`);
  if (questions.length < count) {
    notes.push(`The demo bank has ${questions.length} questions for ${match.entry.name} (asked for ${count}).`);
  }
  return { title: `${match.entry.name} quiz`, questions, source: 'demo-bank', notes, matchedTopic: match.entry.name };
}
