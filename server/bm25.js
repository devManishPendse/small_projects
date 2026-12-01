// A small, dependency-free BM25 (Okapi) index over document chunks.
import { terms, queryTerms } from './text.js';

const K1 = 1.4;
const B = 0.75;

export class Bm25Index {
  /** @param {{id: string, text: string}[]} chunks */
  constructor(chunks) {
    this.chunks = chunks;
    this.tf = []; // per chunk: Map(term -> count)
    this.len = []; // per chunk: number of indexed terms
    this.df = new Map(); // term -> number of chunks containing it
    for (const chunk of chunks) {
      const counts = new Map();
      const toks = terms(`${chunk.heading ?? ''} ${chunk.text}`);
      for (const t of toks) counts.set(t, (counts.get(t) ?? 0) + 1);
      this.tf.push(counts);
      this.len.push(toks.length);
      for (const t of counts.keys()) this.df.set(t, (this.df.get(t) ?? 0) + 1);
    }
    this.N = chunks.length;
    this.avgLen = this.len.reduce((a, b) => a + b, 0) / Math.max(1, this.N);
  }

  /** Robertson-Sparck Jones IDF with +1 smoothing so it is never negative. Unknown terms get the maximum. */
  idf(term) {
    const n = this.df.get(term) ?? 0;
    return Math.log(1 + (this.N - n + 0.5) / (n + 0.5));
  }

  /** @returns {{chunk: object, score: number, index: number}[]} best chunks first (score > 0 only) */
  search(query, k = 6) {
    const q = Array.isArray(query) ? query : queryTerms(query);
    const scored = [];
    for (let i = 0; i < this.N; i++) {
      let score = 0;
      const tf = this.tf[i];
      for (const t of q) {
        const f = tf.get(t);
        if (!f) continue;
        const norm = f + K1 * (1 - B + (B * this.len[i]) / (this.avgLen || 1));
        score += this.idf(t) * ((f * (K1 + 1)) / norm);
      }
      if (score > 0) scored.push({ chunk: this.chunks[i], score, index: i });
    }
    scored.sort((a, b) => b.score - a.score || a.index - b.index);
    return scored.slice(0, k);
  }
}
