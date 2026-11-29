import { randomBytes, timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import { AppError, ErrorCodes } from '../errors.js';
import { describeWindow } from '../limits.js';
import { OAuthError, buildAuthUrl, createOAuthClient, exchangeCode } from '../calendar/googleAuth.js';
import { clearSessionCookie, setSessionCookie } from '../middleware/session.js';

const STATE_COOKIE = 'tf_oauth_state';
const STATE_TTL_MS = 10 * 60 * 1000;
const DEMO_USER = Object.freeze({ name: 'Demo User', email: 'demo@taskflow.local', picture: null });

const publicUser = (user) => (user ? { name: user.name, email: user.email, picture: user.picture ?? null } : null);

function statesMatch(expected, actual) {
  if (typeof expected !== 'string' || typeof actual !== 'string') return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(actual);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function authRoutes({ config, sessions, now, limiter, localCalendars }) {
  const router = Router();
  // The state cookie only needs to reach the callback; scope it there.
  const stateCookie = { httpOnly: true, sameSite: 'lax', secure: config.isProduction, path: '/api/auth/google' };

  const redirectToClient = (res, params = {}) => {
    const url = new URL(config.clientUrl);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    res.redirect(url.href);
  };

  /** Replace any existing session (prevents fixation) and set the cookie for the new one. */
  const startSession = (req, res, data) => {
    if (req.sessionId) sessions.destroy(req.sessionId);
    const session = sessions.create(data);
    setSessionCookie(res, session, config);
    return session;
  };

  router.get('/status', (req, res) => {
    const { session } = req;
    res.json({
      authenticated: Boolean(session),
      mode: session?.mode ?? config.mode,
      demoAllowed: config.allowDemo,
      chat: config.chat,
      user: publicUser(session?.user),
      limits: describeWindow(req.timezone, now()),
    });
  });

  router.get('/google', limiter, (req, res) => {
    if (config.mode !== 'google') {
      throw new AppError(ErrorCodes.VALIDATION, 'Google sign-in is not configured on this server (local calendar mode). Use the local calendar login instead.');
    }
    const state = randomBytes(24).toString('base64url');
    res.cookie(STATE_COOKIE, state, { ...stateCookie, maxAge: STATE_TTL_MS });
    res.redirect(buildAuthUrl(createOAuthClient(config.google), state));
  });

  router.get('/google/callback', limiter, async (req, res) => {
    const expectedState = req.cookies?.[STATE_COOKIE];
    res.clearCookie(STATE_COOKIE, stateCookie);

    if (config.mode !== 'google') return redirectToClient(res, { auth: 'error', reason: 'not_configured' });
    if (!statesMatch(expectedState, req.query.state)) return redirectToClient(res, { auth: 'error', reason: 'invalid_state' });
    if (typeof req.query.code !== 'string' || !req.query.code) {
      const denied = req.query.error === 'access_denied';
      return redirectToClient(res, { auth: 'error', reason: denied ? 'access_denied' : 'missing_code' });
    }

    try {
      const { user, tokens } = await exchangeCode(createOAuthClient(config.google), req.query.code, config.google.clientId);
      startSession(req, res, { mode: 'google', user, tokens });
      return redirectToClient(res);
    } catch (err) {
      const reason = err instanceof OAuthError ? err.reason : 'server_error';
      console.warn(`[auth] Google sign-in failed (${reason}):`, err.cause?.message ?? err.message);
      return redirectToClient(res, { auth: 'error', reason });
    }
  });

  router.post('/demo', limiter, (req, res) => {
    if (!config.allowDemo) throw new AppError(ErrorCodes.FORBIDDEN, 'Local calendar login is disabled on this server.');
    startSession(req, res, {
      mode: 'demo',
      user: DEMO_USER,
      calendar: localCalendars.open(req.timezone),
    });
    res.json({ ok: true });
  });

  router.post('/logout', limiter, (req, res) => {
    if (req.sessionId) sessions.destroy(req.sessionId);
    clearSessionCookie(res, config);
    res.json({ ok: true });
  });

  return router;
}
