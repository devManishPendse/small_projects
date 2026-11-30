import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.js';
import { HttpError } from './github.js';
import { createReviewer } from './review/index.js';
import { createService } from './service.js';
import { createWebhook } from './webhook.js';
import { createRateLimiter, requireAccessToken, securityHeaders } from './security.js';

const here = path.dirname(fileURLToPath(import.meta.url));

/**
 * @param {object} [options]
 * @param {object} [options.config]      result of loadConfig() (tests pass an isolated one)
 * @param {Function} [options.fetchImpl] fetch used for GitHub calls (inject a mock in tests)
 * @param {object} [options.anthropicClient] fake Anthropic client for tests
 */
export function createApp({ config = loadConfig(), fetchImpl = globalThis.fetch, anthropicClient } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback');
  app.use(securityHeaders);
  // No CORS: the UI is served from this origin (in dev, Vite proxies /api), so other websites
  // can never call this API from a visitor's browser with your GitHub / Anthropic credentials.
  app.use(
    express.json({
      limit: '2mb',
      verify: (req, _res, buf) => {
        req.rawBody = buf; // needed for webhook signature verification
      },
    }),
  );

  const reviewer = createReviewer(config, { client: anthropicClient });
  const service = createService({ config, fetchImpl, reviewer });
  const webhook = createWebhook({ config, service, reviewer });
  app.locals.webhookIdle = webhook.idle;
  app.locals.config = config;

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      mode: reviewer.mode,
      model: reviewer.model,
      githubToken: Boolean(config.githubToken),
      webhook: Boolean(config.webhookSecret),
      authRequired: Boolean(config.accessToken),
      limits: { maxPastedDiffKb: Math.round(config.maxPastedDiffBytes / 1024), maxFiles: config.maxFiles },
    });
  });

  const guard = [createRateLimiter(config.rateLimit), requireAccessToken(config.accessToken)];
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);

  app.post('/api/pr/load', ...guard, wrap(async (req, res) => res.json(await service.load(req.body))));

  app.post(
    '/api/pr/review',
    ...guard,
    wrap(async (req, res) => {
      // cancel the upstream Claude call if the browser goes away (Cancel button / closed tab)
      const abort = new AbortController();
      res.on('close', () => {
        if (!res.writableEnded) abort.abort();
      });
      try {
        const result = await service.review(req.body, { signal: abort.signal });
        if (!abort.signal.aborted) res.json(result);
      } catch (err) {
        if (abort.signal.aborted) return; // the client went away: nobody is listening for the error
        throw err;
      }
    }),
  );

  app.post('/api/pr/post', ...guard, wrap(async (req, res) => res.json(await service.post(req.body))));

  app.post('/api/webhook', wrap((req, res) => webhook.handler(req, res)));
  app.get('/api/webhook/events', requireAccessToken(config.accessToken), webhook.listEvents);

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found', code: 'not_found' }));

  // ---- serve the built React app in production (`npm start`) ----
  const dist = path.resolve(here, '../client/dist');
  if (fs.existsSync(dist)) {
    app.use(express.static(dist, { index: false, maxAge: '1h' }));
    app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  }

  // ---- central error handler: never leak stack traces ----
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: err.message, code: err.code });
    }
    if (err?.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Request body is too large.', code: 'too_large' });
    }
    if (err?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
      return res.status(400).json({ error: 'Request body is not valid JSON.', code: 'bad_json' });
    }
    console.error('[server] unhandled error:', err?.message ?? err);
    res.status(500).json({ error: 'Internal server error.', code: 'internal' });
  });

  return app;
}
