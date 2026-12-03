// Exercises the live-Claude code path with a fake Anthropic client (no network, no key needed).
import { test } from 'node:test';
import assert from 'node:assert/strict';

delete process.env.ANTHROPIC_API_KEY;
delete process.env.ANTHROPIC_AUTH_TOKEN;
delete process.env.CLAUDE_FALLBACK;

const { scanReceipt, extractWithClaude, RECEIPT_SCHEMA, ScanError, toScanError, hasApiKey } = await import('../llm.js');
const Anthropic = (await import('@anthropic-ai/sdk')).default;

const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 1)]);

function fakeClient(reply, seen = []) {
  const create = async (params, opts) => { seen.push({ params, opts }); return typeof reply === 'function' ? reply(params) : reply; };
  return { messages: { create }, beta: { messages: { create } } };
}
const text = (obj, extra = {}) => ({ stop_reason: 'end_turn', model: 'claude-opus-5-5', content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj) }], ...extra });

const good = {
  is_receipt: true, merchant: 'Test Cafe', date: '2026-11-20', currency: 'usd', payment_method: 'Visa ••1111', category: 'Dining',
  items: [{ description: 'Latte', quantity: 2, unit_price: 4.5, total: 9 }], subtotal: 9, tax: 0.75, tip: 2, total: 12.5, confidence: 0.9, notes: '',
};

test('demo mode is used when no API key is configured', async () => {
  assert.equal(hasApiKey(), false);
  const r = await scanReceipt({ buffer: jpeg, mime: 'image/jpeg', filename: 'receipt-cafe.jpg' });
  assert.equal(r.mode, 'demo');
  assert.equal(r.label, 'Demo extraction (sample data)');
  assert.equal(r.extraction.merchant, 'Corner Brew Café');
});

test('live path sends a base64 image block + JSON schema and validates the reply', async () => {
  const seen = [];
  const r = await scanReceipt({ buffer: jpeg, mime: 'image/jpeg', filename: 'x.jpg' }, { anthropic: fakeClient(text(good), seen) });
  assert.equal(r.mode, 'claude');
  assert.equal(r.extraction.currency, 'USD');
  assert.equal(r.extraction.total, 12.5);
  assert.equal(r.extraction.subtotal, 9);

  const { params } = seen[0];
  const img = params.messages[0].content[0];
  assert.equal(img.type, 'image');
  assert.equal(img.source.type, 'base64');
  assert.equal(img.source.media_type, 'image/jpeg');
  assert.equal(img.source.data, jpeg.toString('base64'));
  assert.equal(params.output_config.format.type, 'json_schema');
  assert.deepEqual(params.output_config.format.schema, RECEIPT_SCHEMA);
  assert.ok(['low', 'medium', 'high'].includes(params.output_config.effort));
  assert.deepEqual(params.betas, ['server-side-fallback-2026-07-01']);
  assert.equal(params.fallbacks, 'default');
  assert.equal(params.temperature, undefined);
});

test('the schema closes every object and requires every property', () => {
  const check = (s) => {
    if (s.type === 'object') {
      assert.equal(s.additionalProperties, false);
      assert.deepEqual([...s.required].sort(), Object.keys(s.properties).sort());
      Object.values(s.properties).forEach(check);
    }
    if (s.type === 'array') check(s.items);
  };
  check(RECEIPT_SCHEMA);
});

test('model arithmetic is never trusted: totals are recomputed and mismatches surface', async () => {
  const sloppy = { ...good, subtotal: 999, items: [{ description: 'Latte', quantity: 2, unit_price: 4.5, total: 9 }], total: 14 };
  const r = await scanReceipt({ buffer: jpeg, mime: 'image/jpeg' }, { anthropic: fakeClient(text(sloppy)) });
  assert.equal(r.extraction.subtotal, 9, 'subtotal is re-derived from the items');
  assert.equal(r.extraction.total, 14, 'printed total is preserved so the UI can flag the mismatch');
});

test('refusals, truncation, non-JSON and non-receipts become friendly ScanErrors', async () => {
  const run = (reply) => scanReceipt({ buffer: jpeg, mime: 'image/jpeg' }, { anthropic: fakeClient(reply) });
  await assert.rejects(run({ stop_reason: 'refusal', content: [] }), (e) => e instanceof ScanError && e.code === 'refused' && e.status === 422);
  await assert.rejects(run({ stop_reason: 'max_tokens', content: [] }), (e) => e.code === 'too_long');
  await assert.rejects(run(text('not json at all')), (e) => e.code === 'bad_model_output');
  await assert.rejects(run(text('[1,2]')), (e) => e.code === 'bad_model_output');
  await assert.rejects(run(text({ ...good, is_receipt: false })), (e) => e.code === 'not_a_receipt' && e.status === 422);
});

test('oversized images are rejected before any API call', async () => {
  const seen = [];
  const big = Buffer.alloc(5 * 1024 * 1024 + 1);
  await assert.rejects(extractWithClaude(fakeClient(text(good), seen), { buffer: big, mime: 'image/png' }), (e) => e.code === 'image_too_large' && e.status === 413);
  assert.equal(seen.length, 0);
});

test('SDK errors map to messages that never leak the key', () => {
  const headers = new Headers();
  const e401 = Anthropic.APIError.generate(401, { error: { message: 'invalid x-api-key sk-ant-SECRET' } }, 'bad key sk-ant-SECRET', headers);
  const e429 = Anthropic.APIError.generate(429, { error: { message: 'slow down' } }, 'slow down', headers);
  const e500 = Anthropic.APIError.generate(500, { error: { message: 'boom' } }, 'boom', headers);
  const conn = new Anthropic.APIConnectionError({ message: 'ECONNREFUSED' });
  for (const [err, code] of [[e401, 'auth'], [e429, 'upstream_rate_limited'], [e500, 'upstream'], [conn, 'network']]) {
    const se = toScanError(err);
    assert.equal(se.code, code);
    assert.ok(!/sk-ant/.test(se.message), 'message must not contain key material');
  }
  assert.equal(toScanError(new Error('weird')).code, 'internal');
  assert.equal(toScanError(Anthropic.APIError.generate(529, { error: { message: 'overloaded' } }, 'overloaded', headers)).code, 'overloaded');
});

test('an aborted request maps to "aborted", not a generic upstream error', () => {
  assert.equal(toScanError(new Anthropic.APIUserAbortError()).code, 'aborted');
  assert.equal(toScanError(Object.assign(new Error('x'), { name: 'AbortError' })).code, 'aborted');
});
