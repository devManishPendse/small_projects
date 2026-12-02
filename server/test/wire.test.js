// Wire-level test of the LIVE Claude path: the real @anthropic-ai/sdk talks HTTP to a local stub of
// POST /v1/messages (ANTHROPIC_BASE_URL), so request shape, headers, refusals and error mapping are
// exercised end to end without a real API key. The only thing it cannot prove is Anthropic's own server behaviour.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

const stub = { requests: [], reply: null, server: null };

before(async () => {
  stub.server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      stub.requests.push({ method: req.method, url: req.url, headers: req.headers, body: raw ? JSON.parse(raw) : null });
      const { status = 200, body } = stub.reply(stub.requests.at(-1));
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    });
  });
  await new Promise((r) => stub.server.listen(0, '127.0.0.1', r));
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${stub.server.address().port}`;
  process.env.ANTHROPIC_API_KEY = 'sk-ant-test-not-real';
});
after(() => new Promise((r) => stub.server.close(r)));
beforeEach(() => {
  stub.requests = [];
  delete process.env.CLAUDE_MODEL;
  delete process.env.CLAUDE_EFFORT;
  delete process.env.CLAUDE_REFUSAL_FALLBACK;
});

const { callClaude, friendlyError, statusFor, DEFAULT_MODEL } = await import('../llm.js');
const { generateQuiz } = await import('../generate.js');
const { createApp } = await import('../app.js');
const { QuizError } = await import('../errors.js');

const question = (i) => ({
  question: `Wire question ${i}?`,
  options: [`right ${i}`, `wrong a${i}`, `wrong b${i}`, `wrong c${i}`],
  answerIndex: 0,
  explanation: 'Because.',
  difficulty: 'medium',
});
const message = (text, stop_reason = 'end_turn') => ({
  id: 'msg_test', type: 'message', role: 'assistant', model: DEFAULT_MODEL,
  content: [{ type: 'text', text }], stop_reason, stop_sequence: null,
  usage: { input_tokens: 10, output_tokens: 10 },
});
const quizReply = (n) => message(JSON.stringify({ title: 'Wire quiz', questions: Array.from({ length: n }, (_, i) => question(i + 1)) }));
const req = { topic: 'Rust', sourceText: '', difficulty: 'medium', count: 3 };

test('default request: model, effort, json_schema format, server-side fallback beta, no sampling params', async () => {
  stub.reply = () => ({ body: quizReply(3) });
  const quiz = await generateQuiz(req, { live: true });
  assert.equal(stub.requests.length, 1);
  const { method, url, headers, body } = stub.requests[0];
  assert.equal(method, 'POST');
  assert.match(url, /^\/v1\/messages/);
  assert.equal(headers.authorization, 'Bearer sk-ant-test-not-real');
  assert.match(headers['anthropic-beta'] || '', /server-side-fallback-2026-07-01/);
  assert.equal(body.model, 'claude-opus-5-5');
  assert.deepEqual(body.fallbacks, [{ model: 'claude-opus-4-8' }]);
  assert.equal(body.output_config.effort, 'medium');
  assert.equal(body.output_config.format.type, 'json_schema');
  assert.deepEqual(body.output_config.format.schema.required, ['title', 'questions']);
  for (const banned of ['temperature', 'top_p', 'top_k', 'thinking', 'budget_tokens']) assert.ok(!(banned in body), `${banned} must not be sent`);
  assert.match(body.messages[0].content, /Write 3 multiple-choice questions/);
  assert.equal(quiz.source, 'claude');
  assert.equal(quiz.questions.length, 3);
  for (const q of quiz.questions) assert.match(q.options[q.answerIndex], /^right/);
});

test('CLAUDE_MODEL override and CLAUDE_EFFORT use the plain endpoint without the fallback beta', async () => {
  process.env.CLAUDE_MODEL = 'claude-sonnet-4-6';
  process.env.CLAUDE_EFFORT = 'high';
  stub.reply = () => ({ body: quizReply(3) });
  await generateQuiz(req, { live: true });
  const { headers, body } = stub.requests[0];
  assert.equal(body.model, 'claude-sonnet-4-6');
  assert.equal(body.output_config.effort, 'high');
  assert.ok(!('fallbacks' in body));
  assert.ok(!/server-side-fallback/.test(headers['anthropic-beta'] || ''));
});

test('CLAUDE_REFUSAL_FALLBACK=off disables the beta parameter', async () => {
  process.env.CLAUDE_REFUSAL_FALLBACK = 'off';
  stub.reply = () => ({ body: quizReply(3) });
  await generateQuiz(req, { live: true });
  assert.ok(!('fallbacks' in stub.requests[0].body));
});

test('an endpoint that rejects the fallback beta gets exactly one plain retry', async () => {
  stub.reply = ({ body }) => (body.fallbacks
    ? { status: 400, body: { type: 'error', error: { type: 'invalid_request_error', message: 'fallbacks: unknown beta feature' } } }
    : { body: quizReply(3) });
  const quiz = await generateQuiz(req, { live: true });
  assert.equal(stub.requests.length, 2);
  assert.ok('fallbacks' in stub.requests[0].body);
  assert.ok(!('fallbacks' in stub.requests[1].body));
  assert.equal(quiz.questions.length, 3);
});

test('stop_reason refusal becomes a 422 "refused" QuizError', async () => {
  stub.reply = () => ({ body: message('', 'refusal') });
  await assert.rejects(callClaude('x'), (e) => e instanceof QuizError && e.status === 422 && e.code === 'refused');
});

test('fenced or truncated JSON is reported to the caller instead of throwing', async () => {
  stub.reply = () => ({ body: message('```json\n' + JSON.stringify({ title: 't', questions: [] }) + '\n```') });
  assert.deepEqual((await callClaude('x')).json, { title: 't', questions: [] });
  stub.reply = () => ({ body: message('{"title": "cut', 'max_tokens') });
  const cut = await callClaude('x');
  assert.equal(cut.json, null);
  assert.equal(cut.stopReason, 'max_tokens');
});

test('HTTP errors map to friendly messages and statuses, and never leak the key', async () => {
  const cases = [
    [401, 'authentication_error', 502, /key was rejected/],
    [403, 'permission_error', 502, /not allowed/],
    [404, 'not_found_error', 502, /model was not found/],
    [400, 'invalid_request_error', 502, /rejected the request/],
  ];
  for (const [status, type, expected, re] of cases) {
    stub.reply = () => ({ status, body: { type: 'error', error: { type, message: `boom sk-ant-test-not-real ${type}` } } });
    process.env.CLAUDE_REFUSAL_FALLBACK = 'off';
    await assert.rejects(callClaude('x'), (e) => {
      assert.equal(statusFor(e), expected);
      assert.match(friendlyError(e), re);
      assert.ok(!friendlyError(e).includes('sk-ant'));
      return true;
    });
  }
});

test('POST /api/quizzes through Express returns 201 with the finalized live quiz', async () => {
  stub.reply = () => ({ body: quizReply(3) });
  const app = createApp({ rateLimit: { max: 0, windowMs: 1000 }, clientDist: null });
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/quizzes`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(req),
    });
    assert.equal(res.status, 201);
    const quiz = await res.json();
    assert.equal(quiz.source, 'claude');
    assert.equal(quiz.model, 'claude-opus-5-5');
    assert.equal(quiz.questions.length, 3);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
