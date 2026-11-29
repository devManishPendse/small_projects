// Shared error type. Every handled failure is an AppError; the global error
// middleware serialises it as { error: { code, message } } with `status`.
export const ErrorCodes = Object.freeze({
  VALIDATION: 'VALIDATION',           // 400 bad input
  UNAUTHENTICATED: 'UNAUTHENTICATED', // 401 no/expired session or revoked Google access
  FORBIDDEN: 'FORBIDDEN',             // 403 e.g. editing a calendar event not created by TaskFlow
  NOT_FOUND: 'NOT_FOUND',             // 404
  OUT_OF_RANGE: 'OUT_OF_RANGE',       // 422 date outside [start of today, end of today + 1 month]
  GOOGLE_ERROR: 'GOOGLE_ERROR',       // 502 upstream Google API failure
  INTERNAL: 'INTERNAL',               // 500
});

const STATUS = {
  VALIDATION: 400, UNAUTHENTICATED: 401, FORBIDDEN: 403, NOT_FOUND: 404,
  OUT_OF_RANGE: 422, GOOGLE_ERROR: 502, INTERNAL: 500,
};

export class AppError extends Error {
  constructor(code, message, status = STATUS[code] ?? 500) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.status = status;
  }
}
