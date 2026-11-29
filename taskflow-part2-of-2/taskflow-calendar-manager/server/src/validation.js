import { AppError, ErrorCodes } from './errors.js';

/** Parse `input` with a zod schema; failures become a single VALIDATION AppError. */
export function parseWith(schema, input) {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const message = result.error.issues
    .map((issue) => (issue.path.length ? `${issue.path.join('.')}: ${issue.message}` : issue.message))
    .join('; ');
  throw new AppError(ErrorCodes.VALIDATION, message || 'Invalid request.');
}
