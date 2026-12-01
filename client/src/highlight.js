// Helpers for highlighting a cited quote (and the question's keywords inside it).

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Splits `text` into [{text, hit}] segments where `hit` marks any of the given words (case-insensitive, whole word). */
export function markWords(text, words = []) {
  const list = [...new Set(words.filter((w) => w && w.length > 1))];
  if (!list.length) return [{ text, hit: false }];
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(${list.map(escapeRe).join('|')})(?![\\p{L}\\p{N}])`, 'giu');
  const out = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > last) out.push({ text: text.slice(last, m.index), hit: false });
    out.push({ text: m[0], hit: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), hit: false });
  return out;
}

/** Finds `quote` inside the page text ignoring whitespace differences. Returns [start, end] or null. */
export function findQuote(pageText, quote) {
  const words = String(quote || '').split(/\s+/).filter(Boolean);
  if (!words.length || !pageText) return null;
  const attempt = (list) => {
    const re = new RegExp(list.map(escapeRe).join('\\s+'), 'i');
    const m = re.exec(pageText);
    return m ? [m.index, m.index + m[0].length] : null;
  };
  // Exact first; then fall back to the opening words (long quotes may differ at the tail).
  return attempt(words) || (words.length > 8 ? attempt(words.slice(0, 8)) : null);
}

/** Re-joins hard-wrapped PDF lines into paragraphs (keeps blank lines and bullet items) for the text view. */
export function reflow(text) {
  return String(text ?? '')
    .split(/\n{2,}/)
    .map((para) =>
      para
        .split('\n')
        .reduce((acc, line) => (/^\s*[\u2022*-]\s/.test(line) || !acc ? `${acc}${acc ? '\n' : ''}${line}` : `${acc} ${line}`), '')
        .trim(),
    )
    .filter(Boolean)
    .join('\n\n');
}
