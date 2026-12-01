// Turns a question into the top-k passages of a document.
import { queryTerms } from './text.js';

export const TOP_K = Number(process.env.RETRIEVAL_TOP_K) || 6;

const OVERVIEW = /\b(summari[sz]e|summary|overview|tl;?dr|gist|main points?|key (?:points?|takeaways?)|what is (?:this|the) (?:document|doc|pdf|file|paper) about|about this (?:document|doc|pdf|file))\b/i;

const ELLIPTICAL = /^\s*(and|or|also|then|so|what about|how about|what else)\b|\b(it|its|that|this|they|them|those|these|there)\b/i;

export const isOverviewQuestion = (q) => OVERVIEW.test(q);

/** Picks chunks spread evenly across the document (for "summarize" style questions). */
function spread(chunks, k) {
  if (chunks.length <= k) return chunks.map((chunk) => ({ chunk, score: 0 }));
  const picked = [];
  const seenPages = new Set();
  // First chunk of each page, then sample down to k evenly.
  const leads = chunks.filter((c) => !seenPages.has(c.page) && seenPages.add(c.page));
  const pool = leads.length >= k ? leads : chunks;
  for (let i = 0; i < k; i++) picked.push(pool[Math.round((i * (pool.length - 1)) / (k - 1))]);
  return [...new Set(picked)].map((chunk) => ({ chunk, score: 0 }));
}

/**
 * @returns {{passages: {chunk: object, score: number}[], terms: string[], overview: boolean, question: string}}
 */
export function retrieve(index, question, history = [], k = TOP_K) {
  const overview = isOverviewQuestion(question);
  if (overview) return { passages: spread(index.chunks, k), terms: [], overview: true, question };

  let q = queryTerms(question);
  // Elliptical follow-ups ("and for contractors?", "what about it?") borrow context from the previous
  // question - but only if that question was answered, so a failed question can't poison the next one.
  if (ELLIPTICAL.test(question) || q.length <= 1) {
    const i = history.map((m) => m.role).lastIndexOf('user');
    const prev = history[i];
    const reply = history[i + 1];
    if (prev && !(reply && /couldn't find that in the document/i.test(reply.content))) q = [...new Set([...q, ...queryTerms(prev.content)])];
  }
  const hits = index.search(q, k);
  return { passages: hits, terms: q, overview: false, question };
}
