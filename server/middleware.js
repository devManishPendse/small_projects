// Tiny hand-written middleware: security headers and an in-memory per-IP rate limiter.

export function securityHeaders(_req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN'); // the app embeds its own PDFs in an <iframe>
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  next();
}

/**
 * Fixed-window limiter. `max` requests per `windowMs` per client IP. max <= 0 disables it.
 * Configure with RATE_LIMIT_MAX / RATE_LIMIT_WINDOW_MS (disabled automatically under NODE_ENV=test).
 */
export function rateLimit({ max, windowMs = 60_000 } = {}) {
  const hits = new Map(); // ip -> { count, resetAt }
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [ip, h] of hits) if (h.resetAt <= now) hits.delete(ip);
  }, windowMs);
  timer.unref?.();

  return (req, res, next) => {
    const limit = max ?? Number(process.env.RATE_LIMIT_MAX ?? 60);
    if (process.env.NODE_ENV === 'test' || !(limit > 0)) return next();
    const now = Date.now();
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    let h = hits.get(ip);
    if (!h || h.resetAt <= now) {
      h = { count: 0, resetAt: now + (Number(process.env.RATE_LIMIT_WINDOW_MS) || windowMs) };
      hits.set(ip, h);
    }
    h.count += 1;
    res.setHeader('RateLimit-Limit', String(limit));
    res.setHeader('RateLimit-Remaining', String(Math.max(0, limit - h.count)));
    if (h.count > limit) {
      res.setHeader('Retry-After', String(Math.ceil((h.resetAt - now) / 1000)));
      return res.status(429).json({ error: 'Too many requests. Please slow down and try again in a moment.' });
    }
    next();
  };
}
