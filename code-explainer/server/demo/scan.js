// Language-agnostic source scanning used by the brace-language engine:
// blanks out strings/comments (keeping column positions), finds regex literals, and measures statement extents.

const REGEX_PREV = '(,=:[!&|?{};+-*%<>~^';

/**
 * Returns lines with string/comment contents replaced by spaces, the comment text per line,
 * and any JavaScript regex literals found.
 */
export function strip(lines, lang) {
  const jsLike = lang === 'javascript' || lang === 'typescript';
  const out = [];
  const comments = [];
  const regexes = [];
  let inBlock = false;
  let inTemplate = false;

  lines.forEach((line, li) => {
    let res = '';
    let comment = '';
    let i = 0;
    while (i < line.length) {
      const c = line[i];
      const n = line[i + 1];
      if (inBlock) {
        if (c === '*' && n === '/') { inBlock = false; res += '  '; i += 2; continue; }
        comment += c; res += ' '; i++; continue;
      }
      if (inTemplate) {
        if (c === '\\') { res += '  '; i += 2; continue; }
        if (c === '`') { inTemplate = false; res += '`'; i++; continue; }
        res += ' '; i++; continue;
      }
      if (c === '/' && n === '/') { comment += line.slice(i + 2); res += ' '.repeat(line.length - i); break; }
      if (c === '/' && n === '*') { inBlock = true; res += '  '; i += 2; continue; }
      if (lang === 'rust' && c === "'" && !/^'(\\.|[^'\\])'/.test(line.slice(i))) { res += c; i++; continue; } // lifetimes
      if (c === '"' || c === "'") {
        let j = i + 1;
        while (j < line.length && line[j] !== c) { if (line[j] === '\\') j++; j++; }
        res += c + ' '.repeat(Math.max(0, Math.min(j, line.length) - i - 1)) + (j < line.length ? c : '');
        i = j + 1;
        continue;
      }
      if (c === '`' && (jsLike || lang === 'go')) { inTemplate = true; res += '`'; i++; continue; }
      if (jsLike && c === '/') {
        const before = res.trimEnd();
        const prev = before.slice(-1);
        if (!prev || REGEX_PREV.includes(prev) || /(^|[^\w$])(return|typeof|case|in|of|else)$/.test(before)) {
          let j = i + 1;
          let inClass = false;
          while (j < line.length) {
            if (line[j] === '\\') { j += 2; continue; }
            if (line[j] === '[') inClass = true;
            else if (line[j] === ']') inClass = false;
            else if (line[j] === '/' && !inClass) break;
            j++;
          }
          if (j < line.length && j > i + 1) {
            let k = j + 1;
            while (k < line.length && /[dgimsuyv]/.test(line[k])) k++;
            regexes.push({ line: li, source: line.slice(i + 1, j), flags: line.slice(j + 1, k) });
            res += '/' + ' '.repeat(j - i - 1) + '/' + ' '.repeat(k - j - 1);
            i = k;
            continue;
          }
        }
      }
      res += c;
      i++;
    }
    out.push(res);
    comments.push(comment.trim());
  });
  return { stripped: out, comments, regexes };
}

const count = (s, re) => (s.match(re) ?? []).length;
export const net = (s) => count(s, /[({[]/g) - count(s, /[)}\]]/g);
export const lead = (s) => (/^\s*([)}\]]*)/.exec(s)?.[1].length ?? 0);

// endOf() is called for many lines and walks forward over the lines it spans. Two things keep that linear-ish:
//  1. per-line bracket metrics are computed once per stripped-lines array (instead of re-scanning the text on every step);
//  2. a statement/block is never followed further than MAX_SPAN lines, so thousands of unclosed brackets cannot
//     make the walk quadratic. Real statements are far shorter; a longer one is reported as ending at the cap.
export const MAX_SPAN = 400;
const metricCache = new WeakMap();
/** Cached per-line {net, lead, blank} arrays for an array of stripped lines. */
export function metricsOf(S) {
  let m = metricCache.get(S);
  if (!m || m.net.length !== S.length) {
    m = { net: S.map(net), lead: S.map(lead), blank: S.map((l) => !l.trim()) };
    metricCache.set(S, m);
  }
  return m;
}

/**
 * Last line of the statement/block that starts at line i.
 * chain=true follows `} else {` / `} catch {` style continuations to the end of the whole construct.
 */
export function endOf(S, i, chain = false) {
  const M = metricsOf(S);
  const limit = Math.min(S.length - 1, i + MAX_SPAN);
  const nextNonBlank = (from) => { for (let k = from; k <= limit; k++) if (!M.blank[k]) return k; return -1; };
  let d = M.net[i] + M.lead[i];
  let j = i;
  for (;;) {
    if (d <= 0) {
      const k = nextNonBlank(j + 1);
      if (k !== -1) {
        const nt = S[k].trim();
        if (/^(\.|\?\.|&&|\|\||\?[^?.]|:\s|\+|-[^-]|\*|,|=>)/.test(nt) || (/(\+|&&|\|\||,|=|\?|=>|\()\s*$/.test(S[j].trim()) && !/^[}\])]/.test(nt))) {
          j = k; d += M.net[k]; continue;
        }
        if (chain && /^(else|catch|finally)\b/.test(nt) && S[j].trim().endsWith('}')) { j = k; d = M.net[k] + M.lead[k]; continue; }
        if (chain && /^(\)|\.)/.test(nt)) { j = k; d += M.net[k]; continue; }
      }
      return j;
    }
    j++;
    while (j <= limit && M.blank[j]) j++;
    if (j > limit) return limit; // span cap (or end of input)
    const L = M.lead[j];
    if (!chain && d - L <= 0) return j;
    d += M.net[j];
  }
}
