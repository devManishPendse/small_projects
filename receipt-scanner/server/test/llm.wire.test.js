// Wire-level test of the live-Claude path. The REAL @anthropic-ai/sdk client talks over real HTTP to a local
// stand-in for the Messages API, so we verify what actually goes on the wire (URL, auth + beta headers, JSON body,
// base64 image block, JSON schema) and how real SDK responses and HTTP errors are parsed and mapped.
// No API key, no network. It cannot prove the model's answers are accurate; it proves the plumbing is correct.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

delete process.env.ANTHROPIC_API_KEY;
delete process.env.ANTHROPIC_AUTH_TOKEN;
delete process.env.CLAUDE_FALLBACK;
delete process.env.CLAUDE_MODEL;

const { scanReceipt, RECEIPT_SCHEMA } = await import('../llm.js');
process.env.CLAUDE_MODEL = 'claude-haiku-5-5';
const haiku = await import('../llm.js?haiku'); // separate module instance: MODEL is read at import time
delete process.env.CLAUDE_MODEL;
const Anthropic = (await import('@anthropic-ai/sdk')).default;

const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 1)]);
const good = {
  is_receipt: true, merchant: 'Wire Cafe', date: '2026-11-20', currency: 'usd', payment_method: 'Visa', category: 'Dining',
  items: [{ description: 'Latte', quantity: 2, unit_price: 4.5, total: 9 }], subtotal: 9, tax: 0.75, tip: 2, total: 11.75, confidence: 0.9, notes: '',
};
const messageBody = (content, extra = {}) => ({
  id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_reason: 'end_turn', stop_sequence: null,
  content, usage: { input_tokens: 10, output_tokens: 10 }, ...extra,
});

let server, baseURL;
let requests = [];
let respond = () => ({ status: 200, body: messageBody([{ type: 'text', text: JSON.stringify(good) }]) });

before(async () => {
  server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      let body = null;
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { /* leave null */ }
      requests.push({ method: req.method, url: req.url, headers: req.headers, body });
      const { status, body: out } = respond(body);
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(out));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  baseURL = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

// maxRetries: 0 keeps error-path tests fast; the app's own client keeps the SDK default retries.
const sdk = () => new Anthropic({ apiKey: 'sk-ant-test-key-1234', baseURL, maxRetries: 0 });
const scan = (llm = { scanReceipt }) => llm.scanReceipt({ buffer: jpeg, mime: 'image/jpeg', filename: 'x.jpg' }, { anthropic: sdk() });

test('Opus path: beta endpoint, auth + beta headers, image block, json_schema, fallbacks on the wire', async () => {
  requests = [];
  const r = await scan();
  assert.equal(r.mode, 'claude');
  assert.equal(r.extraction.merchant, 'Wire Cafe');
  assert.equal(r.extraction.currency, 'USD');
  assert.equal(r.extraction.total, 11.75);

  assert.equal(requests.length, 1);
  const q = requests[0];
  assert.equal(q.method, 'POST');
  assert.equal(new URL(q.url, baseURL).pathname, '/v1/messages');
  // This SDK version sends the key as a Bearer token; older ones use x-api-key. Accept either.
  assert.ok(q.headers['x-api-key'] === 'sk-ant-test-key-1234' || q.headers.authorization === 'Bearer sk-ant-test-key-1234', 'API key is sent');
  assert.ok(q.headers['anthropic-version']);
  assert.match(q.headers['anthropic-beta'], /server-side-fallback-2026-07-01/);

  const b = q.body;
  assert.equal(b.model, 'claude-opus-5-5');
  assert.equal(b.max_tokens, 16000);
  assert.equal(b.fallbacks, 'default');
  assert.equal(b.betas, undefined, 'betas belongs in the header, not the body');
  assert.equal(b.stream, undefined);
  assert.equal(typeof b.system, 'string');
  assert.ok(['low', 'medium', 'high'].includes(b.output_config.effort));
  assert.equal(b.output_config.format.type, 'json_schema');
  assert.deepEqual(b.output_config.format.schema, RECEIPT_SCHEMA);
  assert.equal(b.messages.length, 1);
  assert.equal(b.messages[0].role, 'user');
  const [img, txt] = b.messages[0].content;
  assert.deepEqual(img, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpeg.toString('base64') } });
  assert.equal(txt.type, 'text');
});

test('Haiku path: plain messages endpoint with no beta header and no fallbacks', async () => {
  requests = [];
  const r = await scan(haiku);
  assert.equal(r.mode, 'claude');
  const q = requests[0];
  assert.equal(q.body.model, 'claude-haiku-5-5');
  assert.equal(q.body.fallbacks, undefined);
  assert.ok(!q.headers['anthropic-beta']);
  assert.equal(q.body.output_config.format.type, 'json_schema');
});

test('thinking blocks before the JSON are ignored; only text blocks are parsed', async () => {
  respond = () => ({
    status: 200,
    body: messageBody([{ type: 'thinking', thinking: 'hmm', signature: 'sig' }, { type: 'text', text: JSON.stringify(good) }]),
  });
  const r = await scan();
  assert.equal(r.extraction.merchant, 'Wire Cafe');
});

test('stop reasons and bad bodies from the real SDK map to friendly errors', async () => {
  const cases = [
    [messageBody([{ type: 'text', text: '' }], { stop_reason: 'refusal' }), 422, 'refused'],
    [messageBody([{ type: 'text', text: '{"merchant":' }], { stop_reason: 'max_tokens' }), 422, 'too_long'],
    [messageBody([{ type: 'text', text: 'not json' }]), 502, 'bad_model_output'],
    [messageBody([{ type: 'text', text: JSON.stringify({ ...good, is_receipt: false }) }]), 422, 'not_a_receipt'],
  ];
  for (const [body, status, code] of cases) {
    respond = () => ({ status: 200, body });
    await assert.rejects(scan(), (e) => e.status === status && e.code === code, code);
  }
});

test('real HTTP errors from the API map through the real SDK error classes and never leak the key', async () => {
  const cases = [
    [401, 'authentication_error', 502, 'auth'],
    [403, 'permission_error', 502, 'permission'],
    [404, 'not_found_error', 502, 'model_not_found'],
    [400, 'invalid_request_error', 422, 'bad_request'],
    [429, 'rate_limit_error', 429, 'upstream_rate_limited'],
    [529, 'overloaded_error', 503, 'overloaded'],
    [500, 'api_error', 502, 'upstream'],
  ];
  for (const [httpStatus, type, status, code] of cases) {
    respond = () => ({ status: httpStatus, body: { type: 'error', error: { type, message: 'boom sk-ant-test-key-1234' } } });
    await assert.rejects(scan(), (e) => {
      assert.equal(e.status, status, `${httpStatus} -> status`);
      assert.equal(e.code, code, `${httpStatus} -> code`);
      assert.ok(!e.message.includes('sk-ant'), 'message must not contain the key');
      return true;
    });
  }
});

test('an unreachable API maps to a network error', async () => {
  const dead = new Anthropic({ apiKey: 'sk-ant-test-key-1234', baseURL: 'http://127.0.0.1:1', maxRetries: 0 });
  await assert.rejects(
    scanReceipt({ buffer: jpeg, mime: 'image/jpeg', filename: 'x.jpg' }, { anthropic: dead }),
    (e) => e.code === 'network' && e.status === 502,
  );
});
