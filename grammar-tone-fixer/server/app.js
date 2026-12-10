import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { rewrite, friendlyError, hasApiKey, getModel } from './llm.js';
import { validateRewriteRequest, MODES, AUDIENCES, MAX_INPUT_CHARS } from './schema.js';
import { createRateLimiter } from './ratelimit.js';

const here = path.dirname(fileURLToPath(import.meta.url));

function securityHeaders(_req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  next();
}

/**
 * @param {{rateLimit?: {max?: number, windowMs?: number} | false}} [options]
 */
export function createApp(options = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(securityHeaders);
  app.use(cors());
  app.use(express.json({ limit: '100kb' }));

  const limiter = options.rateLimit === false
    ? (_req, _res, next) => next()
    : createRateLimiter({
      max: options.rateLimit?.max ?? (process.env.RATE_LIMIT_MAX !== undefined ? Number(process.env.RATE_LIMIT_MAX) : 60),
      windowMs: options.rateLimit?.windowMs ?? (Number(process.env.RATE_LIMIT_WINDOW_MS) || 60_000),
    });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      mode: hasApiKey() ? 'claude' : 'demo',
      model: hasApiKey() ? getModel() : null,
      modes: MODES,
      audiences: AUDIENCES,
      maxChars: MAX_INPUT_CHARS,
    });
  });

  app.post('/api/rewrite', limiter, async (req, res, next) => {
    const { error, value } = validateRewriteRequest(req.body);
    if (error) return res.status(400).json({ error });

    // If the browser goes away (navigation / new request) cancel the upstream Claude call.
    const abort = new AbortController();
    res.on('close', () => { if (!res.writableEnded) abort.abort(); });

    try {
      const result = await rewrite(value, abort.signal);
      return res.json(result);
    } catch (err) {
      if (abort.signal.aborted) return undefined;
      // Log the error class and HTTP status only: upstream messages are not needed to debug and may echo request data.
      console.error('[rewrite] failed:', err?.name, err?.status ?? '', err?.status ? '' : (err?.message ?? err));
      const { status, message } = friendlyError(err);
      return res.status(status).json({ error: message });
    }
  });

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

  // ---- serve the built React app in production (`npm start`) ----
  const dist = path.resolve(here, '../client/dist');
  if (fs.existsSync(dist)) {
    app.use(express.static(dist, { index: false, maxAge: '1h' }));
    app.get(/^\/(?!api).*/, (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(dist, 'index.html'));
    });
  }

  // ---- central error handler: never leaks stack traces ----
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Request body is not valid JSON' });
    if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'Request body is too large' });
    console.error('[server] unhandled error:', err?.message ?? err);
    return res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}
