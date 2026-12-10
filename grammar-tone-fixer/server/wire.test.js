// Wire-level test of the live-Claude path. Unlike live.test.js (fake SDK client), this uses the REAL
// @anthropic-ai/sdk and only replaces `fetch`, so it verifies what actually goes over HTTP: URL, headers
// (including the beta header), the JSON body, response parsing and the real SDK error classes.
// No network and no real key are involved.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.ANTHROPIC_API_KEY = 'sk-ant-test-not-a-real-key';
process.env.CLAUDE_MODEL = 'claude-opus-5-5';
process.env.CLAUDE_EFFORT = 'low';
delete process.env.CLAUDE_FALLBACKS;

const Anthropic = (await import('@anthropic-ai/sdk')).default;
const llm = await import('./llm.js');
const { createApp } = await import('./app.js');

const sent = []; // { url, method, headers, body, signal }
let handler; // (req) => Response | Promise<Response>
const fakeFetch = async (url, init) => {
  const headers = Object.fromEntries(new Headers(init.headers).entries());
  const req = { url: String(url), method: init.method, headers, body: init.body ? JSON.parse(init.body) : null, signal: init.signal };
  sent.push(req);
  return handler(req);
};
llm.__setClientForTests(new Anthropic({ apiKey: 'sk-ant-test-not-a-real-key', fetch: fakeFetch, maxRetries: 0 }));

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const message = (obj, extra = {}) => ({
  id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_reason: 'end_turn', stop_sequence: null,
  content: [{ type: 'text', text: JSON.stringify(obj) }], usage: { input_tokens: 10, output_tokens: 10 }, ...extra,
});
const apiError = (type, msg) => ({ type: 'error', error: { type, message: msg } });

let server, base;
before(async () => {
  server = await new Promise((r) => { const s = createApp({ rateLimit: false }).listen(0, () => r(s)); });
  base = `http://localhost:${server.address().port}`;
});
after(() => server.close());
const post = (body) => fetch(`${base}/api/rewrite`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

test('primary request: endpoint, beta header, auth headers and request body', async () => {
  sent.length = 0;
  handler = () => json(200, message({ rewritten: 'We will meet on Friday.', changes: [{ type: 'tone', before: 'gonna', after: 'will', reason: 'Replaced slang' }] }));
  const res = await post({ text: 'we gonna meet friday', mode: 'formal', intensity: 3, audience: 'executive' });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.source, 'claude');
  assert.equal(body.rewritten, 'We will meet on Friday.');
  assert.equal(sent.length, 1);
  const r = sent[0];
  assert.equal(r.method, 'POST');
  assert.equal(new URL(r.url).pathname, '/v1/messages');
  assert.equal(new URL(r.url).search, '', 'the beta is selected by the anthropic-beta header, not a query string');
  assert.match(r.headers.authorization ?? r.headers['x-api-key'] ?? '', /sk-ant-test-not-a-real-key/, 'the SDK sends the key as a credential header');
  assert.ok(r.headers['anthropic-version']);
  assert.match(r.headers['anthropic-beta'], /server-side-fallback-2026-07-01/);
  assert.equal(r.body.model, 'claude-opus-5-5');
  assert.equal(r.body.fallbacks, 'default');
  assert.equal(r.body.betas, undefined, 'betas belong in the header, not the body');
  assert.equal(r.body.output_config.effort, 'low');
  assert.equal(r.body.output_config.format.type, 'json_schema');
  assert.deepEqual(r.body.output_config.format.schema.required, ['rewritten', 'changes']);
  assert.equal(r.body.output_config.format.schema.additionalProperties, false);
  assert.equal(r.body.thinking, undefined);
  assert.equal(r.body.temperature, undefined);
  assert.ok(r.body.max_tokens >= 4096);
  assert.equal(r.body.messages.length, 1);
  assert.match(r.body.messages[0].content, /<text>\nwe gonna meet friday\n<\/text>/);
  assert.match(r.body.system, /PolishPen/);
});

test('a 400 on the beta request is retried once on the stable endpoint without the beta header', async () => {
  sent.length = 0;
  handler = (req) => (req.headers['anthropic-beta']
    ? json(400, apiError('invalid_request_error', 'unsupported beta'))
    : json(200, message({ rewritten: 'Hi.', changes: [] })));
  const res = await post({ text: 'hi', mode: 'grammar' });
  assert.equal(res.status, 200);
  assert.equal(sent.length, 2);
  assert.equal(new URL(sent[1].url).pathname, '/v1/messages');
  assert.equal(sent[1].headers['anthropic-beta'], undefined);
  assert.equal(sent[1].body.fallbacks, undefined);
  assert.equal(sent[1].body.output_config.format.type, 'json_schema');
});

test('a response served by a fallback model (extra "fallback" block) is parsed', async () => {
  handler = () => json(200, message({ rewritten: 'Hi there.', changes: [] }, {
    content: [
      { type: 'fallback', from: { model: 'claude-opus-5-5' }, to: { model: 'claude-sonnet-5-5' } },
      { type: 'text', text: JSON.stringify({ rewritten: 'Hi there.', changes: [] }) },
    ],
  }));
  const res = await post({ text: 'hi there', mode: 'grammar' });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).rewritten, 'Hi there.');
});

test('real HTTP error statuses map to friendly messages (and never leak the key)', async () => {
  const cases = [
    [401, 'authentication_error', 502, /API key was rejected/],
    [403, 'permission_error', 502, /not allowed to use the selected model/],
    [404, 'not_found_error', 502, /model was not found/],
    [429, 'rate_limit_error', 429, /rate limiting/],
    [500, 'api_error', 502, /Claude API error \(500\)/],
    [529, 'overloaded_error', 502, /Claude API error \(529\)/],
  ];
  for (const [status, type, want, re] of cases) {
    handler = () => json(status, apiError(type, 'details with sk-ant-secret'));
    const res = await post({ text: 'hi', mode: 'grammar' });
    const body = await res.json();
    assert.equal(res.status, want, `status ${status}`);
    assert.match(body.error, re);
    assert.equal(body.error.includes('sk-ant'), false);
  }
});

test('refusal, truncation and malformed JSON map to 422 / 502', async () => {
  handler = () => json(200, message({}, { stop_reason: 'refusal', content: [] }));
  assert.equal((await post({ text: 'hi', mode: 'grammar' })).status, 422);
  handler = () => json(200, message({}, { stop_reason: 'max_tokens', content: [{ type: 'text', text: '{"rewritten":"x' }] }));
  assert.equal((await post({ text: 'hi', mode: 'grammar' })).status, 502);
  handler = () => json(200, message({}, { content: [{ type: 'text', text: 'definitely not json' }] }));
  assert.equal((await post({ text: 'hi', mode: 'grammar' })).status, 502);
});

test('the abort signal reaches fetch: a client disconnect cancels the upstream request', async () => {
  let started;
  const seen = new Promise((r) => { started = r; });
  handler = (req) => new Promise((_, reject) => {
    started(req.signal);
    req.signal.addEventListener('abort', () => reject(req.signal.reason ?? new Error('aborted')));
  });
  const ctl = new AbortController();
  const pending = llm.rewrite({ text: 'hello there', mode: 'grammar', intensity: 2, audience: 'general' }, ctl.signal);
  const upstream = await seen;
  assert.equal(upstream.aborted, false);
  ctl.abort();
  await assert.rejects(pending);
  assert.equal(upstream.aborted, true);
});
