// Run with: npm test   (Node's built-in test runner; always demo mode, no network)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

delete process.env.ANTHROPIC_API_KEY;
delete process.env.ANTHROPIC_AUTH_TOKEN;

const { createApp } = await import('./app.js');

let server, base, limited, limitedBase;

before(async () => {
  server = await new Promise((r) => { const s = createApp({ rateLimit: false }).listen(0, () => r(s)); });
  base = `http://localhost:${server.address().port}`;
  limited = await new Promise((r) => { const s = createApp({ rateLimit: { max: 2, windowMs: 60_000 } }).listen(0, () => r(s)); });
  limitedBase = `http://localhost:${limited.address().port}`;
});
after(() => { server.close(); limited.close(); });

const post = (body, url = base, raw = false) => fetch(`${url}/api/rewrite`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: raw ? body : JSON.stringify(body),
});

test('health reports demo mode without a key', async () => {
  const res = await fetch(`${base}/api/health`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.mode, 'demo');
  assert.equal(body.model, null);
  assert.deepEqual(body.modes, ['formal', 'casual', 'short', 'grammar']);
});

test('security headers are set and x-powered-by is hidden', async () => {
  const res = await fetch(`${base}/api/health`);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(res.headers.get('x-powered-by'), null);
});

test('POST /api/rewrite returns rewritten text and explained changes', async () => {
  const res = await post({ text: 'i recieved teh file and we dont have alot of time', mode: 'formal' });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.source, 'demo');
  assert.equal(body.mode, 'formal');
  assert.match(body.rewritten, /^I received the file and we do not have a lot of time\.$/);
  assert.ok(Array.isArray(body.changes) && body.changes.length >= 4);
  for (const c of body.changes) {
    assert.equal(typeof c.type, 'string');
    assert.equal(typeof c.reason, 'string');
  }
  assert.equal(typeof body.ms, 'number');
});

test('every mode is accepted', async () => {
  for (const mode of ['formal', 'casual', 'short', 'grammar']) {
    const res = await post({ text: 'We are going to utilize the tool in order to save time.', mode, intensity: 3, audience: 'executive' });
    assert.equal(res.status, 200, mode);
    assert.ok((await res.json()).rewritten.length > 0);
  }
});

test('short mode makes the text shorter', async () => {
  const text = 'I just wanted to let you know that I think we should basically move the meeting. I hope this email finds you well.';
  const body = await (await post({ text, mode: 'short' })).json();
  assert.ok(body.rewritten.length < text.length / 2);
});

test('validation: missing / empty / wrong-typed text gives 400', async () => {
  assert.equal((await post({ mode: 'formal' })).status, 400);
  assert.equal((await post({ text: '   ', mode: 'formal' })).status, 400);
  assert.equal((await post({ text: 42, mode: 'formal' })).status, 400);
  assert.equal((await post([1, 2])).status, 400);
});

test('validation: bad mode / intensity / audience give clear messages', async () => {
  const a = await post({ text: 'hello', mode: 'pirate' });
  assert.equal(a.status, 400);
  assert.match((await a.json()).error, /mode/);
  const b = await post({ text: 'hello', mode: 'short', intensity: 9 });
  assert.match((await b.json()).error, /intensity/);
  const c = await post({ text: 'hello', mode: 'short', audience: 'aliens' });
  assert.match((await c.json()).error, /audience/);
});

test('validation: text over the limit gives 400, oversized body gives 413', async () => {
  const long = await post({ text: 'a '.repeat(5000), mode: 'grammar' });
  assert.equal(long.status, 400);
  assert.match((await long.json()).error, /too long/);
  const huge = await post({ text: 'a'.repeat(300_000), mode: 'grammar' });
  assert.equal(huge.status, 413);
});

test('malformed JSON gives 400 without a stack trace', async () => {
  const res = await post('{"text": ', base, true);
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.match(body.error, /JSON/);
  assert.equal(JSON.stringify(body).includes('at '), false);
});

test('unknown API routes give a JSON 404', async () => {
  const res = await fetch(`${base}/api/nope`);
  assert.equal(res.status, 404);
  assert.deepEqual(await res.json(), { error: 'Not found' });
});

test('per-IP rate limit returns 429 with Retry-After', async () => {
  const body = { text: 'hello world', mode: 'grammar' };
  assert.equal((await post(body, limitedBase)).status, 200);
  assert.equal((await post(body, limitedBase)).status, 200);
  const third = await post(body, limitedBase);
  assert.equal(third.status, 429);
  assert.ok(Number(third.headers.get('retry-after')) >= 1);
  assert.match((await third.json()).error, /Too many requests/);
  // the health endpoint is not rate limited
  assert.equal((await fetch(`${limitedBase}/api/health`)).status, 200);
});

test('non-English input returns the text unchanged plus a notice the UI can show', async () => {
  const text = 'Bonjour, je voudrais savoir si vous pouvez venir demain à la réunion avec nous.';
  const body = await (await post({ text, mode: 'formal' })).json();
  assert.equal(body.rewritten, text);
  assert.deepEqual(body.changes, []);
  assert.match(body.notice, /only understands English/);
  assert.equal(body.source, 'demo');
});
