import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { LANGUAGES, LEVELS, isLanguage, isLevel, detectLanguage } from './languages.js';
import { friendlyError, hasApiKey, statusFor, MODEL } from './llm.js';
import { explain } from './explain.js';
import { toMarkdown } from './markdown.js';
import { SAMPLES } from './samples.js';
import { securityHeaders, rateLimit, CSP } from './middleware.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const intEnv = (name, fallback) => (Number.isFinite(Number(process.env[name])) && Number(process.env[name]) > 0 ? Number(process.env[name]) : fallback);

/**
 * @param {{rateLimit?: false | {windowMs?: number, max?: number}, maxCodeChars?: number}} [options]
 */
export function createApp(options = {}) {
  const maxCodeChars = options.maxCodeChars ?? intEnv('MAX_CODE_CHARS', 30000);
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', process.env.TRUST_PROXY === '1');
  app.use(securityHeaders);
  app.use(cors({ origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',').map((s) => s.trim()) : true }));
  app.use(express.json({ limit: '200kb' }));

  // Explicit options win (tests); otherwise RATE_LIMIT_ENABLED=false switches the limiter off.
  const limiterOff = options.rateLimit === false || (options.rateLimit === undefined && process.env.RATE_LIMIT_ENABLED === 'false');
  const limiter = limiterOff
    ? (_req, _res, next) => next()
    : rateLimit(options.rateLimit ?? { windowMs: intEnv('RATE_LIMIT_WINDOW_MS', 60_000), max: intEnv('RATE_LIMIT_MAX', 40) });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, mode: hasApiKey() ? 'claude' : 'demo', model: hasApiKey() ? MODEL : null });
  });

  app.get('/api/languages', (_req, res) => {
    res.json({ languages: LANGUAGES.map(({ id, label }) => ({ id, label })), levels: LEVELS, maxCodeChars });
  });

  app.get('/api/samples', (_req, res) => res.json({ samples: SAMPLES }));

  app.post('/api/detect', (req, res) => {
    const code = req.body?.code;
    if (typeof code !== 'string') return res.status(400).json({ error: '"code" must be a string' });
    res.json(detectLanguage(code.slice(0, maxCodeChars)));
  });

  app.post('/api/explain', limiter, async (req, res, next) => {
    const body = req.body ?? {};
    const rawCode = body.code;
    const language = body.language ?? 'auto';
    const level = body.level ?? 'intermediate';

    if (typeof rawCode !== 'string' || !rawCode.trim()) return res.status(400).json({ error: 'Paste some code to explain ("code" is required).' });
    if (rawCode.length > maxCodeChars) {
      return res.status(400).json({ error: `Code is too long (${rawCode.length.toLocaleString('en-US')} characters, max ${maxCodeChars.toLocaleString('en-US')}).` });
    }
    const code = rawCode.replace(/\s+$/, ''); // trailing blank lines are not code: keep line counts honest
    if (language !== 'auto' && !isLanguage(language)) return res.status(400).json({ error: `Unknown language "${String(language).slice(0, 40)}".` });
    if (!isLevel(level)) return res.status(400).json({ error: `Unknown level "${String(level).slice(0, 40)}". Use eli5, beginner, intermediate or expert.` });

    // Cancel the upstream Claude request if the browser disconnects (Cancel button / closed tab).
    const abort = new AbortController();
    res.on('close', () => { if (!res.writableFinished) abort.abort(); });

    try {
      const { explanation, meta } = await explain({ code, language, level }, abort.signal);
      if (abort.signal.aborted) return undefined;
      const markdown = toMarkdown(explanation, { code, language: meta.language, level, mode: meta.mode });
      return res.json({ explanation, meta, markdown });
    } catch (err) {
      if (abort.signal.aborted) return undefined;
      console.error('[explain] failed:', err?.name ?? 'Error', err?.status ?? '', err?.message ?? '');
      return res.status(statusFor(err)).json({ error: friendlyError(err) });
    }
  });

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

  // ---- serve the built React app in production (`npm start`) ----
  const dist = path.resolve(here, '../client/dist');
  if (fs.existsSync(dist)) {
    app.use(express.static(dist, { setHeaders: (res, file) => { if (file.endsWith('.html')) res.setHeader('Content-Security-Policy', CSP); } }));
    app.get(/^\/(?!api).*/, (_req, res) => {
      res.setHeader('Content-Security-Policy', CSP);
      res.sendFile(path.join(dist, 'index.html'));
    });
  }

  // Central error handler: malformed JSON, oversized bodies, anything unexpected. No stack traces to clients.
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Request body is not valid JSON.' });
    if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'Request body is too large.' });
    console.error('[server] unexpected error:', err?.message ?? err);
    return res.status(500).json({ error: 'Internal server error.' });
  });

  return app;
}
