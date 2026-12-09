// Regression tests: adversarial input must never stall the (single-threaded) server.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../test-utils.js';
import { detectLanguage } from '../languages.js';
import { explainDemo } from '../demo/index.js';
import { explain } from '../explain.js';

const rep = (s, n) => s.repeat(Math.ceil(n / s.length)).slice(0, n);
const timed = (fn) => { const t = Date.now(); const out = fn(); return { out, ms: Date.now() - t }; };
const BUDGET_MS = 1200; // generous: these used to take 2s to several minutes

test('detectLanguage stays fast on a huge single-line blob', () => {
  for (const code of [rep('x', 29000), 'x = [' + '1,'.repeat(14000) + ']', rep('a, ', 29000)]) {
    const { ms } = timed(() => detectLanguage(code));
    assert.ok(ms < 300, `detect took ${ms}ms`);
  }
});

test('demo engine: nested unclosed regex groups are bounded', () => {
  const { out, ms } = timed(() => explainDemo({ code: rep('[a-z]+(', 29000), language: 'regex', level: 'beginner' }));
  assert.ok(ms < BUDGET_MS, `took ${ms}ms`);
  assert.match(out.bugs.map((b) => b.text).join(' '), /only analysed the first/);
});

test('demo engine: thousands of one-line SQL statements are bounded', () => {
  const { ms } = timed(() => explainDemo({ code: rep('x=1;', 29000), language: 'sql', level: 'beginner' }));
  assert.ok(ms < BUDGET_MS, `took ${ms}ms`);
});

test('demo engine: a very long dotted identifier in Java is bounded', () => {
  const { ms } = timed(() => explainDemo({ code: rep('a.b.c.', 29000), language: 'java', level: 'beginner' }));
  assert.ok(ms < BUDGET_MS, `took ${ms}ms`);
});

test('demo engine: a huge single line of open parentheses is fast in every brace language', () => {
  for (const language of ['javascript', 'typescript', 'java', 'go', 'rust', 'csharp', 'cpp']) {
    const { ms } = timed(() => explainDemo({ code: '('.repeat(29000), language, level: 'beginner' }));
    assert.ok(ms < 400, `${language} took ${ms}ms`);
  }
});

test('demo engine: thousands of nested unclosed brackets on separate lines stay near-linear', () => {
  for (const code of ['(\n'.repeat(14500), '{\n'.repeat(14500), 'f(\n'.repeat(9000), 'if (x) {\n'.repeat(3300)]) {
    const { ms } = timed(() => explainDemo({ code, language: 'javascript', level: 'beginner' }));
    assert.ok(ms < 800, `took ${ms}ms`);
  }
});

test('demo engine: repeated tokens that used to backtrack quadratically are now bounded', () => {
  const cases = [
    ['html', '-'], ['css', '-'], ['html', '<a'], ['html', '<a>'], ['regex', '['], ['python', '[a for a in'],
    ['java', 'new '], ['csharp', 'async '], ['cpp', 'new '], ['bash', 'if (a) {\n'], ['bash', 'if x; then\n'],
    ['javascript', 'useEffect('], ['javascript', '"a":1,'], ['json', '"a":1,'], ['json', '{"a":1,'],
  ];
  for (const [language, token] of cases) {
    const code = rep(token, 29000);
    const { ms } = timed(() => explainDemo({ code, language, level: 'beginner' }));
    assert.ok(ms < 500, `${language} ${JSON.stringify(token)} took ${ms}ms`);
  }
});

test('demo steps never point at trailing blank lines', async () => {
  const r = await explain({ code: 'def add(a, b):\n    return a + b\n\n\n', language: 'python', level: 'beginner' });
  assert.ok(r.explanation.steps.every((s) => !s.lines || s.lines[1] <= 2));
});
