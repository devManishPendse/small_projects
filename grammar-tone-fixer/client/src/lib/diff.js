// Word-level diff (longest common subsequence) written from scratch - no dependency.
//
//   const { ops } = diffWords(original, rewritten)
//   ops: [{ type: 'equal', a, b, n } | { type: 'del', a, n } | { type: 'ins', b, n }]
//
// `a` / `b` hold the text (including the whitespace in front of each word) as it appears in the
// original / rewritten string, so rendering the original = join(a of equal+del) and rendering the
// result = join(b of equal+ins). Words and punctuation marks are separate tokens.

const TOKEN = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*|[^\s\p{L}\p{N}]/gu;
const MAX_CELLS = 12_000_000; // beyond this we fall back to "replace the whole middle"

export function tokenize(text) {
  const tokens = [];
  let last = 0;
  for (const m of text.matchAll(TOKEN)) {
    tokens.push({ t: m[0], pre: text.slice(last, m.index) });
    last = m.index + m[0].length;
  }
  return { tokens, tail: text.slice(last) };
}

const join = (toks) => toks.map((x) => x.pre + x.t).join('');

/** Core LCS walk over two token arrays. Returns raw ops, one per token. */
function lcsOps(A, B) {
  const ops = [];
  let start = 0;
  while (start < A.length && start < B.length && A[start].t === B[start].t) {
    ops.push({ type: 'equal', a: A[start].pre + A[start].t, b: B[start].pre + B[start].t });
    start += 1;
  }
  let endA = A.length;
  let endB = B.length;
  const suffix = [];
  while (endA > start && endB > start && A[endA - 1].t === B[endB - 1].t) {
    endA -= 1; endB -= 1;
    suffix.push({ type: 'equal', a: A[endA].pre + A[endA].t, b: B[endB].pre + B[endB].t });
  }
  suffix.reverse();

  const n = endA - start;
  const m = endB - start;
  if (n > 0 && m > 0 && n * m > MAX_CELLS) {
    for (let i = start; i < endA; i++) ops.push({ type: 'del', a: A[i].pre + A[i].t });
    for (let j = start; j < endB; j++) ops.push({ type: 'ins', b: B[j].pre + B[j].t });
  } else if (n > 0 || m > 0) {
    const width = m + 1;
    const L = new (Math.max(n, m) < 65535 ? Uint16Array : Uint32Array)((n + 1) * width);
    // L[i][j] = length of the LCS of A[start+i..] and B[start+j..]
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        L[i * width + j] = A[start + i].t === B[start + j].t
          ? L[(i + 1) * width + j + 1] + 1
          : Math.max(L[(i + 1) * width + j], L[i * width + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      const x = A[start + i];
      const y = B[start + j];
      if (x.t === y.t) { ops.push({ type: 'equal', a: x.pre + x.t, b: y.pre + y.t }); i++; j++; }
      else if (L[(i + 1) * width + j] >= L[i * width + j + 1]) { ops.push({ type: 'del', a: x.pre + x.t }); i++; }
      else { ops.push({ type: 'ins', b: y.pre + y.t }); j++; }
    }
    while (i < n) { ops.push({ type: 'del', a: A[start + i].pre + A[start + i].t }); i++; }
    while (j < m) { ops.push({ type: 'ins', b: B[start + j].pre + B[start + j].t }); j++; }
  }
  return ops.concat(suffix);
}

/** Merges neighbouring ops; inside a changed region, deletions come before insertions. */
function compact(raw) {
  const out = [];
  let eq = null;
  let del = '';
  let ins = '';
  let nDel = 0;
  let nIns = 0;
  const flushChange = () => {
    if (nDel) out.push({ type: 'del', a: del, n: nDel });
    if (nIns) out.push({ type: 'ins', b: ins, n: nIns });
    del = ''; ins = ''; nDel = 0; nIns = 0;
  };
  const flushEq = () => { if (eq) { out.push(eq); eq = null; } };
  for (const op of raw) {
    if (op.type === 'equal') {
      flushChange();
      if (!eq) eq = { type: 'equal', a: '', b: '', n: 0 };
      eq.a += op.a; eq.b += op.b; eq.n += 1;
    } else {
      flushEq();
      if (op.type === 'del') { del += op.a; nDel += 1; } else { ins += op.b; nIns += 1; }
    }
  }
  flushChange();
  flushEq();
  return out;
}

/** @returns {{ops: object[], tailA: string, tailB: string}} */
export function diffWords(original, rewritten) {
  const A = tokenize(original);
  const B = tokenize(rewritten);
  return { ops: compact(lcsOps(A.tokens, B.tokens)), tailA: A.tail, tailB: B.tail };
}

/** Number of words/punctuation tokens removed and added (for summaries). */
export function summarizeDiff(ops) {
  let removed = 0;
  let added = 0;
  for (const op of ops) {
    if (op.type === 'del') removed += op.n;
    if (op.type === 'ins') added += op.n;
  }
  return { removed, added };
}

export { join as _joinTokens };
