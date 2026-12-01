// DEMO MODE engine: a deterministic, offline, extractive "answerer".
// No language model is involved - it ranks sentences from the BM25-retrieved passages against the question
// and quotes the best ones, each with a real citation (page + exact quote). That keeps retrieval, citations,
// the streaming UI and the viewer jumps fully testable without an API key.
import { splitSentences, queryTerms, terms as indexTerms, matchedWords, clip, squash } from './text.js';
import { toBlocks, isHeadingBlock } from './chunker.js';

export const NOT_FOUND = "I couldn't find that in the document.";
const MAX_SENTENCES = 3;
const MAX_QUOTE = 420;
const ANAPHORA = /^(?:these|this|those|that|it|they|such|he|she|however|also|therefore|in addition)\b/i;
const NUMERIC_QUESTION = /\b(how (?:much|many|long|often|fast|soon|old|far)|when|what time|how big|percent|percentage|amount|cost|price|fees?|limit|maximum|minimum|deadline|hours?|days?|allowance|stipend|salary|budget|rate)\b/i;
const stripBullet = (s) => s.replace(/^[\u2022*-]\s+/, '');
const BULLET_START = /^[\u2022*-]|^\d{1,2}[.)]\s/;

const sleep = (ms, signal) =>
  new Promise((resolve) => {
    const done = () => { clearTimeout(t); signal?.removeEventListener('abort', done); resolve(); };
    const t = setTimeout(done, ms);
    signal?.addEventListener('abort', done, { once: true });
  });

/**
 * Picks the best-supported sentences. Returns [] when the question is not covered by the document.
 * @returns {{text: string, page: number, chunkId: string, score: number}[]}
 */
export function pickSentences({ passages, terms, overview, question = '' }, index) {
  if (overview) {
    // One lead sentence per page (first sentence that is not a bare heading), up to 5 pages.
    const out = [];
    const seen = new Set();
    for (const { chunk } of passages) {
      if (seen.has(chunk.page)) continue;
      const s = splitSentences(chunk.text).find((x) => x.length > 50);
      if (!s) continue;
      seen.add(chunk.page);
      out.push({ text: clip(stripBullet(s), MAX_QUOTE), page: chunk.page, chunkId: chunk.id, score: 1 });
      if (out.length === 5) break;
    }
    return out.sort((a, b) => a.page - b.page);
  }
  if (!terms.length || !passages.length) return [];

  const totalIdf = terms.reduce((a, t) => a + index.idf(t), 0);
  const wantsNumber = NUMERIC_QUESTION.test(question);
  const wantsMoney = /\b(how much|cost|price|fees?|amount|stipend|allowance|salary|budget|pay|paid|reimburse\w*)\b/i.test(question);
  const candidates = [];
  passages.slice(0, 4).forEach(({ chunk }, rank) => {
    const ss = splitSentences(chunk.text);
    let heading = chunk.heading ?? '';
    ss.forEach((s, j) => {
      // Short lines without closing punctuation are section headings: remember them as topical context.
      if (s.length < 60 && !/[.!?:]$/.test(s)) { heading = s.replace(/^\d+(?:\.\d+)*[.)]?\s+/, ''); return; }
      if (s.length < 25) return;
      const present = new Set(indexTerms(s));
      const inHeading = new Set(indexTerms(heading)); // section context counts, but at half weight
      let idfSum = 0;
      let matched = 0;
      for (const t of terms) {
        if (present.has(t)) { idfSum += index.idf(t); matched += 1; }
        else if (inHeading.has(t)) idfSum += index.idf(t) * 0.5;
      }
      if (!matched) return;
      const coverage = idfSum / totalIdf;
      let from = j;
      let to = j;
      // "These are our core hours." -> include the sentence it refers to.
      if (j > 0 && ANAPHORA.test(s) && ss[j - 1].length >= 25 && !BULLET_START.test(s)) from = j - 1;
      // A very short sentence ("We respect the right to disconnect.") is followed by its explanation.
      if (from === j && s.length < 70 && j + 1 < ss.length && !BULLET_START.test(ss[j + 1])) to = j + 1;
      const text = ss.slice(from, to + 1).join(' ');
      const bonus = (wantsNumber && /\d/.test(text) ? 0.12 : 0) + (wantsMoney && /[$\u20AC\u00A3]\s?\d/.test(text) ? 0.06 : 0);
      candidates.push({
        text, page: chunk.page, chunkId: chunk.id, coverage,
        score: coverage + bonus - rank * 0.03,
        keys: ss.slice(from, to + 1).map((x) => x.toLowerCase()),
        covers: terms.filter((t) => present.has(t) || inHeading.has(t)),
      });
    });
  });
  if (!candidates.length) return [];
  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];
  // The question must be reasonably covered by the best sentence, otherwise say so instead of guessing.
  if (best.coverage < 0.4) return [];

  // Greedy cover: take the best sentence, then sentences that add question terms nobody has covered yet
  // (so "stipend and internet allowance" quotes both), then near-equal alternatives, up to MAX_SENTENCES.
  const used = new Set();
  const covered = new Set();
  const chosen = [];
  const take = (c) => { c.keys.forEach((k) => used.add(k)); c.covers.forEach((t) => covered.add(t)); chosen.push(c); };
  take(best);
  const fresh = (c) => c.covers.filter((t) => !covered.has(t)).reduce((a, t) => a + index.idf(t), 0) / totalIdf;
  while (chosen.length < MAX_SENTENCES) {
    const next = candidates
      .filter((c) => !c.keys.some((k) => used.has(k)))
      .map((c) => ({ c, gain: fresh(c) }))
      .sort((a, b) => b.gain - a.gain || b.c.score - a.c.score)[0];
    if (!next || next.gain < 0.15) break;
    take(next.c);
  }
  for (const c of candidates) {
    if (chosen.length >= MAX_SENTENCES) break;
    if (c.coverage < 0.4 || c.score < best.score * 0.85 || c.keys.some((k) => used.has(k))) continue; // overlapping chunks repeat sentences
    take(c);
  }
  // Present in reading order.
  const order = new Map(index.chunks.map((c, i) => [c.id, i]));
  chosen.sort((a, b) => order.get(a.chunkId) - order.get(b.chunkId));
  return chosen.map((c) => ({ ...c, text: clip(stripBullet(c.text), MAX_QUOTE) }));
}

/** Async generator of `{type:'token'|'citation', ...}` events, mirroring the live engine. */
export async function* demoAnswer({ question, retrieval, index, signal }) {
  const picked = pickSentences(retrieval, index);
  await sleep(250, signal);

  if (!picked.length) {
    yield* tokens(`${NOT_FOUND} Try rephrasing the question, or ask about a topic that appears in the document.`, signal);
    return;
  }

  const lead = retrieval.overview
    ? 'Here is a quick overview, taken from the opening of each section:\n\n'
    : 'The document says:\n\n';
  yield* tokens(lead, signal);

  let n = 0;
  for (const s of picked) {
    n += 1;
    yield* tokens(`- ${s.text} `, signal);
    yield {
      type: 'citation',
      citation: {
        n,
        page: s.page,
        quote: s.text,
        chunkId: s.chunkId,
        terms: matchedWords(s.text, retrieval.terms),
      },
    };
    yield* tokens(`[${n}]\n`, signal);
  }
  yield* tokens(
    '\n_Demo mode: this answer is extracted straight from the best-matching passages (no AI model). Add an API key for written answers._',
    signal,
  );
  void question;
}

async function* tokens(text, signal) {
  for (const piece of text.split(/(\s+)/)) {
    if (signal?.aborted) return;
    if (!piece) continue;
    yield { type: 'token', text: piece };
    if (piece.trim()) await sleep(14, signal);
  }
}

// ---------------------------------------------------------------------------------------------
// Suggested questions (demo): headings and the document's most distinctive terms.

const cleanHeading = (h) =>
  h.replace(/^\s*(?:section|chapter|part)?\s*\d+(?:\.\d+)*[.)]?\s+/i, '').replace(/[:.]+$/, '').trim();

/** Short lines without terminal punctuation that precede body text look like headings. */
export function findHeadings(pages) {
  const out = [];
  for (const { text } of pages) {
    for (const b of toBlocks(text)) {
      if (isHeadingBlock(b)) {
        const h = cleanHeading(b);
        if (h.length >= 4 && /[a-z]/i.test(h)) out.push(h);
      }
    }
  }
  return [...new Map(out.map((h) => [h.toLowerCase(), h])).values()];
}

const lowerHeading = (h) => (/\b[A-Z]{2,}\b/.test(h) ? h : h.toLowerCase());

export function demoSuggestions(doc, index) {
  const questions = ['Summarize this document in a few points.'];
  // The first heading is normally the document title, so it makes a poor topic.
  const headings = findHeadings(doc.pages)
    .slice(1)
    .filter((h) => !/^(contents|table of contents|page \d+|document control|version|purpose|introduction|overview|abstract|summary|conclusion|references|appendix)\b/i.test(h));
  const step = Math.max(1, Math.floor(headings.length / 4));
  for (const h of headings.filter((_, i) => i % step === 0).slice(0, 4)) {
    questions.push(`What does the document say about ${lowerHeading(h)}?`);
  }
  if (questions.length < 5) {
    // Fall back to the most distinctive terms (high document frequency x high idf).
    const scored = [...index.df.entries()]
      .filter(([t]) => t.length > 4 && index.df.get(t) >= 2)
      .map(([t, df]) => [t, df * index.idf(t)])
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([t]) => t);
    for (const t of scored) {
      if (questions.length >= 5) break;
      questions.push(`What does it say about ${t}?`);
    }
  }
  return questions.slice(0, 5).map(squash);
}
