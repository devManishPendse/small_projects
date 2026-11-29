import { AppError, ErrorCodes } from '../errors.js';
import { createTaskService } from '../services/taskService.js';

/** Rejects anonymous requests and attaches req.ctx = { user, timezone, mode, tasks } bound to the caller's calendar. */
export function createRequireAuth({ calendar, config, now }) {
  return (req, res, next) => {
    const { session } = req;
    // A persisted Google session is useless if the server was restarted without Google credentials.
    const usable = session && (session.mode !== 'google' || config.mode === 'google');
    if (!usable) return next(new AppError(ErrorCodes.UNAUTHENTICATED, 'Please sign in to continue.'));

    req.ctx = {
      user: session.user,
      mode: session.mode,
      timezone: req.timezone,
      tasks: createTaskService({ gateway: calendar.forSession(session), timezone: req.timezone, now }),
    };
    return next();
  };
}
