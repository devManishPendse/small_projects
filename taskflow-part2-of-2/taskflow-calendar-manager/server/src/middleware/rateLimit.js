import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { AppError } from '../errors.js';

// Not part of ErrorCodes (shared module); clients treat unknown codes via their HTTP status.
const RATE_LIMITED = 'RATE_LIMITED';

function limiter({ windowMs, limit, message, keyGenerator }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator,
    handler: (req, res, next) => next(new AppError(RATE_LIMITED, message, 429)),
  });
}

const byIp = (req) => ipKeyGenerator(req.ip);
const bySession = (req) => req.sessionId ?? ipKeyGenerator(req.ip);

export function createLimiters() {
  return {
    auth: limiter({
      windowMs: 15 * 60 * 1000,
      limit: 60,
      message: 'Too many sign-in attempts. Please try again in a few minutes.',
      keyGenerator: byIp,
    }),
    chat: limiter({
      windowMs: 60 * 1000,
      limit: 30,
      message: 'You are sending messages too quickly. Please wait a moment.',
      keyGenerator: bySession,
    }),
  };
}
