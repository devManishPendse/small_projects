import path from 'node:path';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { buildConfig } from './config.js';
import { createCalendarProvider, createLocalCalendars } from './calendar/index.js';
import { devCors } from './middleware/cors.js';
import { csrfGuard } from './middleware/csrf.js';
import { createErrorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createLimiters } from './middleware/rateLimit.js';
import { createRequireAuth } from './middleware/requireAuth.js';
import { SessionStore, attachSession } from './middleware/session.js';
import { timezoneResolver } from './middleware/timezone.js';
import { authRoutes } from './routes/auth.js';
import { chatRoutes } from './routes/chat.js';
import { healthRoutes } from './routes/health.js';
import { taskRoutes } from './routes/tasks.js';

const securityHeaders = helmet({
  contentSecurityPolicy: {
    directives: {
      'img-src': ["'self'", 'data:', 'https://*.googleusercontent.com'], // Google profile pictures
      'upgrade-insecure-requests': null, // would break plain-http local runs of the production build
    },
  },
});

function noStore(req, res, next) {
  res.set('Cache-Control', 'no-store');
  next();
}

/** Serves the built SPA; unknown GETs fall back to index.html so client-side routes survive a reload. */
function mountClient(app, distDir) {
  app.use(express.static(distDir, {
    index: false,
    setHeaders: (res, filePath) => {
      const hashedAsset = filePath.includes(`${path.sep}assets${path.sep}`);
      res.setHeader('Cache-Control', hashedAsset ? 'public, max-age=31536000, immutable' : 'no-cache');
    },
  }));
  app.get('/{*splat}', (req, res, next) => {
    res.set('Cache-Control', 'no-cache');
    res.sendFile(path.join(distDir, 'index.html'), (err) => err && next(err));
  });
}

/**
 * @param {object} options
 * @param {Record<string,string|undefined>} [options.env]  environment (see config.js)
 * @param {() => Date} [options.now]  clock, injectable for deterministic tests
 * @param {string|null} [options.clientDist]  built client directory to serve (production)
 */
export function createApp({ env = process.env, now = () => new Date(), clientDist = null } = {}) {
  const config = buildConfig(env);
  const sessions = new SessionStore({ filePath: config.sessionFile, now });
  const calendar = createCalendarProvider({ config, sessions });
  const localCalendars = createLocalCalendars({ config, now });
  const limiters = createLimiters();
  const requireAuth = createRequireAuth({ calendar, config, now });

  const app = express();
  app.locals.config = config;
  app.locals.sessions = sessions;
  if (config.trustProxy !== false) app.set('trust proxy', config.trustProxy);

  app.use(securityHeaders);
  app.use(cookieParser(config.sessionSecret));
  if (!config.isProduction) app.use(devCors(config));

  const api = express.Router();
  api.use(noStore, timezoneResolver(config), attachSession(sessions), csrfGuard);
  api.use(express.json({ limit: '32kb' }));
  api.use('/health', healthRoutes(config));
  api.use('/auth', authRoutes({ config, sessions, now, limiter: limiters.auth, localCalendars }));
  api.use('/tasks', requireAuth, taskRoutes({ now }));
  api.use('/chat', requireAuth, limiters.chat, chatRoutes({ env, now }));
  api.use(notFoundHandler);
  app.use('/api', api);

  if (clientDist) mountClient(app, clientDist);
  app.use(createErrorHandler({ sessions, config }));
  return app;
}
