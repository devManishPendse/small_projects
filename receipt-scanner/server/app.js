import express from 'express';
import cors from 'cors';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { detectImageType, validateExpense, computeCheck } from './receipt.js';
import { parseFilters, filterExpenses, sortExpenses, summarize, toCsv } from './query.js';
import { scanReceipt, ScanError, hasApiKey, MODEL } from './llm.js';
import { newId, IMAGE_ID_RE } from './store.js';
import { SAMPLES, samplePath } from './samples.js';
import { securityHeaders, rateLimit } from './middleware.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

const localOrigin = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

function corsOptions() {
  const configured = (process.env.CORS_ORIGIN || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (configured.includes('*')) return { origin: true };
  // Default: only pages served from localhost may call the API from another origin (e.g. a different dev port).
  return { origin: (origin, cb) => cb(null, !origin || localOrigin.test(origin) || configured.includes(origin)) };
}

/**
 * @param {ReturnType<import('./store.js').createStore>} store
 * @param {{ rateLimitMax?: number, scan?: typeof scanReceipt, staticDir?: string }} [opts]
 */
export function createApp(store, opts = {}) {
  const scan = opts.scan || scanReceipt;
  const app = express();
  app.disable('x-powered-by');
  app.use(securityHeaders);
  app.use(cors(corsOptions()));
  app.use(express.json({ limit: '1mb' }));

  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 5 } });
  const envLimit = process.env.RATE_LIMIT_PER_MIN;
  const envMax = envLimit !== undefined && envLimit.trim() !== '' && Number.isFinite(Number(envLimit)) ? Number(envLimit) : 30; // "0" must stay 0 (limiter off)
  const scanLimiter = rateLimit({ max: opts.rateLimitMax ?? envMax });

  const bad = (res, message, status = 400, extra = {}) => res.status(status).json({ error: message, ...extra });
  const withCheck = (e) => ({ ...e, check: computeCheck(e) });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, mode: hasApiKey() ? 'claude' : 'demo', model: hasApiKey() ? MODEL : null, expenses: store.all().length });
  });

  // ---- sample receipts (power the "Try a sample receipt" gallery) ----
  app.get('/api/samples', (_req, res) => {
    res.json(SAMPLES.map((s) => ({ ...s, url: `/api/samples/${s.id}/image` })));
  });

  app.get('/api/samples/:id/image', (req, res) => {
    const p = samplePath(req.params.id);
    if (!p || !fs.existsSync(p)) return bad(res, 'Sample not found', 404);
    res.type('image/png').set('Cache-Control', 'public, max-age=86400').sendFile(p);
  });

  // ---- scan: multipart upload -> structured extraction ----
  app.post('/api/scan', scanLimiter, upload.single('image'), async (req, res, next) => {
    try {
      if (!req.file) return bad(res, 'Attach a receipt image in the "image" form field.', 400, { code: 'no_file' });
      const type = detectImageType(req.file.buffer);
      if (!type) return bad(res, 'Unsupported file. Upload a JPG, PNG or WebP image.', 415, { code: 'unsupported_type' });

      const abort = new AbortController();
      res.on('close', () => { if (!res.writableFinished) abort.abort(); });

      const result = await scan({ buffer: req.file.buffer, mime: type.mime, filename: req.file.originalname, signal: abort.signal });
      if (abort.signal.aborted) return undefined;

      // Only keep the image once extraction succeeded; it is attached to an expense when the user saves.
      const imageId = newId('rc');
      store.saveImage(imageId, type.ext, req.file.buffer);
      return res.json({
        imageId,
        imageUrl: `/api/receipts/${imageId}`,
        mode: result.mode,
        demo: result.mode === 'demo',
        label: result.label,
        model: result.model,
        extraction: result.extraction,
        check: computeCheck(result.extraction),
      });
    } catch (err) {
      return next(err);
    }
  });

  // ---- stored receipt images ----
  app.get('/api/receipts/:imageId', (req, res) => {
    const found = IMAGE_ID_RE.test(req.params.imageId) ? store.imagePath(req.params.imageId) : null;
    if (!found) return bad(res, 'Receipt image not found', 404);
    res.type(found.mime).set('Cache-Control', 'private, max-age=86400').sendFile(found.path);
  });

  // ---- expenses CRUD ----
  const listFor = (query) => {
    const { filters, error } = parseFilters(query);
    if (error) return { error };
    const rows = sortExpenses(filterExpenses(store.all(), filters), filters.sort, filters.order);
    return { rows, filters };
  };

  app.get('/api/expenses', (req, res) => {
    const { rows, error } = listFor(req.query);
    if (error) return bad(res, error);
    return res.json({ count: rows.length, expenses: rows.map(withCheck) });
  });

  app.get('/api/expenses/summary', (req, res) => {
    const { filters, error } = parseFilters(req.query);
    if (error) return bad(res, error);
    let today;
    if (req.query.today !== undefined) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(req.query.today))) return bad(res, 'today must be YYYY-MM-DD');
      today = String(req.query.today);
    }
    return res.json(summarize(filterExpenses(store.all(), filters), store.all(), today));
  });

  app.get('/api/expenses/export.csv', (req, res) => {
    const { rows, error } = listFor(req.query);
    if (error) return bad(res, error);
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', `attachment; filename="receiptlens-expenses-${new Date().toISOString().slice(0, 10)}.csv"`);
    return res.send(toCsv(rows));
  });

  app.get('/api/expenses/export.json', (req, res) => {
    const { rows, error } = listFor(req.query);
    if (error) return bad(res, error);
    res.set('Content-Disposition', `attachment; filename="receiptlens-expenses-${new Date().toISOString().slice(0, 10)}.json"`);
    return res.json({ exportedAt: new Date().toISOString(), count: rows.length, expenses: rows });
  });

  app.get('/api/expenses/:id', (req, res) => {
    const e = store.get(req.params.id);
    return e ? res.json(withCheck(e)) : bad(res, 'Expense not found', 404);
  });

  const parseExpense = (body, res) => {
    const { value, errors } = validateExpense(body);
    if (errors) { bad(res, errors.join('; '), 400, { errors }); return null; }
    if (body?.imageId !== undefined && body.imageId !== null && !value.imageId) {
      bad(res, 'imageId is not a valid receipt image id', 400); return null;
    }
    if (value.imageId && !store.imageExists(value.imageId)) {
      bad(res, 'imageId does not match an uploaded receipt (it may have expired - scan the receipt again)', 400); return null;
    }
    return value;
  };

  app.post('/api/expenses', (req, res) => {
    const value = parseExpense(req.body, res);
    return value ? res.status(201).json(withCheck(store.create(value))) : undefined;
  });

  app.put('/api/expenses/:id', (req, res) => {
    if (!store.get(req.params.id)) return bad(res, 'Expense not found', 404);
    const value = parseExpense(req.body, res);
    return value ? res.json(withCheck(store.replace(req.params.id, value))) : undefined;
  });

  app.patch('/api/expenses/:id', (req, res) => {
    const current = store.get(req.params.id);
    if (!current) return bad(res, 'Expense not found', 404);
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) return bad(res, 'Request body must be a JSON object');
    const merged = { ...current, ...req.body };
    delete merged.id; delete merged.createdAt; delete merged.updatedAt;
    const value = parseExpense(merged, res);
    return value ? res.json(withCheck(store.replace(req.params.id, value))) : undefined;
  });

  app.delete('/api/expenses/:id', (req, res) =>
    store.remove(req.params.id) ? res.json({ deleted: req.params.id }) : bad(res, 'Expense not found', 404),
  );

  app.use('/api', (_req, res) => bad(res, 'Not found', 404));

  // ---- serve the built React app in production (`npm start`) ----
  const dist = opts.staticDir || path.resolve(here, '../client/dist');
  if (fs.existsSync(dist)) {
    app.use(express.static(dist));
    app.get(/^\/(?!api(\/|$)).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  }

  // ---- central error handler: friendly JSON, never a stack trace ----
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') return bad(res, `That image is larger than ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`, 413, { code: 'file_too_large' });
      if (err.code === 'LIMIT_UNEXPECTED_FILE') return bad(res, 'Send exactly one file in the "image" form field.', 400, { code: 'bad_field' });
      return bad(res, 'The upload could not be read.', 400, { code: 'bad_upload' });
    }
    if (err?.type === 'entity.parse.failed') return bad(res, 'Request body is not valid JSON.');
    if (err?.type === 'entity.too.large') return bad(res, 'Request body is too large.', 413);
    if (err instanceof ScanError) {
      if (err.code === 'aborted') return undefined;
      return bad(res, err.message, err.status, { code: err.code });
    }
    console.error('[server] unhandled error:', err?.message ?? err);
    return bad(res, 'Something went wrong on the server.', 500);
  });

  return app;
}
