import express from 'express';
import cors from 'cors';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { extractPages, PdfError } from './pdf.js';
import { chunkPages } from './chunker.js';
import { retrieve } from './retrieval.js';
import { streamAnswer, makeSuggestions, friendlyError, getMode, getModel } from './llm.js';
import { NOT_FOUND } from './demo.js';
import { securityHeaders, rateLimit } from './middleware.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const MAX_QUESTION_CHARS = 1000;
const MAX_HISTORY = 8;
export const SAMPLE_PDF = path.resolve(here, '../docs/sample.pdf');

const cleanName = (raw) => {
  // multer hands over the filename as latin1; browsers send UTF-8.
  const name = Buffer.from(String(raw || 'document.pdf'), 'latin1').toString('utf8');
  return name.replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'document.pdf';
};

export function createApp(store) {
  const app = express();
  app.disable('x-powered-by');
  app.use(securityHeaders);
  app.use(cors());
  app.use(express.json({ limit: '100kb' }));
  const aiLimiter = rateLimit();

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 4 },
    fileFilter: (_req, file, cb) => {
      const okType = file.mimetype === 'application/pdf' || /\.pdf$/i.test(file.originalname || '');
      if (!okType) return cb(new PdfError('Only PDF files are supported.', 415, 'not_pdf'));
      cb(null, true);
    },
  }).single('file');

  /** Extract -> chunk -> store. Shared by upload and the sample-PDF endpoint. */
  async function ingest(buffer, name) {
    const { pages, pageCount, charCount, info } = await extractPages(buffer);
    const chunks = chunkPages(pages);
    return store.add({ buffer, name, pages, pageCount, charCount, chunks, info });
  }

  app.get('/api/health', (_req, res) => {
    const mode = getMode();
    res.json({ ok: true, mode, model: mode === 'claude' ? getModel() : null });
  });

  // ---- documents ----
  app.get('/api/documents', (_req, res) => res.json(store.list()));

  app.post('/api/documents', aiLimiter, (req, res, next) => {
    upload(req, res, async (err) => {
      try {
        if (err) throw err;
        if (!req.file) throw new PdfError("No file received. Send a PDF in the multipart field named 'file'.", 400, 'no_file');
        const { doc, duplicate } = await ingest(req.file.buffer, cleanName(req.file.originalname));
        res.status(duplicate ? 200 : 201).json({ ...doc, duplicate });
      } catch (e) {
        next(e);
      }
    });
  });

  // Loads the bundled docs/sample.pdf (same pipeline as a normal upload).
  app.post('/api/documents/sample', aiLimiter, async (_req, res, next) => {
    try {
      if (!fs.existsSync(SAMPLE_PDF)) throw new PdfError('The sample PDF is missing from docs/sample.pdf.', 404, 'no_sample');
      const { doc, duplicate } = await ingest(fs.readFileSync(SAMPLE_PDF), 'Remote Work Policy (sample).pdf');
      res.status(duplicate ? 200 : 201).json({ ...doc, duplicate });
    } catch (e) {
      next(e);
    }
  });

  app.get('/api/documents/:id', (req, res) => {
    const doc = store.get(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Document not found' });
    const { chunks, ...rest } = doc;
    res.json(rest);
  });

  app.get('/api/documents/:id/file', (req, res) => {
    const file = store.filePath(req.params.id);
    if (!file) return res.status(404).json({ error: 'Document not found' });
    const doc = store.get(req.params.id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(doc.name)}`);
    res.setHeader('Cache-Control', 'private, max-age=300');
    fs.createReadStream(file).pipe(res);
  });

  app.get('/api/documents/:id/suggestions', async (req, res, next) => {
    try {
      const doc = store.get(req.params.id);
      if (!doc) return res.status(404).json({ error: 'Document not found' });
      // Cached per document + mode so switching from demo to a real key refreshes them once.
      const mode = getMode();
      if (doc.suggestions?.mode === mode && doc.suggestions.questions?.length) return res.json(doc.suggestions);
      const questions = await makeSuggestions(doc, store.index(doc.id));
      const suggestions = { mode, questions: [...questions] };
      if (!questions.fallback) store.setSuggestions(doc.id, suggestions);
      res.json(suggestions);
    } catch (e) {
      next(e);
    }
  });

  app.delete('/api/documents/:id', (req, res) =>
    store.remove(req.params.id) ? res.status(204).end() : res.status(404).json({ error: 'Document not found' }),
  );

  // ---- ask a question (Server-Sent Events over POST) ----
  // Events: sources -> token* / citation* -> done   (or error)
  app.post('/api/documents/:id/ask', aiLimiter, async (req, res) => {
    const doc = store.get(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Document not found' });

    const question = typeof req.body?.question === 'string' ? req.body.question.replace(/\s+/g, ' ').trim() : '';
    if (!question) return res.status(400).json({ error: 'Please type a question.' });
    if (question.length > MAX_QUESTION_CHARS) {
      return res.status(400).json({ error: `Question too long (max ${MAX_QUESTION_CHARS} characters).` });
    }
    const rawHistory = req.body?.history ?? [];
    if (!Array.isArray(rawHistory)) return res.status(400).json({ error: "'history' must be an array." });
    const history = rawHistory
      .slice(-MAX_HISTORY)
      .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
      .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));

    const index = store.index(doc.id);
    const retrieval = retrieve(index, question, history);

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

    // If the browser disconnects (Stop button / closed tab) cancel the upstream request.
    const abort = new AbortController();
    res.on('close', () => { if (!res.writableEnded) abort.abort(); });

    send('sources', {
      overview: retrieval.overview,
      sources: retrieval.passages.map(({ chunk, score }) => ({
        id: chunk.id, page: chunk.page, text: chunk.text, score: Math.round(score * 1000) / 1000,
      })),
    });

    let answer = '';
    let failed = false;
    const citations = [];
    try {
      for await (const ev of streamAnswer({ doc, question, history, retrieval, index, signal: abort.signal })) {
        if (ev.type === 'token') {
          answer += ev.text;
          send('token', { text: ev.text });
        } else if (ev.type === 'citation') {
          citations.push(ev.citation);
          send('citation', ev.citation);
        }
      }
    } catch (err) {
      if (!abort.signal.aborted) {
        failed = true;
        console.error('[ask] stream failed:', err?.name ?? 'Error', err?.status ?? '', String(err?.message ?? '').slice(0, 200));
        send('error', { message: friendlyError(err) });
      }
    }
    if (!res.writableEnded && !abort.signal.aborted && !failed) {
      const found = citations.length > 0 || (answer.trim() !== '' && !answer.includes(NOT_FOUND));
      send('done', { answer: answer.trim(), citations, found, mode: getMode() });
    }
    res.end();
  });

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

  // ---- serve the built React app in production (`npm start`) ----
  const dist = path.resolve(here, '../client/dist');
  if (fs.existsSync(dist)) {
    app.use(express.static(dist));
    app.get(/^\/(?!api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  }

  // ---- central error handler: friendly JSON, never a stack trace ----
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (res.headersSent) return res.end();
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({ error: `File too large. The limit is ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`, code: 'too_large' });
      }
      return res.status(400).json({ error: "Upload exactly one PDF in the multipart field named 'file'.", code: 'bad_upload' });
    }
    if (err instanceof PdfError) return res.status(err.status).json({ error: err.message, code: err.code });
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON body.' });
    if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'Request body too large.' });
    console.error('[error]', err?.message ?? err);
    res.status(500).json({ error: 'Something went wrong on the server. Please try again.' });
  });

  return app;
}
