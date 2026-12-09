// A small regular-expression parser that produces plain-English descriptions.
// Used for the "Regular expression" language and for regex literals found inside JS/TS code.

const ESCAPES = {
  d: 'a digit (0-9)', D: 'any character that is not a digit', w: 'a letter, digit or underscore', W: 'any character that is not a letter, digit or underscore',
  s: 'a whitespace character', S: 'any non-whitespace character', n: 'a newline', t: 'a tab', r: 'a carriage return', f: 'a form feed', v: 'a vertical tab', '0': 'a NUL character',
};
const FLAGS = {
  g: 'global (find every match)', i: 'case-insensitive', m: 'multiline (^ and $ match at each line)', s: 'dot matches newlines', u: 'unicode-aware', y: 'sticky (match only at lastIndex)', d: 'report match indices', v: 'extended unicode sets',
};

const charName = (c) => ({ ' ': 'a space', '.': 'a dot', '-': 'a hyphen', '_': 'an underscore', '+': 'a plus sign', '@': 'an at sign', '/': 'a slash', '\\': 'a backslash', ':': 'a colon', ',': 'a comma', '#': 'a hash', '%': 'a percent sign' }[c] ?? `"${c}"`);

/** Parses `/pattern/flags` (or returns null when the text is not a slash-wrapped literal). */
export function splitRegexLiteral(text) {
  const m = /^\/((?:[^/\\\n]|\\.|\[(?:[^\]\\\n]|\\.)*\])+)\/([dgimsuyv]*)$/.exec(text.trim());
  return m ? { source: m[1], flags: m[2] } : null;
}

export function parseRegex(source) {
  let i = 0;
  let groupCounter = 0;

  function parseClass() {
    const start = i;
    i++; // [
    let negated = false;
    if (source[i] === '^') { negated = true; i++; }
    const parts = [];
    let first = true;
    while (i < source.length && (source[i] !== ']' || first)) {
      first = false;
      let a;
      if (source[i] === '\\') {
        const e = source[i + 1];
        a = { esc: true, ch: e };
        i += 2;
      } else { a = { ch: source[i] }; i++; }
      if (source[i] === '-' && source[i + 1] && source[i + 1] !== ']') {
        i++;
        let b;
        if (source[i] === '\\') { b = { ch: source[i + 1] }; i += 2; } else { b = { ch: source[i] }; i++; }
        parts.push({ range: [a.ch, b.ch] });
      } else parts.push(a);
    }
    i++; // ]
    return { type: 'class', negated, parts, start, end: i };
  }

  function parseQuant() {
    const start = i;
    const c = source[i];
    let min; let max;
    if (c === '*') { min = 0; max = Infinity; i++; } else if (c === '+') { min = 1; max = Infinity; i++; } else if (c === '?') { min = 0; max = 1; i++; } else {
      const m = /^\{(\d+)(,(\d*))?\}/.exec(source.slice(i));
      if (!m) return null;
      min = Number(m[1]);
      max = m[2] === undefined ? min : m[3] === '' ? Infinity : Number(m[3]);
      i += m[0].length;
    }
    let lazy = false;
    if (source[i] === '?') { lazy = true; i++; }
    return { min, max, lazy, text: source.slice(start, i) };
  }

  function parseSeq(stopAtParen) {
    const alts = [[]];
    while (i < source.length) {
      const c = source[i];
      if (c === ')' && stopAtParen) break;
      if (c === '|') { alts.push([]); i++; continue; }
      const seq = alts[alts.length - 1];
      let node;
      const start = i;
      if (c === '\\') {
        const e = source[i + 1];
        if (/[1-9]/.test(e)) { node = { type: 'backref', n: Number(e) }; i += 2; } else if (e === 'k' && source[i + 2] === '<') {
          const close = source.indexOf('>', i);
          node = { type: 'backref', name: source.slice(i + 3, close) }; i = close + 1;
        } else if (e === 'b' || e === 'B') { node = { type: 'boundary', negated: e === 'B' }; i += 2; } else if ((e === 'u' || e === 'x') && /^\\[ux][0-9a-fA-F{]/.test(source.slice(i, i + 3))) {
          const m = /^\\u\{[0-9a-fA-F]+\}|^\\u[0-9a-fA-F]{4}|^\\x[0-9a-fA-F]{2}/.exec(source.slice(i));
          const len = m ? m[0].length : 2;
          node = { type: 'literal', text: source.slice(i, i + len), unicode: true }; i += len;
        } else if ((e === 'p' || e === 'P') && source[i + 2] === '{') {
          const close = source.indexOf('}', i);
          node = { type: 'prop', text: source.slice(i, close + 1), negated: e === 'P' }; i = close + 1;
        } else if (ESCAPES[e]) { node = { type: 'escape', ch: e }; i += 2; } else { node = { type: 'literal', text: e ?? '\\', escaped: true }; i += 2; }
      } else if (c === '[') node = parseClass();
      else if (c === '(') {
        i++;
        let kind = 'capture'; let name = null;
        if (source[i] === '?') {
          if (source[i + 1] === ':') { kind = 'noncapture'; i += 2; } else if (source.startsWith('?=', i)) { kind = 'lookahead'; i += 2; } else if (source.startsWith('?!', i)) { kind = 'neg-lookahead'; i += 2; } else if (source.startsWith('?<=', i)) { kind = 'lookbehind'; i += 3; } else if (source.startsWith('?<!', i)) { kind = 'neg-lookbehind'; i += 3; } else if (source.startsWith('?<', i)) {
            const close = source.indexOf('>', i);
            kind = 'named'; name = source.slice(i + 2, close); i = close + 1;
          }
        }
        const index = kind === 'capture' || kind === 'named' ? ++groupCounter : null;
        const inner = parseSeq(true);
        if (source[i] === ')') i++;
        node = { type: 'group', kind, name, index, alts: inner.alts };
      } else if (c === '.') { node = { type: 'any' }; i++; } else if (c === '^') { node = { type: 'start' }; i++; } else if (c === '$') { node = { type: 'end' }; i++; } else if (c === '*' || c === '+' || c === '?' || (c === '{' && /^\{\d+(,\d*)?\}/.test(source.slice(i)))) {
        // quantifier with nothing to repeat: treat as a literal so we never loop forever
        node = { type: 'literal', text: c, escaped: false }; i++;
      } else { node = { type: 'literal', text: c }; i++; }
      node.start = start;
      node.end = i;
      const q = i < source.length ? parseQuant() : null;
      if (q) { node.quant = q; node.end = i; }
      seq.push(node);
    }
    return { alts };
  }

  const tree = parseSeq(false);
  return { tree, captureCount: groupCounter };
}

const IN_CLASS = { d: 'digits', D: 'non-digits', w: 'word characters (letters, digits, _)', W: 'non-word characters', s: 'whitespace', S: 'non-whitespace', n: 'newline', t: 'tab', r: 'carriage return' };

function describeRange([a, b]) {
  if (/[a-z]/.test(a) && /[a-z]/.test(b)) return `lowercase letters ${a}-${b}`;
  if (/[A-Z]/.test(a) && /[A-Z]/.test(b)) return `uppercase letters ${a}-${b}`;
  if (/\d/.test(a) && /\d/.test(b)) return `digits ${a}-${b}`;
  return `${a} to ${b}`;
}

function describeClass(node) {
  const bits = node.parts.map((p) => {
    if (p.range) return describeRange(p.range);
    if (p.esc && IN_CLASS[p.ch]) return IN_CLASS[p.ch];
    return `"${p.ch}"`;
  });
  const joined = bits.length > 1 ? bits.slice(0, -1).join(', ') + ' or ' + bits[bits.length - 1] : bits[0] ?? 'nothing';
  return node.negated ? `any single character except ${joined}` : `one character from ${joined}`;
}

const quantText = (q) => {
  if (!q) return '';
  let t;
  if (q.min === 0 && q.max === Infinity) t = 'zero or more times';
  else if (q.min === 1 && q.max === Infinity) t = 'one or more times';
  else if (q.min === 0 && q.max === 1) t = 'optionally (zero or one time)';
  else if (q.min === q.max) t = `exactly ${q.min} time${q.min === 1 ? '' : 's'}`;
  else if (q.max === Infinity) t = `${q.min} or more times`;
  else t = `${q.min} to ${q.max} times`;
  return q.lazy ? `${t}, as few as possible (lazy)` : t;
};

function describeNode(node) {
  let base;
  switch (node.type) {
    case 'literal': base = node.unicode ? `the character ${node.text}` : node.text.length > 1 ? `the text "${node.text}"` : node.escaped ? `a literal ${charName(node.text).replace(/^an? /, '')}` : charName(node.text); break;
    case 'escape': base = ESCAPES[node.ch]; break;
    case 'prop': base = `a Unicode ${node.negated ? 'non-' : ''}property character (${node.text})`; break;
    case 'any': base = 'any single character (except a newline)'; break;
    case 'start': return 'the start of the text';
    case 'end': return 'the end of the text';
    case 'boundary': return node.negated ? 'a position that is not a word boundary' : 'a word boundary (edge between a word character and a non-word character)';
    case 'backref': base = `the same text that capture group ${node.name ?? node.n} matched`; break;
    case 'class': base = describeClass(node); break;
    case 'group': {
      const inner = node.alts.map((seq) => describeSeq(seq)).join(', OR ');
      const label = {
        capture: `capture group ${node.index}`, named: `capture group ${node.index} named "${node.name}"`, noncapture: 'a non-capturing group',
        lookahead: 'a lookahead that requires what follows to be', 'neg-lookahead': 'a negative lookahead that forbids what follows from being',
        lookbehind: 'a lookbehind that requires what precedes to be', 'neg-lookbehind': 'a negative lookbehind that forbids what precedes from being',
      }[node.kind];
      base = `${label}: ${inner || 'empty'}`;
      if (node.kind.includes('look')) return base;
      break;
    }
    default: base = '';
  }
  return node.quant ? `${base}, repeated ${quantText(node.quant)}` : base;
}

function describeSeq(seq) {
  // merge runs of un-quantified plain literals ("mailto:" instead of m, a, i...)
  const merged = [];
  for (const n of seq) {
    const prev = merged[merged.length - 1];
    if (n.type === 'literal' && !n.quant && !n.escaped && !n.unicode && prev && prev.type === 'literal' && !prev.quant && !prev.escaped && !prev.unicode) {
      prev.text += n.text; prev.end = n.end;
    } else merged.push({ ...n });
  }
  return merged.map(describeNode).join(', then ');
}

/** Top-level pieces (merged literals) with offsets, for the step-by-step list. */
function topLevelPieces(tree) {
  const pieces = [];
  const alts = tree.alts;
  if (alts.length > 1) {
    return alts.map((seq, idx) => ({
      start: seq[0]?.start ?? 0, end: seq[seq.length - 1]?.end ?? 0,
      desc: `alternative ${idx + 1}: ${describeSeq(seq) || 'empty'}`,
    }));
  }
  const merged = [];
  for (const n of alts[0]) {
    const prev = merged[merged.length - 1];
    if (n.type === 'literal' && !n.quant && !n.escaped && !n.unicode && prev && prev.type === 'literal' && !prev.quant && !prev.escaped && !prev.unicode) {
      prev.text += n.text; prev.end = n.end;
    } else merged.push({ ...n });
  }
  for (const n of merged) pieces.push({ start: n.start, end: n.end, desc: describeNode(n), node: n });
  return pieces;
}

function walk(nodes, fn, depth = 0) {
  for (const n of nodes) {
    fn(n, depth);
    if (n.type === 'group') for (const seq of n.alts) walk(seq, fn, depth + 1);
  }
}

/**
 * @returns {{pieces: {start:number,end:number,desc:string}[], flags: string[], captureCount: number,
 *   bugs: {severity:string,text:string}[], improvements: string[], valid: boolean, error?: string, summary: string}}
 */
export const MAX_REGEX_ANALYSIS = 2000;

export function explainRegex(fullSource, flags = '') {
  let valid = true; let error;
  try { new RegExp(fullSource, flags); } catch (e) { valid = false; error = e.message; }
  // The parser is super-linear on pathological nesting, so very long patterns are analysed only up to a cap.
  const truncated = fullSource.length > MAX_REGEX_ANALYSIS;
  const source = truncated ? fullSource.slice(0, MAX_REGEX_ANALYSIS) : fullSource;

  const { tree, captureCount } = parseRegex(source);
  const pieces = topLevelPieces(tree);
  const flagDesc = [...flags].map((f) => FLAGS[f] ?? `flag ${f}`);
  const bugs = [];
  const improvements = [];
  const all = [];
  walk(tree.alts.flat(), (n, d) => all.push({ n, d }));

  if (truncated) bugs.push({ severity: 'info', text: `This pattern is ${fullSource.length.toLocaleString('en-US')} characters long; the demo engine only analysed the first ${MAX_REGEX_ANALYSIS.toLocaleString('en-US')}.` });
  if (!valid) bugs.push({ severity: 'bug', text: `This is not a valid JavaScript regular expression (${error}). Check for unbalanced brackets or stray quantifiers.` });

  const hasStart = tree.alts.some((seq) => seq[0]?.type === 'start');
  const hasEnd = tree.alts.some((seq) => seq[seq.length - 1]?.type === 'end');
  if (!hasStart && !hasEnd && source.length > 3) bugs.push({ severity: 'info', text: 'The pattern is not anchored with ^ and $, so it matches anywhere inside a longer string. If you are validating a whole value, add ^ at the start and $ at the end.' });
  if (tree.alts.length > 1 && (tree.alts[0][0]?.type === 'start' || tree.alts[tree.alts.length - 1].at(-1)?.type === 'end')) {
    bugs.push({ severity: 'warning', text: 'The anchor only applies to one alternative because | has the lowest precedence. Wrap the alternatives in a group: ^(?:a|b)$.' });
  }
  for (const { n } of all) {
    // (a+)+ / (\w*)* : a group whose only content is itself an unbounded repeat, repeated again
    if (n.type === 'group' && n.quant && n.quant.max === Infinity && n.alts.length === 1 && n.alts[0].length === 1 && n.alts[0][0].quant && n.alts[0][0].quant.max === Infinity) {
      bugs.push({ severity: 'warning', text: `Nested unbounded quantifiers like ${source.slice(n.start, n.end)} can cause catastrophic backtracking (ReDoS) on long non-matching input. Make the inner part unambiguous or limit the repetition.` });
      break;
    }
  }
  for (const { n } of all) {
    if (n.type === 'class' && n.parts.some((p) => p.range && p.range[0] === 'A' && p.range[1] === 'z')) {
      bugs.push({ severity: 'bug', text: '[A-z] also matches the characters [ \\ ] ^ _ and ` that sit between Z and a in ASCII. Use [A-Za-z] instead.' }); break;
    }
  }
  const seqs = tree.alts;
  for (const seq of seqs) {
    for (let k = 1; k < seq.length - 1; k++) {
      const a = seq[k - 1]; const b = seq[k]; const c = seq[k + 1];
      if (b.type === 'any' && !b.quant && a.type === 'literal' && c.type === 'literal' && /\w/.test(a.text) && /\w/.test(c.text)) {
        bugs.push({ severity: 'warning', text: 'An unescaped . matches any character, not just a dot. If you meant a literal dot (for example in a domain name) write \\. instead.' });
      }
    }
  }
  if (all.some(({ n }) => n.type === 'any' && n.quant && n.quant.max === Infinity && !n.quant.lazy) && all.length > 4) {
    bugs.push({ severity: 'info', text: '.* is greedy: it grabs as much as possible and then backtracks. If you want the shortest match use .*? or a negated class such as [^"]*.' });
  }
  if (/@/.test(source) && /\\\.|\[a-z/i.test(source)) bugs.push({ severity: 'info', text: 'Email addresses are notoriously hard to validate with a regex. Treat this as a quick sanity check and confirm real addresses by sending a message.' });

  if (captureCount > 0 && !all.some(({ n }) => n.kind === 'named')) improvements.push('Use named capture groups, for example (?<user>...), so matched parts are read by name instead of by position.');
  if (captureCount > 0 && !all.some(({ n }) => n.type === 'backref') && all.filter(({ n }) => n.type === 'group' && n.kind === 'capture').length > 0) {
    improvements.push('Where you only need grouping (not the captured text), use a non-capturing group (?:...) to keep results simple and the regex faster.');
  }
  improvements.push('Keep a few example strings that must match and must not match next to the pattern as unit tests; regexes are easy to break silently.');
  if (source.length > 60) improvements.push('Build long patterns from named pieces (for example with new RegExp([...].join(""))) and comment each part.');

  const bits = [];
  if (hasStart && hasEnd) bits.push('matches a whole value');
  else if (hasStart) bits.push('matches at the start of the text');
  else if (hasEnd) bits.push('matches at the end of the text');
  else bits.push('searches for a pattern anywhere in the text');
  if (captureCount) bits.push(`captures ${captureCount} part${captureCount === 1 ? '' : 's'}`);
  if (flags) bits.push(`with flags: ${flagDesc.join(', ')}`);

  return { pieces, flags: flagDesc, captureCount, bugs, improvements, valid, error, summary: bits.join(', ') };
}
