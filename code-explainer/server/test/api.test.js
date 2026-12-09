// Run with: npm test   (Node's built-in test runner; always uses demo mode)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, post } from '../test-utils.js';
import { SAMPLES } from '../samples.js';

let ctx;
before(async () => { ctx = await startServer({ maxCodeChars: 5000 }); });
after(async () => { await ctx.close(); });

test('GET /api/health reports demo mode without a key', async () => {
  const res = await fetch(ctx.base + '/api/health');
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body, { ok: true, mode: 'demo', model: null });
});

test('security headers are set and x-powered-by is hidden', async () => {
  const res = await fetch(ctx.base + '/api/health');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(res.headers.get('x-powered-by'), null);
});

test('GET /api/languages lists languages, levels and the size limit', async () => {
  const body = await (await fetch(ctx.base + '/api/languages')).json();
  assert.ok(body.languages.some((l) => l.id === 'python'));
  assert.deepEqual(body.levels.map((l) => l.id), ['eli5', 'beginner', 'intermediate', 'expert']);
  assert.equal(body.maxCodeChars, 5000);
});

test('GET /api/samples returns the example snippets', async () => {
  const { samples } = await (await fetch(ctx.base + '/api/samples')).json();
  assert.equal(samples.length, SAMPLES.length);
  for (const id of ['debounce', 'sql-join', 'python-decorator', 'regex', 'react-hook']) assert.ok(samples.some((s) => s.id === id), id);
});

test('POST /api/explain returns a full explanation for the debounce sample', async () => {
  const sample = SAMPLES.find((s) => s.id === 'debounce');
  const res = await post(ctx.base, '/api/explain', { code: sample.code, language: 'auto', level: 'beginner' });
  assert.equal(res.status, 200);
  const { explanation, meta, markdown } = await res.json();
  assert.equal(meta.mode, 'demo');
  assert.equal(meta.language, 'javascript');
  assert.equal(meta.detected, true);
  assert.match(explanation.summary, /debounce/i);
  assert.ok(explanation.steps.length >= 4);
  for (const s of explanation.steps) {
    assert.equal(s.lines.length, 2);
    assert.ok(s.lines[0] >= 1 && s.lines[1] >= s.lines[0] && s.lines[1] <= meta.lineCount, `bad range ${s.lines}`);
  }
  assert.ok(explanation.glossary.length > 0);
  assert.match(markdown, /^# Code explanation/);
  assert.match(markdown, /## Step-by-step walkthrough/);
});

test('the explanation is input-aware: different code gives different output', async () => {
  const a = await (await post(ctx.base, '/api/explain', { code: 'const total = items.reduce((s, i) => s + i.price, 0);', language: 'javascript', level: 'intermediate' })).json();
  const b = await (await post(ctx.base, '/api/explain', { code: 'def greet(name):\n    return f"Hello {name}"\n', language: 'python', level: 'intermediate' })).json();
  assert.notEqual(a.explanation.summary, b.explanation.summary);
  assert.match(JSON.stringify(b.explanation), /greet/);
  assert.match(JSON.stringify(a.explanation), /reduce/);
});

test('levels change the wording of the explanation', async () => {
  const code = SAMPLES.find((s) => s.id === 'python-decorator').code;
  const texts = {};
  for (const level of ['eli5', 'beginner', 'intermediate', 'expert']) {
    const body = await (await post(ctx.base, '/api/explain', { code, language: 'python', level })).json();
    texts[level] = body.explanation.whatItDoes;
  }
  assert.equal(new Set(Object.values(texts)).size, 4);
});

test('every sample explains successfully in every level', async () => {
  for (const s of SAMPLES) {
    for (const level of ['eli5', 'expert']) {
      const res = await post(ctx.base, '/api/explain', { code: s.code, language: s.language, level });
      assert.equal(res.status, 200, `${s.id}/${level}`);
      const { explanation } = await res.json();
      assert.ok(explanation.steps.length > 0, `${s.id} has steps`);
    }
  }
});

test('validation: empty, missing, wrong types and unknown values return 400 with a message', async () => {
  const cases = [
    [{}, /required/i],
    [{ code: '   ' }, /required/i],
    [{ code: 42 }, /required/i],
    [{ code: 'x = 1', language: 'klingon' }, /unknown language/i],
    [{ code: 'x = 1', level: 'wizard' }, /unknown level/i],
    [{ code: 'x'.repeat(5001) }, /too long/i],
  ];
  for (const [body, re] of cases) {
    const res = await post(ctx.base, '/api/explain', body);
    assert.equal(res.status, 400, JSON.stringify(body).slice(0, 40));
    assert.match((await res.json()).error, re);
  }
});

test('malformed JSON bodies get a clean 400 without a stack trace', async () => {
  const res = await post(ctx.base, '/api/explain', '{"code": ');
  assert.equal(res.status, 400);
  const text = await res.text();
  assert.match(text, /not valid JSON/i);
  assert.doesNotMatch(text, /at .*\.js:\d+/);
});

test('oversized request bodies are rejected with 413', async () => {
  const res = await post(ctx.base, '/api/explain', { code: 'x'.repeat(300_000) });
  assert.equal(res.status, 413);
});

test('POST /api/detect identifies languages', async () => {
  const cases = { 'SELECT id FROM users WHERE id = 1;': 'sql', 'def f():\n    return 1\n': 'python', 'package main\nfunc main() {}\n': 'go', '#!/bin/bash\necho hi\n': 'bash' };
  for (const [code, expected] of Object.entries(cases)) {
    const body = await (await post(ctx.base, '/api/detect', { code })).json();
    assert.equal(body.language, expected, code);
  }
  assert.equal((await post(ctx.base, '/api/detect', { code: 5 })).status, 400);
});

test('unknown API routes return JSON 404', async () => {
  const res = await fetch(ctx.base + '/api/nope');
  assert.equal(res.status, 404);
  assert.deepEqual(await res.json(), { error: 'Not found' });
});

test('rate limiter returns 429 with Retry-After when the limit is exceeded', async () => {
  const limited = await startServer({ rateLimit: { windowMs: 60_000, max: 2 } });
  try {
    const body = { code: 'x = 1', language: 'python' };
    assert.equal((await post(limited.base, '/api/explain', body)).status, 200);
    assert.equal((await post(limited.base, '/api/explain', body)).status, 200);
    const third = await post(limited.base, '/api/explain', body);
    assert.equal(third.status, 429);
    assert.ok(Number(third.headers.get('retry-after')) >= 1);
  } finally { await limited.close(); }
});

test('POST /api/explain trims trailing blank lines so line counts are honest', async () => {
  const res = await post(ctx.base, '/api/explain', { code: 'def add(a, b):\n    return a + b\n\n\n', language: 'python', level: 'beginner' });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.meta.lineCount, 2);
});
