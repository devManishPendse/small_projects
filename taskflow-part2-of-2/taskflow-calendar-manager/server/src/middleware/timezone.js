import { resolveTimezone } from '../limits.js';

/** Sets req.timezone from the X-Timezone header (validated IANA zone), falling back to DEFAULT_TIMEZONE / server zone / UTC. */
export function timezoneResolver(config) {
  return (req, res, next) => {
    req.timezone = resolveTimezone(req.get('X-Timezone'), config.defaultTimezone);
    next();
  };
}
