// Tiny text-analysis helpers for the cloze (fill-in-the-blank) demo engine.
export const STOPWORDS = new Set(`a about above after again against all also am an and any are aren't as at be because been before being below between both but by can can't cannot could couldn't did didn't do does doesn't doing don't down during each few for from further had hadn't has hasn't have haven't having he her here hers herself him himself his how however i if in into is isn't it its itself just let's me more most mustn't my myself no nor not of off on once only or other ought our ours ourselves out over own same shan't she should shouldn't so some such than that the their theirs them themselves then there these they this those through to too under until up very was wasn't we were weren't what when where which while who whom why will with won't would wouldn't you your yours yourself yourselves one two three many much often usually called known use used using make made makes also may might must shall get gets got new like well way ways thing things since within without among around across along upon toward towards whether either neither every another others several various including include includes such`.split(/\s+/));

const ABBREVIATIONS = ['e.g.', 'i.e.', 'etc.', 'vs.', 'Dr.', 'Mr.', 'Mrs.', 'Ms.', 'Prof.', 'St.', 'No.', 'Fig.', 'approx.', 'U.S.', 'U.K.', 'a.m.', 'p.m.'];
const DOT = '\u0001';

/** Splits free text into sentences (also treating line breaks and bullets as boundaries). */
export function splitSentences(text) {
  let t = String(text).replace(/\r\n/g, '\n');
  for (const abbr of ABBREVIATIONS) t = t.split(abbr).join(abbr.replace(/\./g, DOT));
  const out = [];
  for (const line of t.split(/\n+/)) {
    const cleaned = line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim();
    if (!cleaned) continue;
    for (const part of cleaned.split(/(?<=[.!?])["')\]]*\s+(?=["'(\[]?[A-Z0-9])/)) {
      const s = part.split(DOT).join('.').replace(/\s+/g, ' ').trim();
      if (s) out.push(s);
    }
  }
  return out;
}

export const wordCount = (s) => (s.match(/[A-Za-z0-9][A-Za-z0-9'’-]*/g) || []).length;

const NUMBER_RE = /(?<![\w.])\d[\d,]*(?:\.\d+)?%?(?![\w])/g;
const WORD_RE = /[A-Za-z][A-Za-z'’-]*/g;

/**
 * Closed vocabularies. A blank that is a member of one of these gets distractors from the same set,
 * so "July" is never offered next to "Earth" and "Moon".
 */
export const CATEGORIES = {
  month: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  weekday: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
  season: ['Spring', 'Summer', 'Autumn', 'Winter'],
  planet: ['Mercury', 'Venus', 'Earth', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune'],
  continent: ['Africa', 'Antarctica', 'Asia', 'Europe', 'Oceania', 'Australia', 'North America', 'South America'],
};
const CATEGORY_OF = new Map(Object.entries(CATEGORIES).flatMap(([cat, list]) => list.map((w) => [w.toLowerCase(), cat])));

/** The closed-vocabulary category of a term ('month', 'weekday', ...) or undefined. */
export const categoryOf = (text) => CATEGORY_OF.get(String(text).toLowerCase());

/**
 * Finds blank-able terms in one sentence.
 * Returns [{ text, key, type: 'number'|'proper'|'word', category?, index }] (index = char offset).
 */
export function termsInSentence(sentence) {
  const found = [];
  for (const m of sentence.matchAll(NUMBER_RE)) {
    found.push({ text: m[0].replace(/[.,]$/, ''), type: 'number', index: m.index });
  }
  // consecutive Capitalised words -> one proper-noun phrase (the sentence's first word needs extra care)
  const words = [...sentence.matchAll(WORD_RE)].map((m) => ({ text: m[0], index: m.index }));
  let run = [];
  const flush = () => {
    if (run.length) {
      const first = run[0];
      const isLoneStart = run.length === 1 && first.index === 0;
      const lone = run.length === 1 && STOPWORDS.has(first.text.toLowerCase());
      if (!isLoneStart && !lone) {
        const text = run.map((w) => w.text).join(' ');
        found.push({ text, type: 'proper', index: first.index });
      } else if (isLoneStart && !STOPWORDS.has(first.text.toLowerCase()) && first.text.length > 8 && !first.text.includes('-')) {
        found.push({ text: first.text, type: 'proper', index: first.index });
      }
    }
    run = [];
  };
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const prev = words[i - 1];
    const adjacent = prev && sentence.slice(prev.index + prev.text.length, w.index).trim() === '';
    const isCap = /^[A-Z][a-z]+/.test(w.text) && !STOPWORDS.has(w.text.toLowerCase());
    if (isCap && (run.length === 0 || adjacent)) run.push(w);
    else { flush(); if (isCap) run.push(w); }
  }
  flush();
  const properWords = new Set(found.filter((f) => f.type === 'proper').flatMap((f) => f.text.split(' ')));
  for (const w of words) {
    const lower = w.text.toLowerCase();
    if (w.text.length < 6 || STOPWORDS.has(lower) || properWords.has(w.text) || /ly$/.test(lower)) continue;
    if (/^[A-Z]/.test(w.text) && w.index !== 0) continue;
    if (w.index === 0 && /^[A-Z]/.test(w.text)) continue; // sentence-initial words are rarely good blanks
    found.push({ text: w.text.replace(/['’-]+$/, ''), type: 'word', index: w.index });
  }
  return found.map((f) => {
    const category = f.type === 'number' ? undefined : categoryOf(f.text);
    return { ...f, key: f.text.toLowerCase(), ...(category && { category }) };
  });
}

/** Levenshtein distance (small strings only). */
export function levenshtein(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

/** 1 = identical, 0 = completely different. */
export function similarity(a, b) {
  const x = a.toLowerCase(), y = b.toLowerCase();
  const max = Math.max(x.length, y.length);
  return max ? 1 - levenshtein(x, y) / max : 1;
}
