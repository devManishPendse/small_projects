// Exercises the live-Claude code path with a fake SDK client (no network, no real key).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.ANTHROPIC_API_KEY = 'sk-ant-test-not-a-real-key';
process.env.CLAUDE_MODEL = 'claude-opus-5-5';
process.env.CLAUDE_EFFORT = 'low';

const Anthropic = (await import('@anthropic-ai/sdk')).default;
const llm = await import('./llm.js');
const { createApp } = await import('./app.js');

const calls = [];
let reply;
const fake = {
  beta: { messages: { create: async (params, opts) => { calls.push({ api: 'beta', params, opts }); return typeof reply === 'function' ? reply(params) : reply; } } },
  messages: { create: async (params, opts) => { calls.push({ api: 'stable', params, opts }); return typeof reply === 'function' ? reply(params) : reply; } },
};
llm.__setClientForTests(fake);

let server, base;
before(async () => {
  server = await new Promise((r) => { const s = createApp({ rateLimit: false }).listen(0, () => r(s)); });
  base = `http://localhost:${server.address().port}`;
});
after(() => server.close());

const ok = (obj, extra = {}) => ({ stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: JSON.stringify(obj) }], ...extra });
const post = (body) => fetch(`${base}/api/rewrite`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

test('health switches to claude mode and exposes the model, never the key', async () => {
  const body = await (await fetch(`${base}/api/health`)).json();
  assert.equal(body.mode, 'claude');
  assert.equal(body.model, 'claude-opus-5-5');
  assert.equal(JSON.stringify(body).includes('sk-ant'), false);
});

test('sends a structured-output request with effort, schema and the user text', async () => {
  calls.length = 0;
  reply = ok({ rewritten: 'We will meet on Friday.', changes: [{ type: 'tone', before: 'gonna', after: 'will', reason: 'Replaced slang' }] });
  const res = await post({ text: 'we gonna meet friday', mode: 'formal', intensity: 3, audience: 'executive' });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.source, 'claude');
  assert.equal(body.rewritten, 'We will meet on Friday.');
  assert.deepEqual(body.changes, [{ type: 'tone', before: 'gonna', after: 'will', reason: 'Replaced slang' }]);
  const { params } = calls[0];
  assert.equal(params.model, 'claude-opus-5-5');
  assert.equal(params.output_config.effort, 'low');
  assert.equal(params.output_config.format.type, 'json_schema');
  assert.deepEqual(params.output_config.format.schema.required, ['rewritten', 'changes']);
  assert.equal(params.thinking, undefined);
  assert.match(params.messages[0].content, /<text>\nwe gonna meet friday\n<\/text>/);
  assert.match(params.messages[0].content, /FORMAL/);
  assert.match(params.messages[0].content, /executive/);
});

test('uses the server-side refusal fallback beta by default', async () => {
  calls.length = 0;
  reply = ok({ rewritten: 'Hi.', changes: [] });
  await post({ text: 'hi', mode: 'grammar' });
  assert.equal(calls[0].api, 'beta');
  assert.deepEqual(calls[0].params.betas, ['server-side-fallback-2026-07-01']);
  assert.equal(calls[0].params.fallbacks, 'default');
});

test('falls back to the stable endpoint when the beta is rejected', async () => {
  calls.length = 0;
  let first = true;
  reply = () => {
    if (first) { first = false; throw new Anthropic.BadRequestError(400, { error: { message: 'bad beta' } }, 'bad beta', new Headers()); }
    return ok({ rewritten: 'Hi.', changes: [] });
  };
  const res = await post({ text: 'hi', mode: 'grammar' });
  assert.equal(res.status, 200);
  assert.deepEqual(calls.map((c) => c.api), ['beta', 'stable']);
});

test('refusals map to 422 with a friendly message', async () => {
  reply = { stop_reason: 'refusal', content: [] };
  const res = await post({ text: 'hi', mode: 'grammar' });
  assert.equal(res.status, 422);
  assert.match((await res.json()).error, /declined/);
});

test('unusable model output maps to 502', async () => {
  reply = { stop_reason: 'end_turn', content: [{ type: 'text', text: 'not json at all' }] };
  const res = await post({ text: 'hi', mode: 'grammar' });
  assert.equal(res.status, 502);
  reply = { stop_reason: 'max_tokens', content: [{ type: 'text', text: '{"rewritten":"x' }] };
  assert.equal((await post({ text: 'hi', mode: 'grammar' })).status, 502);
});

test('SDK errors become friendly messages without leaking details', async () => {
  reply = () => { throw new Anthropic.AuthenticationError(401, { error: { message: 'invalid x-api-key sk-ant-secret' } }, 'invalid', new Headers()); };
  const res = await post({ text: 'hi', mode: 'grammar' });
  const body = await res.json();
  assert.equal(res.status, 502);
  assert.match(body.error, /API key was rejected/);
  assert.equal(body.error.includes('sk-ant'), false);
  reply = () => { throw new Anthropic.RateLimitError(429, { error: { message: 'slow down' } }, 'slow', new Headers()); };
  assert.equal((await post({ text: 'hi', mode: 'grammar' })).status, 429);
});

test('parseModelOutput tolerates prose around JSON and cleans the change list', () => {
  const out = llm.parseModelOutput({
    stop_reason: 'end_turn',
    content: [{ type: 'text', text: 'Here you go: {"rewritten":" Done. ","changes":[{"type":"zzz","before":"a","after":"b","reason":"r"},{"type":"tone","before":"x","after":"x","reason":"noop"}]}' }],
  });
  assert.equal(out.rewritten, 'Done.');
  assert.deepEqual(out.changes, [{ type: 'grammar', before: 'a', after: 'b', reason: 'r' }]);
});
