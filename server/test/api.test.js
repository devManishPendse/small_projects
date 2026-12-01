import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { boot, makePdf, pdfForm, readSse } from '../testkit.js';
import { MAX_UPLOAD_BYTES } from '../app.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const samplePdf = fs.readFileSync(path.resolve(here, '../../docs/sample.pdf'));

// Booted at module level (top-level await) rather than in a `before` hook: hooks at the root are unreliable on Node 18.
const ctx = await boot();
let sample; // uploaded sample document
after(async () => { await ctx.close(); });

const json = async (res) => ({ status: res.status, body: await res.json() });
const ask = (id, body) =>
  fetch(`${ctx.base}/api/documents/${id}/ask`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

test('health reports demo mode without an API key', async () => {
  const { status, body } = await json(await fetch(`${ctx.base}/api/health`));
  assert.equal(status, 200);
  assert.deepEqual(body, { ok: true, mode: 'demo', model: null });
});

test('security headers are set and x-powered-by is hidden', async () => {
  const res = await fetch(`${ctx.base}/api/health`);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(res.headers.get('x-powered-by'), null);
});

test('upload: ingests the sample PDF (pages, chunks, metadata) and de-duplicates', async () => {
  const res = await fetch(`${ctx.base}/api/documents`, { method: 'POST', body: pdfForm(samplePdf, 'Remote Work Policy.pdf') });
  const body = await res.json();
  assert.equal(res.status, 201);
  assert.match(body.id, /^[a-f0-9]{12}$/);
  assert.equal(body.name, 'Remote Work Policy.pdf');
  assert.equal(body.pageCount, 6);
  assert.ok(body.chunkCount >= 12);
  assert.equal(body.pages, undefined, 'list/summary view does not carry page text');
  sample = body;

  const again = await json(await fetch(`${ctx.base}/api/documents`, { method: 'POST', body: pdfForm(samplePdf, 'copy.pdf') }));
  assert.equal(again.status, 200);
  assert.equal(again.body.id, sample.id);
  assert.equal(again.body.duplicate, true);
});

test('upload: validation errors are clear and use the right status codes', async () => {
  const notPdf = await json(await fetch(`${ctx.base}/api/documents`, { method: 'POST', body: pdfForm(Buffer.from('hi'), 'notes.txt', 'text/plain') }));
  assert.equal(notPdf.status, 415);
  assert.match(notPdf.body.error, /only pdf/i);

  const fake = await json(await fetch(`${ctx.base}/api/documents`, { method: 'POST', body: pdfForm(Buffer.from('not really a pdf'), 'fake.pdf') }));
  assert.equal(fake.status, 415);

  const none = await json(await fetch(`${ctx.base}/api/documents`, { method: 'POST', body: new FormData() }));
  assert.equal(none.status, 400);
  assert.equal(none.body.code, 'no_file');

  const scanned = await json(await fetch(`${ctx.base}/api/documents`, { method: 'POST', body: pdfForm(await makePdf(['', '']), 'scan.pdf') }));
  assert.equal(scanned.status, 422);
  assert.match(scanned.body.error, /no extractable text/i);
  assert.equal(scanned.body.code, 'no_text');
});

test('upload: files over 20 MB are rejected with 413', async () => {
  const big = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(MAX_UPLOAD_BYTES + 1024, 32)]);
  const { status, body } = await json(await fetch(`${ctx.base}/api/documents`, { method: 'POST', body: pdfForm(big, 'big.pdf') }));
  assert.equal(status, 413);
  assert.match(body.error, /20 MB/);
});

test('list, detail, file and suggestions endpoints', async () => {
  const list = await json(await fetch(`${ctx.base}/api/documents`));
  assert.equal(list.status, 200);
  assert.equal(list.body.length, 1);
  assert.equal(list.body[0].id, sample.id);

  const detail = await json(await fetch(`${ctx.base}/api/documents/${sample.id}`));
  assert.equal(detail.body.pages.length, 6);
  assert.match(detail.body.pages[2].text, /\$600/);
  assert.equal(detail.body.chunks, undefined);

  const file = await fetch(`${ctx.base}/api/documents/${sample.id}/file`);
  assert.equal(file.status, 200);
  assert.equal(file.headers.get('content-type'), 'application/pdf');
  assert.match(file.headers.get('content-disposition'), /^inline/);
  assert.ok(Buffer.from(await file.arrayBuffer()).equals(samplePdf), 'serves the original bytes');

  const sug = await json(await fetch(`${ctx.base}/api/documents/${sample.id}/suggestions`));
  assert.equal(sug.body.mode, 'demo');
  assert.ok(sug.body.questions.length >= 4);

  assert.equal((await fetch(`${ctx.base}/api/documents/doesnotexist/file`)).status, 404);
  assert.equal((await fetch(`${ctx.base}/api/documents/..%2F..%2Fetc/file`)).status, 404);
});

test('ask: streams sources, tokens, citations and a done event with real page numbers', async () => {
  const res = await ask(sample.id, { question: 'How much is the home office stipend?' });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/event-stream/);
  const events = await readSse(res);
  const names = events.map((e) => e.event);
  assert.equal(names[0], 'sources');
  assert.ok(names.includes('token') && names.includes('citation'));
  assert.equal(names[names.length - 1], 'done');

  const sources = events[0].data.sources;
  assert.ok(sources.length >= 1 && sources.length <= 6);
  assert.equal(sources[0].page, 3);

  const done = events[events.length - 1].data;
  assert.equal(done.found, true);
  assert.equal(done.mode, 'demo');
  assert.ok(done.citations.length >= 1);
  assert.equal(done.citations[0].n, 1);
  assert.equal(done.citations[0].page, 3);
  assert.match(done.citations.map((c) => c.quote).join(' '), /\$600/);
  assert.ok(done.citations[0].terms.length >= 1);
  assert.match(done.answer, /\[1\]/);
  // streamed tokens add up to the final answer
  const streamed = events.filter((e) => e.event === 'token').map((e) => e.data.text).join('');
  assert.equal(streamed.trim(), done.answer);
});

test('ask: says it could not find the answer instead of guessing', async () => {
  const events = await readSse(await ask(sample.id, { question: 'What is the capital of France?' }));
  const done = events[events.length - 1].data;
  assert.equal(done.found, false);
  assert.deepEqual(done.citations, []);
  assert.match(done.answer, /couldn't find that in the document/i);
});

test('ask: validation and not-found errors', async () => {
  assert.equal((await ask(sample.id, { question: '   ' })).status, 400);
  assert.equal((await ask(sample.id, {})).status, 400);
  const long = await json(await ask(sample.id, { question: 'x'.repeat(1001) }));
  assert.equal(long.status, 400);
  assert.match(long.body.error, /too long/i);
  assert.equal((await ask(sample.id, { question: 'hi', history: 'nope' })).status, 400);
  assert.equal((await ask('abcdefabcdef', { question: 'hello' })).status, 404);
  const bad = await fetch(`${ctx.base}/api/documents/${sample.id}/ask`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{oops' });
  assert.equal(bad.status, 400);
});

test('ask: summary questions cite several pages', async () => {
  const events = await readSse(await ask(sample.id, { question: 'Summarize this document' }));
  const done = events[events.length - 1].data;
  assert.ok(done.citations.length >= 4);
  assert.ok(new Set(done.citations.map((c) => c.page)).size >= 4);
});

test('sample endpoint loads docs/sample.pdf', async () => {
  const res = await json(await fetch(`${ctx.base}/api/documents/sample`, { method: 'POST' }));
  assert.ok([200, 201].includes(res.status));
  assert.equal(res.body.pageCount, 6);
});

test('delete removes the document and its files; unknown API routes 404 as JSON', async () => {
  const list = await (await fetch(`${ctx.base}/api/documents`)).json();
  for (const d of list) assert.equal((await fetch(`${ctx.base}/api/documents/${d.id}`, { method: 'DELETE' })).status, 204);
  assert.equal((await fetch(`${ctx.base}/api/documents/${sample.id}`)).status, 404);
  assert.equal((await fetch(`${ctx.base}/api/documents/${sample.id}`, { method: 'DELETE' })).status, 404);
  assert.equal(fs.existsSync(path.join(ctx.store.root, sample.id)), false);
  assert.deepEqual(await (await fetch(`${ctx.base}/api/documents`)).json(), []);
  const missing = await json(await fetch(`${ctx.base}/api/nope`));
  assert.equal(missing.status, 404);
  assert.ok(missing.body.error);
});
