import { ZodError } from 'zod';
import { AppError, ErrorCodes } from '../errors.js';
import { clearSessionCookie } from './session.js';

const INTERNAL_MESSAGE = 'Something went wrong. Please try again.';

/** Maps anything thrown into an AppError; unknown errors are logged and never leak details. */
function normalise(err) {
  if (err instanceof AppError) return err;
  if (err instanceof ZodError) return new AppError(ErrorCodes.VALIDATION, 'Invalid request.');
  // body-parser errors (malformed JSON, payload too large, ...)
  if (Number.isInteger(err?.status) && err.status >= 400 && err.status < 500) {
    const message = err.type === 'entity.parse.failed' ? 'Request body is not valid JSON.'
      : err.type === 'entity.too.large' ? 'Request body is too large.'
        : 'Request could not be processed.';
    return new AppError(ErrorCodes.VALIDATION, message, err.status);
  }
  return new AppError(ErrorCodes.INTERNAL, INTERNAL_MESSAGE);
}

export function notFoundHandler(req, res, next) {
  next(new AppError(ErrorCodes.NOT_FOUND, `No such API route: ${req.method} ${req.path}`));
}

export function createErrorHandler({ sessions, config }) {
  // eslint-disable-next-line no-unused-vars -- Express identifies error middleware by arity
  return (err, req, res, next) => {
    if (res.headersSent) return next(err);

    const appError = normalise(err);
    if (appError.status >= 500) {
      const cause = err?.cause ?? err;
      const detail = appError.code === ErrorCodes.INTERNAL ? cause?.stack ?? cause : cause?.message;
      console.error(`[${appError.code}] ${req.method} ${req.originalUrl} - ${detail}`);
    }
    // Revoked or expired Google access (or no valid session): drop whatever session the cookie pointed at.
    if (appError.code === ErrorCodes.UNAUTHENTICATED && req.sessionId) {
      sessions.destroy(req.sessionId);
      clearSessionCookie(res, config);
    }
    return res.status(appError.status).json({ error: { code: appError.code, message: appError.message } });
  };
}
