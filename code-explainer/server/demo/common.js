// Shared helpers for the offline demo engine: level-aware text picking, naming heuristics,
// a result builder, and the complexity estimator.

const CHAIN = { eli5: ['e', 'b', 'i', 'x'], beginner: ['b', 'i', 'e', 'x'], intermediate: ['i', 'b', 'x', 'e'], expert: ['x', 'i', 'b', 'e'] };

/** Picks the variant for a level: pick('expert', {e:'..', b:'..', i:'..', x:'..'}). Missing variants fall back sensibly. */
export function pick(level, variants) {
  if (typeof variants === 'string') return variants;
  for (const key of CHAIN[level] ?? CHAIN.intermediate) if (variants[key]) return variants[key];
  return '';
}

export const MAX_STEPS = { eli5: 8, beginner: 12, intermediate: 12, expert: 14 };

export const splitLines = (code) => code.replace(/\r\n/g, '\n').replace(/\t/g, '    ').split('\n');
/**
 * Returns a function mapping a character offset to its 0-based line number (binary search over line starts).
 * Use it instead of `text.slice(0, idx).split('\n').length`, which is O(n) per call and quadratic in a loop.
 */
export function lineIndexer(text) {
  const starts = [0];
  for (let p = text.indexOf('\n'); p !== -1; p = text.indexOf('\n', p + 1)) starts.push(p + 1);
  return (idx) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= idx) lo = mid; else hi = mid - 1; }
    return lo;
  };
}
export const isBlank = (s) => !s || !s.trim();
export const tick = (s) => '`' + s + '`';
export const plural = (n, word, many) => `${n} ${n === 1 ? word : many ?? word + 's'}`;
export const clip = (s, n = 60) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
export const uniq = (arr) => [...new Set(arr)];

export function listify(items, max = 4) {
  const xs = items.slice(0, max).map((i) => tick(i));
  const extra = items.length - xs.length;
  if (extra > 0) xs.push(`${extra} more`);
  if (xs.length <= 1) return xs[0] ?? '';
  return xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1];
}

export function nameWords(name) {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_\-$]+/g, ' ')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
}

const VERBS = {
  get: 'gets', fetch: 'fetches', load: 'loads', read: 'reads', find: 'finds', search: 'searches for', list: 'lists', query: 'queries',
  set: 'sets', save: 'saves', write: 'writes', store: 'stores', update: 'updates', add: 'adds', create: 'creates', make: 'makes', build: 'builds',
  delete: 'deletes', remove: 'removes', clear: 'clears', reset: 'resets', init: 'initialises', start: 'starts', stop: 'stops', run: 'runs',
  is: 'checks whether', has: 'checks whether it has', can: 'checks whether it can', should: 'decides whether to', validate: 'validates', check: 'checks', verify: 'verifies',
  parse: 'parses', format: 'formats', convert: 'converts', transform: 'transforms', map: 'maps', filter: 'filters', sort: 'sorts', merge: 'merges', split: 'splits', join: 'joins',
  calc: 'calculates', calculate: 'calculates', compute: 'computes', count: 'counts', sum: 'sums', render: 'renders', draw: 'draws', show: 'shows', hide: 'hides', toggle: 'toggles',
  handle: 'handles', on: 'reacts to', process: 'processes', send: 'sends', post: 'posts', request: 'requests', login: 'logs in', logout: 'logs out', open: 'opens', close: 'closes',
  retry: 'retries', wait: 'waits for', debounce: 'debounces', throttle: 'throttles', cache: 'caches', log: 'logs', print: 'prints', test: 'tests', main: 'is the entry point', use: 'provides',
};

/** "getUserById" -> "gets user by id" (best-effort guess from the name). */
export function nameToPhrase(name) {
  const words = nameWords(name);
  if (!words.length) return '';
  const [first, ...rest] = words;
  if (VERBS[first]) return [VERBS[first], ...rest].join(' ');
  return '';
}

/** "gets user" -> "it likely gets user"; "is the entry point" -> "it is probably the entry point". */
export const guess = (phrase) => (phrase.startsWith('is ') ? `it is probably ${phrase.slice(3)}` : `it likely ${phrase}`);

/** Splits "a, b = 3, ...rest" into clean parameter names. */
export function paramNames(raw, style) {
  if (!raw) return [];
  // cut at the parenthesis that closes the parameter list (callers may pass the rest of the line)
  let depthP = 0;
  for (let k = 0; k < raw.length; k++) {
    if (raw[k] === '(') depthP++;
    else if (raw[k] === ')') { if (depthP === 0) { raw = raw.slice(0, k); break; } depthP--; }
  }
  const parts = [];
  let depth = 0;
  let cur = '';
  for (let k = 0; k < raw.length; k++) {
    const ch = raw[k];
    const arrow = (ch === '<' && raw[k + 1] === '-') || (ch === '>' && raw[k - 1] === '-');
    if ('([{'.includes(ch) || (ch === '<' && !arrow)) depth++;
    if (')]}'.includes(ch) || (ch === '>' && !arrow)) depth--;
    if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
  }
  parts.push(cur);
  return parts
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => p.replace(/\s*=.*$/, '').replace(/^\.\.\./, '...').replace(/^\*{1,2}/, (m) => m).replace(/\s*:\s*.*$/, '').replace(/^(final|const|var|let|in|out|ref|readonly)\s+/, '').trim())
    .map((p) => {
      // "String name" / "int x" (Java, C#, C) -> take the last identifier; "x int" (Go) handled below.
      const words = p.split(/\s+/);
      if (/^[{[]/.test(p)) return p.replace(/\s+/g, ' ');
      if (style === 'go') return words[0];
      return words.length > 1 ? words[words.length - 1].replace(/^[*&]+/, '') : p;
    })
    .filter((p) => p && p !== 'void')
    .slice(0, 8);
}

export class Builder {
  constructor(level, lineCount) {
    this.level = level;
    this.lineCount = lineCount;
    this.steps = [];
    this.bugs = [];
    this.improvements = [];
    this.bugKeys = new Set();
    this.impKeys = new Set();
  }

  /** prio: 1 = always keep ... 5 = first to drop when there are too many steps. */
  step(start, end, title, text, prio = 3) {
    this.steps.push({ lines: [start + 1, Math.max(start, end) + 1], title, text, prio });
  }

  bug(severity, line, text, key = text) {
    if (this.bugKeys.has(key)) return;
    this.bugKeys.add(key);
    this.bugs.push({ severity, lines: line == null ? null : [line + 1, line + 1], text });
  }

  improve(line, text, key = text) {
    if (this.impKeys.has(key)) return;
    this.impKeys.add(key);
    this.improvements.push({ lines: line == null ? null : [line + 1, line + 1], text });
  }

  /** Orders steps by position and trims to the per-level maximum, dropping the least important first. */
  finalSteps() {
    const max = MAX_STEPS[this.level] ?? 12;
    let steps = this.steps.map((s, idx) => ({ ...s, idx }));
    // drop exact duplicates (same range + title)
    const seen = new Set();
    steps = steps.filter((s) => { const k = `${s.lines}|${s.title}`; if (seen.has(k)) return false; seen.add(k); return true; });
    if (steps.length > max) {
      // keep the `max` most important steps (lowest prio, earliest first); equivalent to repeatedly dropping the worst
      steps = [...steps].sort((a, b) => a.prio - b.prio || a.idx - b.idx).slice(0, max);
    }
    return steps
      .sort((a, b) => a.lines[0] - b.lines[0] || b.lines[1] - a.lines[1] || a.idx - b.idx)
      .map(({ lines, title, text }) => ({ lines, title, text }));
  }
}

/**
 * Estimates Big-O from structural facts.
 * facts: {maxLoopDepth, loops, selfCalls, sorts, scansInLoop, allocatesPerItem, growsCollection, usesBinarySearch}
 */
export function estimateComplexity(f, level) {
  if (f.hasWork === false) return { applicable: false, time: '', space: '', explanation: '' };
  const parts = [];
  let time;
  let space = 'O(1)';
  let spaceWhy = 'it only keeps a fixed number of variables';

  if (f.selfCalls >= 2) {
    time = 'O(2ⁿ)';
    parts.push('a function that calls itself more than once per call tends to blow up exponentially unless results are cached');
    space = 'O(n)';
    spaceWhy = 'recursion depth uses the call stack';
  } else if (f.selfCalls === 1) {
    time = f.sorts ? 'O(n log n)' : 'O(n)';
    parts.push('the function calls itself once per level, so work grows with the input size');
    space = 'O(n)';
    spaceWhy = 'each recursive call adds a stack frame';
  } else if (f.usesBinarySearch) {
    time = 'O(log n)';
    parts.push('the search range is halved on every iteration');
  } else if (f.maxLoopDepth >= 1) {
    const depth = f.maxLoopDepth + (f.scansInLoop ? 1 : 0);
    time = depth === 1 ? 'O(n)' : depth === 2 ? 'O(n²)' : depth === 3 ? 'O(n³)' : `O(n^${depth})`;
    parts.push(
      f.maxLoopDepth === 1 && !f.scansInLoop
        ? 'one pass over the input, doing constant work per item'
        : f.scansInLoop && f.maxLoopDepth === 1
          ? 'a loop that also scans a list inside each iteration (for example includes / indexOf / find), which behaves like a nested loop'
          : `loops are nested ${f.maxLoopDepth} deep${f.scansInLoop ? ' plus a scan inside' : ''}, so the work multiplies`,
    );
    if (f.sorts) { if (depth < 2) time = 'O(n log n)'; parts.push('sorting adds an O(n log n) step'); }
  } else if (f.sorts) {
    time = 'O(n log n)';
    parts.push('sorting dominates the cost');
  } else {
    time = 'O(1)';
    parts.push('there are no loops or recursion, so it does a fixed amount of work');
  }

  if (f.growsCollection || f.allocatesPerItem) {
    if (space === 'O(1)') space = 'O(n)';
    spaceWhy = 'it builds a collection that grows with the input';
  }
  const unit = level === 'eli5' ? 'n = how many things you give it' : 'n = size of the input';
  return {
    applicable: true,
    time,
    space,
    explanation: `${parts[0].charAt(0).toUpperCase() + parts[0].slice(1)}${parts.slice(1).length ? '; ' + parts.slice(1).join('; ') : ''}. Space is ${space} because ${spaceWhy}. (${unit}.)`,
  };
}
