// Small text utilities shared by the chunker, the BM25 retriever and the demo engine.

export const STOPWORDS = new Set(
  (
    'a about above after again against all also am an and any are aren as at be because been before being below between both but by ' +
    'can cannot could did do does doing done down during each few for from further had has have having he her here hers him his how i if in ' +
    'into is it its itself just let me more most my no nor not of off on once only or other our ours out over own per same she should so some ' +
    'such than that the their theirs them then there these they this those through to too under until up us very via was we were what when ' +
    'where which while who whom whose why will with would you your yours tell please explain say says said mention mentioned document ' +
    'doc pdf file text paper describe describes give show many much long'
  ).split(/\s+/),
);

/** Splits text into lowercase word tokens (letters, digits, inner apostrophes/hyphens kept apart). */
export function words(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .match(/[\p{L}\p{N}]+(?:'[\p{L}]+)?/gu) ?? [];
}

/** A tiny suffix-stripping stemmer: good enough to match "stipends"/"stipend", "working"/"work", "provides"/"provide". */
export function stem(word) {
  let w = word.replace(/'s$/, '');
  if (w.length <= 3) return w;
  const undouble = (x) => (/([^aeiou])\1$/.test(x) && !/(ss|ll|zz)$/.test(x) ? x.slice(0, -1) : x);
  if (w.endsWith('ies') && w.length > 4) w = w.slice(0, -3) + 'y';
  else if (/(sses|shes|ches|xes|zes)$/.test(w)) w = w.slice(0, -2);
  else if (w.endsWith('ing') && w.length > 5) w = undouble(w.slice(0, -3));
  else if (w.endsWith('ed') && w.length > 4) w = undouble(w.slice(0, -2));
  else if (w.endsWith('ly') && w.length > 5) w = w.slice(0, -2);
  else if (w.endsWith('s') && !w.endsWith('ss') && w.length > 3) w = w.slice(0, -1);
  if (w.endsWith('e') && w.length > 4) w = w.slice(0, -1);
  return w;
}

/** Stemmed tokens for indexing (stop words removed). */
export function terms(text) {
  const out = [];
  for (const w of words(text)) {
    if (STOPWORDS.has(w)) continue;
    out.push(stem(w));
  }
  return out;
}

/** Distinct stemmed query terms. */
export function queryTerms(text) {
  return [...new Set(terms(text))];
}

/** Splits text into sentences. Newlines (e.g. after a heading) always end a sentence; quotes stay literal substrings. */
export function splitSentences(text) {
  const out = [];
  for (const piece of String(text ?? '').split(/\n+/)) {
    const clean = piece.replace(/\s+/g, ' ').trim();
    if (!clean) continue;
    const parts = clean.split(/(?<=[.!?]["')\]]?)\s+(?=["'(\[]?[A-Z0-9\u2022])/);
    const local = [];
    for (const p of parts) {
      const s = p.trim();
      // Re-attach fragments created by abbreviations such as "e.g." or "approx." and numbering such as "3."
      if (local.length && (s.length < 12 || /\b(e\.g|i\.e|etc|approx|vs|no|dr|mr|ms|inc|ltd)\.$/i.test(local[local.length - 1]))) {
        local[local.length - 1] += ' ' + s;
      } else if (s) local.push(s);
    }
    out.push(...local);
  }
  return out;
}

/** Collapses all whitespace runs into single spaces. */
export const squash = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/** Truncates at a word boundary (result is always a literal prefix of the input). */
export function clip(text, max) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const i = cut.lastIndexOf(' ');
  return (i > max * 0.6 ? cut.slice(0, i) : cut).trim();
}

/** Surface words of `text` that match any of the stemmed query terms (for highlighting). */
export function matchedWords(text, qTerms) {
  const set = new Set(qTerms);
  const found = new Set();
  for (const w of words(text)) {
    if (!STOPWORDS.has(w) && set.has(stem(w))) found.add(w);
  }
  return [...found];
}
