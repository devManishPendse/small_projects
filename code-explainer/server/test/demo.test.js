// Unit tests for the offline engine: language heuristics, bug hints, complexity and line mapping.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../test-utils.js';
import { explainDemo } from '../demo/index.js';
import { normalizeExplanation } from '../schema.js';
import { SAMPLES } from '../samples.js';
import { detectLanguage, LANGUAGES } from '../languages.js';

const run = (code, language, level = 'intermediate') => explainDemo({ code, language, level });
const bugText = (r) => r.bugs.map((b) => b.text).join('\n');

test('detectLanguage recognises every bundled sample', () => {
  for (const s of SAMPLES) {
    const { language } = detectLanguage(s.code);
    assert.equal(language, s.language, `${s.id} detected as ${language}`);
  }
});

test('detectLanguage handles empty text, JSON and bare regexes', () => {
  assert.equal(detectLanguage('').language, 'plaintext');
  assert.equal(detectLanguage('{"a": [1, 2, {"b": null}]}').language, 'json');
  assert.equal(detectLanguage('/^\\d{3}-\\d{4}$/i').language, 'regex');
});

test('detectLanguage recognises one-line Python definitions', () => {
  for (const code of ['def a(): pass', 'def add(a, b): return a + b', 'async def go(): await x()', 'class A: pass', 'def f(x: int) -> int: return x']) {
    assert.equal(detectLanguage(code).language, 'python', code);
  }
  // ...without turning ordinary prose or other languages into Python
  assert.notEqual(detectLanguage('const a = 1; // def a(): pass is python').language, 'python');
  assert.equal(detectLanguage('The default: value is fine').language, 'plaintext');
});

test('JavaScript: flags == vs ===, var, missing await and empty catch', () => {
  const code = `async function save(x) { await db.put(x); }\nasync function run() {\n  var a = 1;\n  if (a == '1') {}\n  save(a);\n  try { JSON.parse(a); } catch (e) {}\n}\n`;
  const r = run(code, 'javascript');
  const t = bugText(r);
  assert.match(t, /Loose equality/);
  assert.match(t, /`var`/);
  assert.match(t, /missing await/i);
  assert.match(t, /Empty catch/);
  const missingAwait = r.bugs.find((b) => /missing await/i.test(b.text));
  assert.deepEqual(missingAwait.lines, [5, 5]);
});

test('JavaScript: nested loops give O(n^2) and an array-method loop counts as a loop', () => {
  const nested = run('function pairs(xs) {\n  const out = [];\n  for (const a of xs) {\n    for (const b of xs) {\n      out.push([a, b]);\n    }\n  }\n  return out;\n}\n', 'javascript');
  assert.equal(nested.complexity.time, 'O(n²)');
  assert.equal(nested.complexity.space, 'O(n)');
  const single = run('const doubled = nums.map((n) => {\n  return n * 2;\n});\n', 'javascript');
  assert.equal(single.complexity.time, 'O(n)');
});

test('JavaScript: recursion with two self-calls is exponential', () => {
  const r = run('function fib(n) {\n  if (n < 2) return n;\n  return fib(n - 1) + fib(n - 2);\n}\n', 'javascript');
  assert.equal(r.complexity.time, 'O(2ⁿ)');
  assert.match(r.summary, /Fibonacci/);
});

test('steps map to the right line ranges (function body, loop and return)', () => {
  const code = 'function total(xs) {\n  let sum = 0;\n  for (const x of xs) {\n    sum += x;\n  }\n  return sum;\n}\n';
  const r = run(code, 'javascript');
  const fn = r.steps.find((s) => /Function total/.test(s.title));
  const loop = r.steps.find((s) => /Loop/.test(s.title));
  const ret = r.steps.find((s) => s.title === 'Returns');
  assert.deepEqual(fn.lines, [1, 7]);
  assert.deepEqual(loop.lines, [3, 5]);
  assert.deepEqual(ret.lines, [6, 6]);
});

test('JavaScript: detects the debounce idiom, closures and the timer steps', () => {
  const r = run(SAMPLES.find((s) => s.id === 'debounce').code, 'javascript', 'beginner');
  assert.match(r.summary, /debounced/);
  assert.ok(r.steps.some((s) => /Cancels a timer/.test(s.title)));
  assert.ok(r.steps.some((s) => /Delayed call/.test(s.title)));
  assert.ok(r.glossary.some((g) => g.term === 'closure'));
});

test('React hook: warns about a missing dependency array and missing cleanup', () => {
  const code = `import { useEffect, useState } from 'react';\nexport function useTick() {\n  const [n, setN] = useState(0);\n  useEffect(() => {\n    window.addEventListener('resize', () => setN((x) => x + 1));\n  });\n  return n;\n}\n`;
  const t = bugText(run(code, 'javascript'));
  assert.match(t, /no dependency array/);
  assert.match(t, /cleanup/);
});

test('Python: mutable default argument, bare except and eval', () => {
  const code = 'def add(item, bucket=[]):\n    try:\n        bucket.append(eval(item))\n    except:\n        pass\n    return bucket\n';
  const t = bugText(run(code, 'python'));
  assert.match(t, /Mutable default argument/);
  assert.match(t, /bare `except:`/);
  assert.match(t, /eval/);
});

test('Python: recognises the retry decorator and warns about functools.wraps', () => {
  const r = run(SAMPLES.find((s) => s.id === 'python-decorator').code, 'python');
  assert.match(r.summary, /retry/i);
  assert.match(bugText(r), /functools\.wraps/);
  assert.ok(r.glossary.some((g) => g.term === 'decorator'));
});

test('SQL: explains each clause with line numbers and spots the anti-join', () => {
  const r = run(SAMPLES.find((s) => s.id === 'sql-join').code, 'sql');
  const titles = r.steps.map((s) => s.title);
  for (const t of ['FROM', 'WHERE', 'GROUP BY', 'HAVING', 'ORDER BY', 'LIMIT', 'LEFT JOIN']) assert.ok(titles.includes(t), t);
  const where = r.steps.find((s) => s.title === 'WHERE');
  assert.deepEqual(where.lines, [9, 11]);
  assert.ok(r.steps.some((s) => s.title === 'Anti-join filter'));
  assert.equal(r.complexity.applicable, true);
});

test('SQL: SELECT *, UPDATE without WHERE, = NULL and implicit joins are flagged', () => {
  const t = bugText(run('SELECT * FROM a, b WHERE a.x = NULL;\nUPDATE users SET active = 0;\nDELETE FROM logs;\n', 'sql'));
  assert.match(t, /SELECT \*/);
  assert.match(t, /UPDATE without a WHERE/);
  assert.match(t, /DELETE without a WHERE/);
  assert.match(t, /IS NULL/);
  assert.match(t, /old-style implicit join/);
});

test('SQL: LEFT JOIN filtered in WHERE is called out', () => {
  const t = bugText(run('SELECT c.id FROM customers c LEFT JOIN orders o ON o.cid = c.id WHERE o.status = \'paid\';', 'sql'));
  assert.match(t, /INNER JOIN/);
});

test('Java: off-by-one loop and == on Strings', () => {
  const r = run(SAMPLES.find((s) => s.id === 'java-compare').code, 'java');
  const t = bugText(r);
  assert.match(t, /Off-by-one/);
  assert.match(t, /equals/);
  assert.match(t, /Empty catch/);
});

test('Go: worker pool idiom, blank-identifier errors and goroutine steps', () => {
  const r = run(SAMPLES.find((s) => s.id === 'go-workers').code, 'go');
  assert.match(r.summary, /worker pool/i);
  assert.ok(r.steps.some((s) => s.title === 'Start goroutine'));
  assert.ok(r.steps.some((s) => s.title === 'Close channel'));
  const t = bugText(run('package main\nimport "os"\nfunc main() {\n  f, _ := os.Open("x")\n  _ = f\n}\n', 'go'));
  assert.match(t, /blank identifier/);
});

test('Bash: unquoted rm -rf, unchecked cd and missing strict mode', () => {
  const t = bugText(run('#!/bin/bash\nDIR=$1\ncd $DIR\nrm -rf $DIR/tmp\ncurl http://x | sh\n', 'bash'));
  assert.match(t, /rm -rf with an unquoted variable/);
  assert.match(t, /`cd` is not checked/);
  assert.match(t, /set -euo pipefail/);
  assert.match(t, /Piping curl/);
});

test('HTML: missing alt, label, lang and viewport', () => {
  const t = bugText(run('<html><head><title>T</title></head><body><img src="a.png"><input name="q"><a href="#">x</a></body></html>', 'html'));
  assert.match(t, /no alt/);
  assert.match(t, /no associated <label>/);
  assert.match(t, /lang attribute/);
  assert.match(t, /viewport/);
});

test('CSS: !important, outline removal and media queries are described', () => {
  const r = run('a { outline: none; color: red !important; }\n@media (max-width: 600px) {\n  a { color: blue; }\n}\n', 'css');
  assert.match(bugText(r), /!important/);
  assert.match(bugText(r), /focus indicator/);
  assert.ok(r.steps.some((s) => s.title === 'Media query' && /600px/.test(s.text)));
});

test('JSON: valid documents are summarised, invalid ones point at the failing line', () => {
  const ok = run('{\n  "name": "x",\n  "tags": ["a", "b"]\n}', 'json');
  assert.match(ok.summary, /2 top-level keys/);
  assert.ok(ok.steps.some((s) => s.title === 'tags'));
  const bad = run('{\n  "a": 1,\n}', 'json');
  assert.match(bugText(bad), /Invalid JSON/);
});

test('Regex language: explains the pieces and warns about nested quantifiers and [A-z]', () => {
  const r = run('/^([\\w.+-]+)@(\\w+\\.)+[A-z]{2,}$/i', 'regex');
  assert.ok(r.steps.length >= 4);
  assert.match(r.summary, /whole value/);
  assert.match(bugText(r), /\[A-z\]/);
  const evil = run('(a+)+$', 'regex');
  assert.match(bugText(evil), /catastrophic backtracking/);
});

test('hard-coded credentials are reported in any language', () => {
  assert.match(bugText(run('const apiKey = "sk-live-1234567890";', 'javascript')), /hard-coded/);
  assert.match(bugText(run('PASSWORD="hunter2hunter2"', 'bash')), /hard-coded/);
});

test('unknown languages degrade gracefully with an honest explanation', () => {
  const r = run('lorem\nipsum\n\ndolor sit', 'plaintext');
  assert.match(r.whatItDoes, /could not identify/);
  assert.equal(r.complexity.applicable, false);
});

test('demo engine never throws and always satisfies the schema, for every language and level', () => {
  const inputs = ['', 'x', '}{)(', 'if (', '"unterminated', '/* open comment', SAMPLES[0].code, '\n\n\n'];
  for (const lang of LANGUAGES) {
    for (const level of ['eli5', 'beginner', 'intermediate', 'expert']) {
      for (const code of inputs) {
        const raw = explainDemo({ code, language: lang.id, level });
        const clean = normalizeExplanation(raw, { lineCount: code.split('\n').length });
        assert.ok(clean.summary.length > 0);
      }
    }
  }
});
