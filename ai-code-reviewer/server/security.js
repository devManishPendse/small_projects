// Small, dependency-free security helpers: headers, per-IP rate limiting, bearer auth.
import crypto from 'node:crypto';

export function securityHeaders(_req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  );
  res.removeHeader('X-Powered-By');
  next();
}

/** Fixed-window in-memory limiter. max = 0 disables it. */
export function createRateLimiter({ max, windowMs }) {
  if (!max) return (_req, _res, next) => next();
  const hits = new Map();
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [ip, h] of hits) if (h.reset <= now) hits.delete(ip);
  }, Math.max(windowMs, 1000));
  timer.unref?.();

  return (req, res, next) => {
    const now = Date.now();
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    let h = hits.get(ip);
    if (!h || h.reset <= now) {
      h = { count: 0, reset: now + windowMs };
      hits.set(ip, h);
    }
    h.count += 1;
    res.setHeader('RateLimit-Limit', String(max));
    res.setHeader('RateLimit-Remaining', String(Math.max(0, max - h.count)));
    if (h.count > max) {
      res.setHeader('Retry-After', String(Math.ceil((h.reset - now) / 1000)));
      return res.status(429).json({ error: 'Too many requests. Please slow down and try again shortly.', code: 'rate_limited' });
    }
    next();
  };
}

export const safeEqual = (a, b) => {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
};

/** Requires `Authorization: Bearer <token>` when a token is configured. */
export function requireAccessToken(token) {
  if (!token) return (_req, _res, next) => next();
  return (req, res, next) => {
    const header = req.get('authorization') ?? '';
    const given = header.startsWith('Bearer ') ? header.slice(7) : req.get('x-api-key') ?? '';
    if (given && safeEqual(given, token)) return next();
    res.status(401).json({ error: 'Access token required. Send "Authorization: Bearer <ACCESS_TOKEN>".', code: 'unauthorized' });
  };
}
