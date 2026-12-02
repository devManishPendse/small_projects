// Run with: npm test  (Node's built-in test runner; always uses demo mode)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

delete process.env.ANTHROPIC_API_KEY;
delete process.env.ANTHROPIC_AUTH_TOKEN;

const { createApp } = await import('../app.js');

let server, base;
before(async () => {
  const app = createApp({ rateLimit: { max: 0 }, clientDist: null });
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://localhost:${server.address().port}`;
});
after(() => server.close());

const post = (body, raw = false) =>
  fetch(`${base}/api/quizzes`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: raw ? body : JSON.stringify(body) });

test('health reports demo mode and security headers are set', async () => {
  const res = await fetch(`${base}/api/health`);
  const body = await res.json();
  assert.deepEqual(body, { ok: true, mode: 'demo', model: null });
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(res.headers.get('x-powered-by'), null);
});

test('GET /api/topics lists the six demo topics and limits', async () => {
  const body = await (await fetch(`${base}/api/topics`)).json();
  assert.equal(body.topics.length, 6);
  assert.ok(body.topics.every((t) => t.questions >= 12));
  assert.deepEqual([body.limits.minCount, body.limits.maxCount], [3, 20]);
});

test('GET /api/topics/match answers 200 for known and unknown topics (no failed request for the UI)', async () => {
  const hit = await fetch(`${base}/api/topics/match?q=${encodeURIComponent('javascrpit basics')}`);
  assert.equal(hit.status, 200);
  const hitBody = await hit.json();
  assert.equal(hitBody.matched, true);
  assert.equal(hitBody.topic, 'JavaScript');
  for (const q of ['quantum basket weaving', '', '   ']) {
    const miss = await fetch(`${base}/api/topics/match?q=${encodeURIComponent(q)}`);
    assert.equal(miss.status, 200);
    const body = await miss.json();
    assert.equal(body.matched, false);
    assert.match(body.message, /Demo mode only knows these topics/);
    assert.equal(body.suggestions.length, 6);
  }
  assert.equal((await fetch(`${base}/api/topics/match`)).status, 200);
  // the generation endpoint keeps its own 422 contract for direct API callers
  assert.equal((await post({ topic: 'quantum basket weaving', difficulty: 'easy', count: 5 })).status, 422);
});

test('GET /api/topics exposes the minimum source length', async () => {
  const { limits } = await (await fetch(`${base}/api/topics`)).json();
  assert.equal(limits.minSourceChars, 60);
});

test('POST /api/quizzes returns a valid, shuffled quiz for a known topic', async () => {
  const res = await post({ topic: 'JavaScript', difficulty: 'medium', count: 10, seed: 11 });
  assert.equal(res.status, 201);
  const quiz = await res.json();
  assert.equal(quiz.questions.length, 10);
  assert.equal(quiz.source, 'demo-bank');
  assert.equal(quiz.difficulty, 'medium');
  for (const q of quiz.questions) {
    assert.equal(q.options.length, 4);
    assert.equal(new Set(q.options.map((o) => o.toLowerCase())).size, 4);
    assert.ok(Number.isInteger(q.answerIndex) && q.answerIndex >= 0 && q.answerIndex < 4);
    assert.ok(q.explanation.length > 5);
  }
  assert.ok(new Set(quiz.questions.map((q) => q.answerIndex)).size >= 2, 'answers are not all in one slot');
});

test('POST /api/quizzes builds cloze questions from pasted source text', async () => {
  const sourceText = 'The Moon orbits Earth at an average distance of 384,400 kilometres. Apollo 11 landed on the Moon in 1969, and Neil Armstrong was the first person to walk on its surface. The lunar gravity is about one sixth of the gravity on Earth. Tides on our planet are caused mainly by the gravitational pull of the Moon.';
  const res = await post({ topic: 'Moon', sourceText, difficulty: 'easy', count: 4, seed: 1 });
  assert.equal(res.status, 201);
  const quiz = await res.json();
  assert.equal(quiz.source, 'demo-cloze');
  assert.ok(quiz.questions.length >= 3);
  assert.ok(quiz.questions.every((q) => q.question.includes('_____')));
});

test('validation errors return 400 with a clear message', async () => {
  for (const [body, re] of [
    [{}, /topic or paste/],
    [{ topic: 'JS', count: 1 }, /between 3 and 20/],
    [{ topic: 'JS', difficulty: 'extreme' }, /Difficulty/],
    [{ topic: 'x'.repeat(300) }, /too long/],
    [{ sourceText: 'x'.repeat(25000) }, /Source text is too long/],
  ]) {
    const res = await post(body);
    assert.equal(res.status, 400, JSON.stringify(body).slice(0, 40));
    const json = await res.json();
    assert.match(json.error, re);
    assert.equal(json.code, 'invalid_request');
  }
});

test('malformed JSON and oversized bodies are handled by the central error handler', async () => {
  const bad = await post('{not json', true);
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).code, 'invalid_json');
  const huge = await post(JSON.stringify({ topic: 'JS', sourceText: 'x'.repeat(300_000) }), true);
  assert.equal(huge.status, 413);
  assert.ok(!JSON.stringify(await huge.json()).includes('node_modules'), 'no stack traces');
});

test('unknown demo topic -> 422 with suggestions; unknown API route -> 404', async () => {
  const res = await post({ topic: 'Medieval cooking', difficulty: 'easy', count: 5 });
  assert.equal(res.status, 422);
  const body = await res.json();
  assert.equal(body.code, 'unknown_topic');
  assert.ok(body.suggestions.includes('JavaScript'));
  const nf = await fetch(`${base}/api/nope`);
  assert.equal(nf.status, 404);
});

test('rate limiter returns 429 with Retry-After once the limit is exceeded', async () => {
  const app = createApp({ rateLimit: { max: 2, windowMs: 60_000 }, clientDist: null });
  const srv = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  try {
    const url = `http://localhost:${srv.address().port}/api/quizzes`;
    const go = () => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ topic: 'Python', count: 3 }) });
    assert.equal((await go()).status, 201);
    assert.equal((await go()).status, 201);
    const third = await go();
    assert.equal(third.status, 429);
    assert.ok(Number(third.headers.get('retry-after')) > 0);
  } finally {
    srv.close();
  }
});

test('generator failures become friendly JSON errors without leaking details', async () => {
  const app = createApp({
    rateLimit: { max: 0 }, clientDist: null,
    generate: async () => { throw new Error('secret stack detail sk-ant-12345'); },
  });
  const srv = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  try {
    const res = await fetch(`http://localhost:${srv.address().port}/api/quizzes`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ topic: 'Python' }),
    });
    assert.equal(res.status, 502);
    const text = await res.text();
    assert.ok(!text.includes('sk-ant'));
    assert.match(JSON.parse(text).error, /Something went wrong/);
  } finally {
    srv.close();
  }
});

test('static hosting: SPA routes get index.html, but missing files and /api paths are real 404s', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quizforge-dist-'));
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>x</title>');
  const app = createApp({ rateLimit: { max: 0 }, clientDist: dir });
  const srv = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const b = `http://localhost:${srv.address().port}`;
  try {
    assert.equal((await fetch(`${b}/some/route`)).status, 200);
    assert.equal((await fetch(`${b}/assets/missing.js`)).status, 404);
    assert.equal((await fetch(`${b}/.env`)).status, 404);
    const api = await fetch(`${b}/api/nope`);
    assert.equal(api.status, 404);
    assert.equal((await api.json()).code, 'not_found');
  } finally {
    srv.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
