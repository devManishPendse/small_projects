// Tiny in-memory, per-IP fixed-window rate limiter (no dependency).
// Configure with RATE_LIMIT_MAX (requests per window, 0 = off) and RATE_LIMIT_WINDOW_MS.
export function createRateLimiter({ windowMs = 60_000, max = 60 } = {}) {
  const hits = new Map();
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [ip, h] of hits) if (h.reset <= now) hits.delete(ip);
  }, Math.max(windowMs, 1000));
  sweep.unref?.();

  const middleware = (req, res, next) => {
    if (!max || max <= 0) return next();
    const now = Date.now();
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    let h = hits.get(ip);
    if (!h || h.reset <= now) { h = { count: 0, reset: now + windowMs }; hits.set(ip, h); }
    h.count += 1;
    res.setHeader('RateLimit-Limit', String(max));
    res.setHeader('RateLimit-Remaining', String(Math.max(0, max - h.count)));
    if (h.count > max) {
      const retry = Math.max(1, Math.ceil((h.reset - now) / 1000));
      res.setHeader('Retry-After', String(retry));
      return res.status(429).json({ error: `Too many requests. Please wait ${retry}s and try again.` });
    }
    return next();
  };
  middleware.stop = () => clearInterval(sweep);
  return middleware;
}
