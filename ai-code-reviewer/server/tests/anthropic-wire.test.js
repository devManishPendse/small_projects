// Wire-level contract tests for the live Claude path. Unlike review.test.js (which injects a fake
// client object) these run the REAL @anthropic-ai/sdk against a local HTTP server that speaks the
// Messages API streaming protocol (server-sent events), so request serialization, headers, SSE
// parsing, finalMessage(), typed errors and abort are all exercised end to end without an API key.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import Anthropic from '@anthropic-ai/sdk';
import { parseUnifiedDiff } from '../diff.js';
import { createReviewer } from '../review/index.js';
import { createClaudeCaller, friendlyError } from '../llm.js';
import { reviewWithClaude } from '../review/claude.js';
import { SAMPLE_DIFF, testConfig } from './helpers.js';

const files = parseUnifiedDiff(SAMPLE_DIFF);
const PR = { title: 'Add search', body: 'desc', headRef: 'feat', baseRef: 'main', headSha: 'a'.repeat(40) };

const sse = (event, data) => `event: ${event}\ndata: ${JSON.stringify({ type: event, ...data })}\n\n`;

/** Streams a Messages API response made of the given content blocks. */
function streamBody({ blocks, stopReason = 'end_turn', stopDetails = null, inputTokens = 120, outputTokens = 45 }) {
  let out = sse('message_start', {
    message: { id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: inputTokens, output_tokens: 1 } },
  });
  blocks.forEach((b, index) => {
    if (b.type === 'text') {
      out += sse('content_block_start', { index, content_block: { type: 'text', text: '' } });
      // split into several deltas to prove that streamed text is reassembled
      const mid = Math.ceil(b.text.length / 2);
      for (const part of [b.text.slice(0, mid), b.text.slice(mid)]) out += sse('content_block_delta', { index, delta: { type: 'text_delta', text: part } });
    } else {
      out += sse('content_block_start', { index, content_block: b });
    }
    out += sse('content_block_stop', { index });
  });
  out += sse('message_delta', { delta: { stop_reason: stopReason, stop_sequence: null, stop_details: stopDetails }, usage: { output_tokens: outputTokens } });
  out += sse('message_stop', {});
  return out;
}

async function fakeAnthropic(handler) {
  const requests = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', async () => {
      const entry = { method: req.method, url: req.url, headers: req.headers, body: raw ? JSON.parse(raw) : null };
      requests.push(entry);
      const r = await handler(entry, requests.length, res);
      if (!r) return; // handler answered itself (e.g. hang)
      if (r.error) {
        res.writeHead(r.status, { 'content-type': 'application/json', 'request-id': 'req_test' });
        res.end(JSON.stringify({ type: 'error', error: { type: r.error, message: r.message } }));
        return;
      }
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
      res.end(streamBody(r));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const client = new Anthropic({ apiKey: 'sk-ant-test-key', baseURL: `http://127.0.0.1:${server.address().port}`, maxRetries: 0 });
  return { client, requests, close: () => { server.closeAllConnections?.(); return new Promise((resolve) => server.close(resolve)); } };
}

const answer = (obj) => ({ blocks: [{ type: 'text', text: JSON.stringify(obj) }] });
const finding = { severity: 'major', category: 'bug', file: 'src/routes/orders.js', line: 25, title: 'Unawaited insert', explanation: 'Await it.', suggestion: '' };

test('wire: a full review streams over real HTTP with the documented request shape', async () => {
  const api = await fakeAnthropic(() => answer({ verdict: 'request_changes', summary: 'Needs work.', findings: [finding] }));
  try {
    const config = testConfig({ anthropicApiKey: 'sk-ant-test-key', model: 'claude-opus-5-5', effort: 'medium', refusalFallback: true });
    const reviewer = createReviewer(config, { client: api.client });
    const r = await reviewer.review({ source: 'sample', pr: PR, files });

    assert.equal(r.mode, 'claude');
    assert.equal(r.verdict, 'request_changes');
    assert.equal(r.findings.length, 1);
    assert.equal(r.findings[0].line, 25);
    assert.deepEqual(r.usage, { inputTokens: 120, outputTokens: 45, calls: 1 });

    assert.equal(api.requests.length, 1);
    const { method, url, headers, body } = api.requests[0];
    assert.equal(method, 'POST');
    assert.match(url, /^\/v1\/messages(\?beta=true)?$/);
    // the SDK picks the credential header itself (Bearer in current releases, x-api-key in older ones)
    assert.ok(headers.authorization === 'Bearer sk-ant-test-key' || headers['x-api-key'] === 'sk-ant-test-key');
    assert.ok(headers['anthropic-version']);
    assert.match(headers['anthropic-beta'], /server-side-fallback-2026-07-01/);

    assert.equal(body.model, 'claude-opus-5-5');
    assert.equal(body.stream, true);
    assert.equal(body.fallbacks, 'default');
    assert.equal(body.max_tokens, 32000);
    assert.equal(body.output_config.effort, 'medium');
    assert.equal(body.output_config.format.type, 'json_schema');
    assert.equal(body.output_config.format.schema.additionalProperties, false);
    // parameters removed on current models must never be sent
    for (const forbidden of ['temperature', 'top_p', 'top_k', 'thinking', 'betas', 'tool_choice']) assert.equal(body[forbidden], undefined, forbidden);
    // no assistant prefill: the last message is the user turn
    assert.equal(body.messages.at(-1).role, 'user');
    assert.equal(body.messages.length, 1);
    assert.match(body.system, /untrusted data/);
  } finally {
    await api.close();
  }
});

test('wire: without the fallback option the plain endpoint is used and no beta header is sent', async () => {
  const api = await fakeAnthropic(() => answer({ verdict: 'approve', summary: 'ok', findings: [] }));
  try {
    const call = createClaudeCaller(testConfig({ refusalFallback: false }), api.client);
    const r = await reviewWithClaude({ pr: PR, files, config: testConfig(), call });
    assert.equal(r.verdict, 'approve');
    assert.equal(api.requests[0].headers['anthropic-beta'], undefined);
    assert.equal(api.requests[0].body.fallbacks, undefined);
  } finally {
    await api.close();
  }
});

test('wire: a 400 on the fallback beta is retried plainly once, and the choice is remembered', async () => {
  const api = await fakeAnthropic((req) => (req.headers['anthropic-beta'] ? { status: 400, error: 'invalid_request_error', message: 'fallbacks: not supported for this model' } : answer({ verdict: 'approve', summary: 'ok', findings: [] })));
  try {
    const call = createClaudeCaller(testConfig({ refusalFallback: true }), api.client);
    const params = { model: 'claude-opus-5-5', max_tokens: 100, messages: [{ role: 'user', content: 'hi' }] };
    const first = await call(params);
    assert.equal(first.stop_reason, 'end_turn');
    await call(params);
    assert.deepEqual(api.requests.map((r) => Boolean(r.headers['anthropic-beta'])), [true, false, false]);
  } finally {
    await api.close();
  }
});

test('wire: a genuinely bad request surfaces its 400 after the plain retry', async () => {
  const api = await fakeAnthropic(() => ({ status: 400, error: 'invalid_request_error', message: 'max_tokens: too large' }));
  try {
    const call = createClaudeCaller(testConfig({ refusalFallback: true }), api.client);
    await assert.rejects(() => call({ model: 'claude-opus-5-5', max_tokens: 1, messages: [{ role: 'user', content: 'x' }] }), (e) => e instanceof Anthropic.BadRequestError && /max_tokens/.test(friendlyError(e)));
    assert.equal(api.requests.length, 2);
  } finally {
    await api.close();
  }
});

test('wire: stop_reason "refusal" becomes a friendly error, not a crash', async () => {
  const api = await fakeAnthropic(() => ({ blocks: [], stopReason: 'refusal', stopDetails: { type: 'refusal', category: 'cyber', explanation: 'x' } }));
  try {
    const reviewer = createReviewer(testConfig({ anthropicApiKey: 'k', refusalFallback: false }), { client: api.client });
    await assert.rejects(() => reviewer.review({ source: 'sample', pr: PR, files }), (e) => e.code === 'refusal' && /declined/.test(e.message));
  } finally {
    await api.close();
  }
});

test('wire: after a server-side fallback only the answer that follows the fallback block is used', async () => {
  const api = await fakeAnthropic(() => ({
    blocks: [
      { type: 'text', text: '{"verdict":"appro' },
      { type: 'fallback', from: { model: 'claude-opus-5-5' }, to: { model: 'claude-opus-4-8' }, trigger: { type: 'refusal', category: 'cyber' } },
      { type: 'text', text: JSON.stringify({ verdict: 'comment', summary: 'Fallback answer.', findings: [] }) },
    ],
  }));
  try {
    const reviewer = createReviewer(testConfig({ anthropicApiKey: 'k', refusalFallback: true }), { client: api.client });
    const r = await reviewer.review({ source: 'sample', pr: PR, files });
    assert.equal(r.summary, 'Fallback answer.');
    assert.equal(r.verdict, 'comment');
  } finally {
    await api.close();
  }
});

test('wire: HTTP errors map to typed SDK errors and friendly messages without leaking the key', async () => {
  const cases = [
    [401, 'authentication_error', /API key was rejected/],
    [403, 'permission_error', /does not have access/],
    [404, 'not_found_error', /model was not found/],
    [429, 'rate_limit_error', /rate limiting/],
    [500, 'api_error', /Claude API error \(500\)/],
  ];
  for (const [status, type, expected] of cases) {
    const api = await fakeAnthropic(() => ({ status, error: type, message: `boom sk-ant-test-key ${type}` }));
    try {
      const reviewer = createReviewer(testConfig({ anthropicApiKey: 'sk-ant-test-key', refusalFallback: false }), { client: api.client });
      await assert.rejects(
        () => reviewer.review({ source: 'sample', pr: PR, files }),
        (e) => expected.test(e.message) && !/sk-ant-test-key/.test(e.message) && e.status === (status === 429 ? 429 : 502),
        `status ${status}`,
      );
    } finally {
      await api.close();
    }
  }
});

test('wire: an unreachable API is reported as a connection problem', async () => {
  const api = await fakeAnthropic(() => answer({}));
  const dead = new Anthropic({ apiKey: 'k', baseURL: api.client.baseURL, maxRetries: 0 });
  await api.close();
  const reviewer = createReviewer(testConfig({ anthropicApiKey: 'k', refusalFallback: false }), { client: dead });
  await assert.rejects(() => reviewer.review({ source: 'sample', pr: PR, files }), (e) => /Cannot reach the Claude API/.test(e.message));
});

test('wire: aborting the signal cancels an in-flight streamed request', async () => {
  let hung;
  const api = await fakeAnthropic((req, n, res) => {
    hung = res;
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(sse('message_start', { message: { id: 'm', type: 'message', role: 'assistant', model: 'x', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } }));
    return null; // never finish
  });
  try {
    const reviewer = createReviewer(testConfig({ anthropicApiKey: 'k', refusalFallback: false }), { client: api.client });
    const controller = new AbortController();
    const pending = reviewer.review({ source: 'sample', pr: PR, files }, { signal: controller.signal });
    setTimeout(() => controller.abort(), 150);
    await assert.rejects(() => pending, (e) => controller.signal.aborted && /Abort/i.test(e.name));
  } finally {
    hung?.destroy();
    await api.close();
  }
});

test('wire: several chunks run concurrently over HTTP and are synthesised into one verdict', async () => {
  const api = await fakeAnthropic((req) => {
    const schema = req.body.output_config.format.schema;
    if (schema.properties.findings) return answer({ verdict: 'comment', summary: 'part', findings: [] });
    return answer({ verdict: 'request_changes', summary: 'Overall: fix the SQL.' });
  });
  try {
    const call = createClaudeCaller(testConfig({ refusalFallback: false }), api.client);
    const r = await reviewWithClaude({ pr: PR, files, config: testConfig({ chunkChars: 1200 }), call });
    assert.ok(api.requests.length > 2);
    assert.equal(r.summary, 'Overall: fix the SQL.');
    assert.equal(r.usage.calls, api.requests.length);
  } finally {
    await api.close();
  }
});
