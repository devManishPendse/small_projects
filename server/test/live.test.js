// Exercises the live-Claude code path with a fake SDK client (no network, no key needed).
import test from 'node:test';
import assert from 'node:assert/strict';
import Anthropic from '@anthropic-ai/sdk';
import { boot, makePdf, pdfForm, readSse } from '../testkit.js';
import { _setClientForTests, streamAnswer, makeSuggestions, friendlyError, getMode } from '../llm.js';
import { retrieve } from '../retrieval.js';
import { chunkPages } from '../chunker.js';
import { Bm25Index } from '../bm25.js';

process.env.ANTHROPIC_API_KEY = 'sk-ant-test-not-real';
process.env.CLAUDE_EFFORT = 'medium';

const requests = [];
const fakeStream = (events, stop_reason = 'end_turn') => ({
  async *[Symbol.asyncIterator]() { for (const e of events) yield e; },
  finalMessage: async () => ({ stop_reason }),
});
const textBlock = (text, citations = []) => [
  { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '', citations: null } },
  { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
  ...citations.map((citation) => ({ type: 'content_block_delta', index: 0, delta: { type: 'citations_delta', citation } })),
  { type: 'content_block_stop', index: 0 },
];
const char = (document_index, cited_text) => ({ type: 'char_location', cited_text, document_index, document_title: 'x', start_char_index: 0, end_char_index: cited_text.length, file_id: null });

const fakeClient = (messages) => ({ messages, beta: { messages } });

let events = [];
const okClient = {
  messages: {
    stream: (params) => { requests.push(params); return fakeStream(events); },
    create: async (params) => { requests.push(params); return { content: [{ type: 'text', text: JSON.stringify({ questions: ['What is the stipend?', 'How many days abroad?', 'Who to contact?', 'What are core hours?'] }) }] }; },
  },
};
okClient.beta = { messages: okClient.messages }; // the fallback-enabled path uses client.beta.messages
_setClientForTests(okClient);

const pages = [
  { page: 1, text: 'The home-office stipend is $600 and can be claimed once.' },
  { page: 2, text: 'The monthly internet allowance is $45, paid with salary.' },
];
const chunks = chunkPages(pages);
const index = new Bm25Index(chunks);
const doc = { name: 'policy.pdf', pages, id: 'x' };

test('live mode is detected from the environment', () => {
  assert.equal(getMode(), 'claude');
});

test('streamAnswer sends one citation-enabled document block per passage and maps citations to pages', async () => {
  events = [
    ...textBlock('The stipend is $600.', [char(0, 'The home-office stipend is $600')]),
    ...textBlock(' The internet allowance is $45.', [char(1, 'internet allowance is $45'), char(1, 'internet allowance is $45')]),
    ...textBlock(' Both are paid via expenses.'),
  ];
  const retrieval = retrieve(index, 'stipend and internet allowance');
  const out = [];
  for await (const ev of streamAnswer({ doc, question: 'stipend and internet allowance', history: [], retrieval, index })) out.push(ev);

  const req = requests.at(-1);
  assert.equal(req.model, 'claude-opus-5-5');
  assert.deepEqual(req.betas, ['server-side-fallback-2026-07-01'], 'refusal fallback beta is enabled');
  assert.equal(req.fallbacks, 'default');
  assert.deepEqual(req.output_config, { effort: 'medium' });
  assert.match(req.system, /couldn't find that in the document/);
  const content = req.messages.at(-1).content;
  const docs = content.filter((b) => b.type === 'document');
  assert.equal(docs.length, retrieval.passages.length);
  assert.ok(docs.every((d) => d.citations.enabled === true && d.source.type === 'text' && d.source.media_type === 'text/plain'));
  assert.deepEqual(content.at(-1), { type: 'text', text: 'stipend and internet allowance' });

  const text = out.filter((e) => e.type === 'token').map((e) => e.text).join('');
  assert.equal(text, 'The stipend is $600. [1] The internet allowance is $45. [2] Both are paid via expenses.');
  const cites = out.filter((e) => e.type === 'citation').map((e) => e.citation);
  assert.equal(cites.length, 2, 'duplicate citations are de-duplicated');
  assert.deepEqual(cites.map((c) => [c.n, c.page]), [[1, retrieval.passages[0].chunk.page], [2, retrieval.passages[1].chunk.page]]);
  assert.equal(cites[0].quote, 'The home-office stipend is $600');
  assert.ok(cites[0].terms.includes('stipend'));
});

test('the /ask endpoint relays live events as SSE and never leaks the API key', async () => {
  const ctx = await boot();
  try {
    const upload = await (await fetch(`${ctx.base}/api/documents`, { method: 'POST', body: pdfForm(await makePdf(['The home-office stipend is $600 and can be claimed once.', 'The monthly internet allowance is $45.']), 'p.pdf') })).json();
    events = textBlock('It is $600.', [char(0, 'stipend is $600')]);
    const res = await fetch(`${ctx.base}/api/documents/${upload.id}/ask`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question: 'How much is the stipend?', history: [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'hello [1]' }] }) });
    const raw = await res.clone().text();
    assert.ok(!raw.includes('sk-ant'));
    const evs = await readSse(res);
    const done = evs.at(-1);
    assert.equal(done.event, 'done');
    assert.equal(done.data.mode, 'claude');
    assert.equal(done.data.answer, 'It is $600. [1]');
    assert.equal(done.data.citations[0].n, 1);
    // earlier turns are sent as plain strings with citation markers stripped
    const sent = requests.at(-1).messages;
    assert.deepEqual(sent.slice(0, 2), [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'hello' }]);

    const health = await (await fetch(`${ctx.base}/api/health`)).json();
    assert.deepEqual(health, { ok: true, mode: 'claude', model: 'claude-opus-5-5' });
  } finally {
    await ctx.close();
  }
});

test('SDK failures become a single friendly error event (no done event, no stack trace)', async () => {
  const ctx = await boot();
  const original = console.error;
  console.error = () => {};
  try {
    const upload = await (await fetch(`${ctx.base}/api/documents`, { method: 'POST', body: pdfForm(await makePdf(['The home-office stipend is $600 and can be claimed once.']), 'p.pdf') })).json();
    _setClientForTests(fakeClient({ stream: () => ({ async *[Symbol.asyncIterator]() { throw Object.assign(Object.create(Anthropic.RateLimitError.prototype), { status: 429, message: 'secret details' }); }, finalMessage: async () => ({}) }) }));
    const evs = await readSse(await fetch(`${ctx.base}/api/documents/${upload.id}/ask`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question: 'stipend?' }) }));
    const err = evs.find((e) => e.event === 'error');
    assert.match(err.data.message, /rate-limiting/i);
    assert.ok(!JSON.stringify(evs).includes('secret details'));
    assert.ok(!evs.some((e) => e.event === 'done'));
  } finally {
    console.error = original;
    await ctx.close();
  }
});

test('friendlyError maps common failures', () => {
  const mk = (C, status) => Object.assign(Object.create(C.prototype), { status, message: 'x' });
  assert.match(friendlyError(mk(Anthropic.AuthenticationError, 401)), /key was rejected/i);
  assert.match(friendlyError(mk(Anthropic.NotFoundError, 404)), /model was not found/i);
  assert.match(friendlyError(new Error('boom')), /went wrong/i);
});

test('live suggestions use structured JSON output and fall back to heuristics when parsing fails', async () => {
  _setClientForTests(okClient);
  const ok = await makeSuggestions({ ...doc, pages }, index);
  assert.deepEqual(ok.slice(0, 2), ['What is the stipend?', 'How many days abroad?']);
  const req = requests.at(-1);
  assert.equal(req.output_config.format.type, 'json_schema');
  assert.equal(req.output_config.effort, 'low');

  const orig = console.error;
  console.error = () => {};
  _setClientForTests(fakeClient({ create: async () => ({ content: [{ type: 'text', text: 'not json' }] }) }));
  const fallback = await makeSuggestions({ ...doc, pages }, index);
  console.error = orig;
  assert.ok(fallback.length >= 1 && /summari[sz]e/i.test(fallback[0]));
  assert.equal(fallback.fallback, true, 'fallback suggestions are flagged so they are not cached');
});

test('live stream edge cases: empty answer, refusal and max_tokens are handled', async () => {
  const retrieval = retrieve(index, 'stipend');
  const run = async (evs, stop) => {
    _setClientForTests(fakeClient({ stream: () => fakeStream(evs, stop) }));
    const out = [];
    for await (const ev of streamAnswer({ doc, question: 'stipend', history: [], retrieval, index })) out.push(ev);
    return out.filter((e) => e.type === 'token').map((e) => e.text).join('');
  };
  await assert.rejects(() => run([], 'end_turn'), (e) => /empty answer/i.test(friendlyError(e)));
  assert.match(await run([], 'refusal'), /can't help/);
  assert.match(await run(textBlock('Partial'), 'max_tokens'), /cut off/);
  // thinking blocks are ignored; only text blocks reach the reader
  const withThinking = [
    { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'hmm' } },
    { type: 'content_block_stop', index: 0 },
    ...textBlock('Answer.'),
  ];
  assert.equal(await run(withThinking, 'end_turn'), 'Answer.');
});

test('friendlyError covers overload and aborts', () => {
  const mk = (C, status) => Object.assign(Object.create(C.prototype), { status, message: 'x' });
  assert.match(friendlyError(mk(Anthropic.InternalServerError, 529)), /overloaded/i);
  assert.match(friendlyError(mk(Anthropic.InternalServerError, 500)), /error \(500\)/i);
});

test('server-side fallbacks: sent only for models that accept them, on the beta namespace, and can be switched off', async () => {
  const retrieval = retrieve(index, 'stipend');
  const used = [];
  const client = {
    messages: { stream: (p) => { used.push(['plain', p]); return fakeStream(textBlock('Plain.')); } },
    beta: { messages: { stream: (p) => { used.push(['beta', p]); return fakeStream(textBlock('Beta.')); } } },
  };
  _setClientForTests(client);
  const run = async () => { for await (const ev of streamAnswer({ doc, question: 'stipend', history: [], retrieval, index })) void ev; return used.at(-1); };
  const prev = { model: process.env.CLAUDE_MODEL, fb: process.env.CLAUDE_FALLBACKS };
  try {
    delete process.env.CLAUDE_MODEL;
    const [ns, req] = await run();
    assert.equal(ns, 'beta');
    assert.deepEqual([req.betas, req.fallbacks], [['server-side-fallback-2026-07-01'], 'default']);

    process.env.CLAUDE_MODEL = 'claude-haiku-5-5'; // no server-side fallback for this model: sending it would be a 400
    const [ns2, req2] = await run();
    assert.equal(ns2, 'plain');
    assert.ok(!('fallbacks' in req2) && !('betas' in req2));

    process.env.CLAUDE_MODEL = 'claude-opus-5-5';
    process.env.CLAUDE_FALLBACKS = 'off';
    const [ns3, req3] = await run();
    assert.equal(ns3, 'plain');
    assert.ok(!('fallbacks' in req3));
  } finally {
    for (const [k, v] of [['CLAUDE_MODEL', prev.model], ['CLAUDE_FALLBACKS', prev.fb]]) v === undefined ? delete process.env[k] : (process.env[k] = v);
  }
});

test('a mid-stream fallback (fallback block between text blocks) streams through with citations intact', async () => {
  const retrieval = retrieve(index, 'stipend');
  const evs = [
    ...textBlock('The stipend '),
    { type: 'content_block_start', index: 1, content_block: { type: 'fallback', from: { model: 'claude-opus-5-5' }, to: { model: 'claude-opus-4-8' } } },
    { type: 'content_block_stop', index: 1 },
    ...textBlock('is $600.', [char(0, 'stipend is $600')]),
  ];
  _setClientForTests(fakeClient({ stream: () => fakeStream(evs) }));
  const out = [];
  for await (const ev of streamAnswer({ doc, question: 'stipend', history: [], retrieval, index })) out.push(ev);
  assert.equal(out.filter((e) => e.type === 'token').map((e) => e.text).join(''), 'The stipend is $600. [1]');
  assert.equal(out.filter((e) => e.type === 'citation').length, 1);
});

test('wire level: the real SDK client sends the fallback beta header and body to /v1/messages and parses the SSE stream', async () => {
  const { createServer } = await import('node:http');
  const seen = [];
  const srv = createServer((req, res) => {
    let b = '';
    req.on('data', (d) => (b += d));
    req.on('end', () => {
      seen.push({ url: req.url, beta: req.headers['anthropic-beta'], body: JSON.parse(b) });
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const ev = (type, d) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...d })}\n\n`);
      ev('message_start', { message: { id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } } });
      ev('content_block_start', { index: 0, content_block: { type: 'text', text: '', citations: null } });
      ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: 'It is $600.' } });
      ev('content_block_delta', { index: 0, delta: { type: 'citations_delta', citation: char(0, 'stipend is $600') } });
      ev('content_block_stop', { index: 0 });
      ev('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 5 } });
      ev('message_stop', {});
      res.end();
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const prevUrl = process.env.ANTHROPIC_BASE_URL;
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${srv.address().port}`;
  try {
    _setClientForTests(null); // force a real SDK client pointed at the local mock
    const retrieval = retrieve(index, 'stipend');
    const out = [];
    for await (const ev of streamAnswer({ doc, question: 'stipend', history: [], retrieval, index })) out.push(ev);
    assert.equal(seen[0].url, '/v1/messages');
    assert.equal(seen[0].beta, 'server-side-fallback-2026-07-01');
    assert.equal(seen[0].body.fallbacks, 'default');
    assert.ok(!('betas' in seen[0].body));
    assert.equal(out.filter((e) => e.type === 'token').map((e) => e.text).join(''), 'It is $600. [1]');
  } finally {
    prevUrl === undefined ? delete process.env.ANTHROPIC_BASE_URL : (process.env.ANTHROPIC_BASE_URL = prevUrl);
    srv.close();
    _setClientForTests(okClient);
  }
});
