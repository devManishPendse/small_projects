import { AppError, ErrorCodes } from '../errors.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
export const CSRF_HEADER = 'x-requested-with';
export const CSRF_VALUE = 'taskflow';

/** Defence in depth next to SameSite=Lax: a custom header cannot be sent cross-site without a CORS preflight. */
export function csrfGuard(req, res, next) {
  if (SAFE_METHODS.has(req.method) || req.get(CSRF_HEADER) === CSRF_VALUE) return next();
  return next(new AppError(ErrorCodes.FORBIDDEN, `Missing "X-Requested-With: ${CSRF_VALUE}" header.`));
}
