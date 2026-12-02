/** An error that is safe to show to the client (message + HTTP status + machine-readable code). */
export class QuizError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.name = 'QuizError';
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}
