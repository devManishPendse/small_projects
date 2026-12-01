import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import '../testkit.js';
import { stem, queryTerms, splitSentences, matchedWords } from '../text.js';
import { chunkPages, toBlocks, CHUNK_TARGET } from '../chunker.js';
import { Bm25Index } from '../bm25.js';
import { retrieve, isOverviewQuestion } from '../retrieval.js';
import { pickSentences, demoSuggestions } from '../demo.js';
import { extractPages, PdfError } from '../pdf.js';
import { buildHistory, buildDocumentBlocks } from '../llm.js';
import { makePdf } from '../testkit.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const samplePdf = fs.readFileSync(path.resolve(here, '../../docs/sample.pdf'));

test('stemmer and query terms normalise word forms and drop stop words', () => {
  assert.equal(stem('stipends'), stem('stipend'));
  assert.equal(stem('approved'), stem('approve'));
  assert.equal(stem('working'), stem('work'));
  assert.deepEqual(queryTerms('What is the home-office stipend?'), ['home', stem('office'), 'stipend']);
});

test('splitSentences keeps abbreviations together and splits on newlines', () => {
  const s = splitSentences('Use a VPN, e.g. the company one. Lock your screen.\nNew Heading\nMore text here.');
  assert.equal(s[0], 'Use a VPN, e.g. the company one.');
  assert.equal(s[1], 'Lock your screen.');
  assert.ok(s.includes('New Heading'));
});

test('toBlocks separates paragraphs and bullet items', () => {
  const blocks = toBlocks('Intro line one\nline two\n\n• First item\ncontinues here\n• Second item');
  assert.deepEqual(blocks, ['Intro line one line two', '• First item continues here', '• Second item']);
});

test('chunker is page-aware, near the target size, and overlaps neighbours', () => {
  const sentence = 'The quick brown fox jumps over the lazy dog near the river bank today.';
  const long = Array.from({ length: 40 }, (_, i) => `${sentence} Item ${i}.`).join(' ');
  const chunks = chunkPages([
    { page: 1, text: long },
    { page: 2, text: 'A short second page about budgets.' },
  ]);
  assert.ok(chunks.length >= 4);
  assert.ok(chunks.every((c) => c.page === 1 || c.page === 2));
  const page1 = chunks.filter((c) => c.page === 1);
  assert.ok(page1.every((c) => c.text.length <= CHUNK_TARGET + 100), 'chunks stay near 800 chars');
  // overlap: the last sentence of a chunk reappears at the start of the next one
  const lastSentence = splitSentences(page1[0].text).pop();
  assert.ok(page1[1].text.includes(lastSentence), 'consecutive chunks overlap');
  assert.equal(chunks.filter((c) => c.page === 2).length, 1);
  assert.equal(new Set(chunks.map((c) => c.id)).size, chunks.length, 'ids are unique');
});

test('BM25 ranks the chunk that contains the rare query terms first', () => {
  const index = new Bm25Index([
    { id: 'a', text: 'Employees receive a monthly internet allowance of $45.' },
    { id: 'b', text: 'Report a lost laptop to the security team within two hours.' },
    { id: 'c', text: 'The policy is reviewed once a year by the people team.' },
  ]);
  const hits = index.search('how fast must I report a lost laptop?');
  assert.equal(hits[0].chunk.id, 'b');
  assert.ok(hits[0].score > 0);
  assert.equal(index.search('xylophone orchestra').length, 0);
  assert.ok(index.idf('laptop') > index.idf('team') || index.idf('laptop') === index.idf('team'));
});

test('extracts text per page from the sample PDF', async () => {
  const { pages, pageCount, charCount } = await extractPages(samplePdf);
  assert.equal(pageCount, 6);
  assert.equal(pages.length, 6);
  assert.ok(charCount > 5000);
  assert.match(pages[0].text, /Remote Work Policy/);
  assert.doesNotMatch(pages[0].text, /Page 1 of 6/, 'bare page-number footers are dropped');
  assert.match(pages[2].text, /\$600/);
  assert.match(pages[3].text, /within 2 hours/);
});

test('scanned / image-only PDFs are rejected with a clear message', async () => {
  const scanned = await makePdf(['', '']);
  await assert.rejects(extractPages(scanned), (e) => e instanceof PdfError && e.code === 'no_text' && /no extractable text/i.test(e.message));
});

test('non-PDF bytes are rejected', async () => {
  await assert.rejects(extractPages(Buffer.from('hello world, not a pdf')), (e) => e instanceof PdfError && e.code === 'not_pdf');
  await assert.rejects(extractPages(Buffer.from('%PDF-1.4\nthis is garbage')), (e) => e instanceof PdfError && e.code === 'invalid_pdf');
});

async function sampleIndex() {
  const { pages } = await extractPages(samplePdf);
  const chunks = chunkPages(pages);
  return { pages, chunks, index: new Bm25Index(chunks) };
}

test('retrieval finds the right page for concrete questions on the sample PDF', async () => {
  const { index } = await sampleIndex();
  const stipend = retrieve(index, 'How much is the home office stipend?');
  assert.equal(stipend.passages[0].chunk.page, 3);
  const lost = retrieve(index, 'What should I do if a device is lost or stolen?');
  assert.equal(lost.passages[0].chunk.page, 4);
  const abroad = retrieve(index, 'How many days can I work from abroad?');
  assert.equal(abroad.passages[0].chunk.page, 5);
});

test('short follow-ups borrow context from the previous question', async () => {
  const { index } = await sampleIndex();
  const r = retrieve(index, 'and the internet?', [{ role: 'user', content: 'How much is the stipend?' }]);
  assert.ok(r.terms.includes('stipend') && r.terms.includes('internet'));
  // ...but a standalone question is not polluted by the previous one, nor by a previous unanswered one
  const alone = retrieve(index, 'how many days abroad?', [{ role: 'user', content: 'How much is the stipend?' }, { role: 'assistant', content: 'The document says...' }]);
  assert.ok(!alone.terms.includes('stipend'));
  const afterMiss = retrieve(index, 'and the internet?', [{ role: 'user', content: 'capital of France?' }, { role: 'assistant', content: "I couldn't find that in the document." }]);
  assert.ok(!afterMiss.terms.includes('franc'));
});

test('overview questions are detected and spread across pages', async () => {
  const { index } = await sampleIndex();
  assert.ok(isOverviewQuestion('Can you summarize this document?'));
  assert.ok(!isOverviewQuestion('What is the stipend?'));
  const r = retrieve(index, 'Summarize this document');
  assert.ok(r.overview);
  assert.ok(new Set(r.passages.map((p) => p.chunk.page)).size >= 4);
});

test('demo engine quotes real sentences and refuses to guess', async () => {
  const { index } = await sampleIndex();
  const good = retrieve(index, 'What are the core hours?');
  const picked = pickSentences(good, index);
  assert.ok(picked.length >= 1);
  const hit = picked.find((s) => /10:00 and 15:00/.test(s.text));
  assert.ok(hit, 'the core-hours sentence is among the quotes');
  assert.equal(hit.page, 2);
  // every quote is a literal (whitespace-normalised) substring of the extracted page text
  const { pages } = await sampleIndex();
  for (const s of picked) assert.ok(pages[s.page - 1].text.replace(/\s+/g, ' ').includes(s.text), s.text);

  for (const q of ['What is the capital of France?', 'hello there', 'Who won the 1998 world cup?']) {
    assert.deepEqual(pickSentences(retrieve(index, q), index), [], q);
  }
});

test('demo suggestions come from the document headings', async () => {
  const { pages, index } = await sampleIndex();
  const qs = demoSuggestions({ pages }, index);
  assert.ok(qs.length >= 4 && qs.length <= 5);
  assert.match(qs[0], /summari[sz]e/i);
  assert.ok(qs.some((q) => /equipment|security|abroad|core hours/i.test(q)));
});

test('matchedWords returns the surface words that match query terms', () => {
  assert.deepEqual(matchedWords('Stipends are paid monthly', queryTerms('stipend paid')).sort(), ['paid', 'stipends']);
});

test('LLM request builders: history alternates roles and documents carry citations', () => {
  const h = buildHistory([
    { role: 'assistant', content: 'stray' },
    { role: 'user', content: 'Q1' },
    { role: 'assistant', content: 'A1 [1][2]\n_Demo mode: extracted._' },
    { role: 'user', content: 'Q2 unanswered' },
  ]);
  assert.deepEqual(h, [{ role: 'user', content: 'Q1' }, { role: 'assistant', content: 'A1' }]);
  const blocks = buildDocumentBlocks({ name: 'x.pdf' }, [{ chunk: { page: 4, text: 'Body', id: 'p4-c0' } }]);
  assert.equal(blocks[0].type, 'document');
  assert.deepEqual(blocks[0].source, { type: 'text', media_type: 'text/plain', data: 'Body' });
  assert.deepEqual(blocks[0].citations, { enabled: true });
  assert.equal(blocks[0].title, 'Page 4');
});
