// Page-aware chunking: chunks never cross a page boundary, so every chunk (and therefore every
// citation) maps to exactly one page. Target ~800 characters with ~120 characters of overlap.
import { splitSentences, squash } from './text.js';

export const CHUNK_TARGET = 800;
export const CHUNK_OVERLAP = 120;

const BULLET = /^\s*(?:[•▪◦●‣⁃*-]|\(?\d{1,2}[.)]|\(?[a-z][.)])\s+/;

/** Splits page text into blocks: paragraphs (blank-line separated) and individual bullet items. */
export function toBlocks(pageText) {
  const blocks = [];
  for (const para of String(pageText ?? '').split(/\n{2,}/)) {
    let current = [];
    for (const line of para.split('\n')) {
      if (BULLET.test(line) && current.length) {
        blocks.push(current.join(' '));
        current = [];
      }
      if (line.trim()) current.push(line.trim());
    }
    if (current.length) blocks.push(current.join(' '));
  }
  return blocks.map(squash).filter(Boolean);
}

/** Short line without closing punctuation, e.g. "3. Work arrangements" - treated as a heading. */
export const isHeadingBlock = (b) =>
  b.length >= 4 && b.length <= 60 && !/[.!?,;:]$/.test(b) && /^[A-Z0-9]/.test(b) && b.split(' ').length <= 8 && /[a-z]/i.test(b);

const joinSentences = (list) => list.join(' ').replace(/\n /g, '\n').trim();

/** Breaks an over-long run of text (no sentence punctuation) into word-boundary pieces. */
function hardSplit(text, max) {
  const out = [];
  let rest = text;
  while (rest.length > max) {
    let cut = rest.lastIndexOf(' ', max);
    if (cut < max * 0.5) cut = max;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}

/**
 * @param {{page: number, text: string}[]} pages
 * @returns {{id: string, page: number, index: number, text: string}[]}
 */
export function chunkPages(pages, { target = CHUNK_TARGET, overlap = CHUNK_OVERLAP } = {}) {
  const chunks = [];
  let heading = '';
  for (const { page, text } of pages) {
    // Sentences for this page; a bullet/paragraph boundary always ends a sentence.
    const sentences = [];
    for (const block of toBlocks(text)) {
      // A heading keeps its own line inside the chunk (marked by a trailing "\n").
      if (isHeadingBlock(block)) { sentences.push(block + '\n'); continue; }
      for (const s of splitSentences(block)) {
        if (s.length > target) sentences.push(...hardSplit(s, target));
        else sentences.push(s);
      }
    }
    let buf = [];
    let size = 0;
    let pageIndex = 0;
    // The section heading in force at the start of each chunk (lets retrieval see "Working from abroad" even in later chunks).
    let headingAtStart = heading;
    const flush = () => {
      if (!buf.length) return;
      chunks.push({ id: `p${page}-c${pageIndex}`, page, index: pageIndex, heading: headingAtStart, text: joinSentences(buf) });
      pageIndex += 1;
    };
    for (const s of sentences) {
      if (size + s.length + 1 > target && buf.length) {
        flush();
        headingAtStart = heading;
        // Carry the tail of the previous chunk forward as overlap.
        const tail = [];
        let tailSize = 0;
        for (let i = buf.length - 1; i >= 0 && tailSize < overlap; i--) {
          tail.unshift(buf[i]);
          tailSize += buf[i].length + 1;
        }
        buf = tailSize <= target / 2 ? tail : [];
        size = buf.reduce((a, b) => a + b.length + 1, 0);
      }
      buf.push(s);
      size += s.length + 1;
      if (s.endsWith('\n')) heading = s.trim().replace(/^\d+(?:\.\d+)*[.)]?\s+/, '');
    }
    // Do not emit a final chunk that only repeats the overlap tail of the previous one.
    if (buf.length && !(pageIndex > 0 && chunks[chunks.length - 1].text.endsWith(joinSentences(buf)))) flush();
  }
  return chunks;
}
