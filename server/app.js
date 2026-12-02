import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { generateQuiz } from './generate.js';
import { hasApiKey, getModel, friendlyError, statusFor } from './llm.js';
import { parseRequest, MIN_COUNT, MAX_COUNT } from './validate.js';
import { DEMO_TOPICS, MIN_SOURCE_CHARS, matchTopic, unknownTopicError } from './demo/engine.js';
import { QuizError } from './errors.js';
import { securityHeaders, rateLimiter } from './security.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const intEnv = (name, dflt) => {
  const raw = process.env[name];
  return raw !== undefined && raw !== '' && Number.isFinite(Number(raw)) ? Number(raw) : dflt;
};

/**
 * @param {{generate?: Function, rateLimit?: {max:number, windowMs:number}, maxSourceChars?: number, clientDist?: string|null}} options
 */
export function createApp({
  generate = generateQuiz,
  rateLimit = { max: intEnv('RATE_LIMIT_MAX', 30), windowMs: intEnv('RATE_LIMIT_WINDOW_MS', 60_000) },
  maxSourceChars = intEnv('MAX_SOURCE_CHARS', 20000),
  clientDist = path.resolve(here, '../client/dist'),
} = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(securityHeaders);
  app.use(cors());
  app.use(express.json({ limit: '200kb' }));

  app.get('/api/health', (_req, res) => {
    const live = hasApiKey();
    res.json({ ok: true, mode: live ? 'claude' : 'demo', model: live ? getModel() : null });
  });

  // Topics the offline demo engine knows (the UI shows them as one-click examples).
  app.get('/api/topics', (_req, res) => {
    res.json({ topics: DEMO_TOPICS, limits: { minCount: MIN_COUNT, maxCount: MAX_COUNT, maxSourceChars, minSourceChars: MIN_SOURCE_CHARS } });
  });

  // Demo mode only: lets the UI check a topic BEFORE generating, so "unknown topic" is a normal 200 answer
  // instead of a failed request. POST /api/quizzes still returns 422 unknown_topic if it is called anyway.
  app.get('/api/topics/match', (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 200) : '';
    const match = q.trim() ? matchTopic(q) : null;
    if (match) return res.json({ matched: true, topic: match.entry.name });
    const err = unknownTopicError();
    res.json({ matched: false, topic: null, message: err.message, suggestions: err.extra.suggestions });
  });

  app.post('/api/quizzes', rateLimiter(rateLimit), async (req, res) => {
    const parsed = parseRequest(req.body, { maxSourceChars });
    if (parsed.error) return res.status(400).json({ error: parsed.error, code: 'invalid_request' });

    // Cancel the upstream call when the browser goes away.
    const abort = new AbortController();
    res.on('close', () => { if (!res.writableEnded) abort.abort(); });
    try {
      const quiz = await generate(parsed.value, { signal: abort.signal });
      res.status(201).json(quiz);
    } catch (err) {
      if (abort.signal.aborted) return;
      if (!(err instanceof QuizError)) console.error('[quiz] generation failed:', err?.name, err?.status ?? '', err?.message);
      const body = { error: friendlyError(err), code: err instanceof QuizError ? err.code : 'generation_failed' };
      if (err instanceof QuizError && err.extra?.suggestions) body.suggestions = err.extra.suggestions;
      res.status(statusFor(err)).json(body);
    }
  });

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found', code: 'not_found' }));

  // ---- serve the built React app in production (`npm start`) ----
  if (clientDist && fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    // SPA fallback for client-side routes only: a missing file (/assets/old.js, /.env) is a real 404.
    app.get(/^\/(?!api(\/|$))[^.]*$/, (_req, res) => res.sendFile(path.join(clientDist, 'index.html')));
  }

  // ---- central error handler: never leak stack traces ----
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'Request body is too large.', code: 'too_large' });
    if (err?.type === 'entity.parse.failed' || err instanceof SyntaxError) return res.status(400).json({ error: 'Request body is not valid JSON.', code: 'invalid_json' });
    console.error('[server] unhandled error:', err?.message);
    res.status(500).json({ error: 'Internal server error.', code: 'internal_error' });
  });

  return app;
}
