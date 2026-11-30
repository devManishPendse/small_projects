// SINGLE SOURCE OF TRUTH for the date windows, all computed in the *user's* IANA timezone.
//  * SCHEDULING window = [start of today, end of the same calendar day one month later].
//    Creating/editing a task is only allowed inside it ("max 1 month from today").
//  * VIEW window = [1 month back, 12 months ahead]. Everything in it can be listed and browsed
//    (the local calendar is seeded with a year of data) but it never widens what can be scheduled.
// Server routes, the chat bot and the client (via /api/auth/status -> limits) all derive from here.
import { DateTime, IANAZone } from 'luxon';
import { AppError, ErrorCodes } from './errors.js';

export const MAX_MONTHS_AHEAD = 1;
export const VIEW_MONTHS_BACK = 1;
export const VIEW_MONTHS_AHEAD = 12;

// Only real IANA ids are accepted: luxon would also take 'UTC+3', 'system', 'local' or (via Intl) a bare offset like
// '+05:30', but Google rejects those as an event timeZone and 'system' would silently tie the window to the server's zone.
const isIanaZone = (zone) => typeof zone === 'string' && !/^[+-]/.test(zone) && IANAZone.isValidZone(zone);

/** The requested IANA zone; `fallback` when none was requested; UTC when what was requested (or the fallback) is not an IANA id. */
export function resolveTimezone(tz, fallback = process.env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC') {
  const requested = typeof tz === 'string' && tz.trim() ? tz.trim() : fallback;
  return isIanaZone(requested) ? requested : 'UTC';
}

/** @returns {{ min: DateTime, max: DateTime, timezone: string }} */
export function getWindow(timezone, now = new Date()) {
  const zone = resolveTimezone(timezone);
  const today = DateTime.fromJSDate(now).setZone(zone).startOf('day');
  return {
    timezone: zone,
    min: today,
    max: today.plus({ months: MAX_MONTHS_AHEAD }).endOf('day'),
  };
}

/** @returns {{ min: DateTime, max: DateTime, timezone: string }} the browse window (listing only, never scheduling). */
export function getViewWindow(timezone, now = new Date()) {
  const zone = resolveTimezone(timezone);
  const today = DateTime.fromJSDate(now).setZone(zone).startOf('day');
  return {
    timezone: zone,
    min: today.minus({ months: VIEW_MONTHS_BACK }),
    max: today.plus({ months: VIEW_MONTHS_AHEAD }).endOf('day'),
  };
}

/** Serialisable form used by the API: ISO instants + plain yyyy-MM-dd for <input type="date"> min/max. */
export function describeWindow(timezone, now = new Date()) {
  const { min, max, timezone: zone } = getWindow(timezone, now);
  const view = getViewWindow(zone, now);
  return {
    timezone: zone,
    minDate: min.toISODate(),
    maxDate: max.toISODate(),
    minISO: min.toUTC().toISO(),
    maxISO: max.toUTC().toISO(),
    maxMonthsAhead: MAX_MONTHS_AHEAD,
    viewMinDate: view.min.toISODate(),
    viewMaxDate: view.max.toISODate(),
    viewMinISO: view.min.toUTC().toISO(),
    viewMaxISO: view.max.toUTC().toISO(),
  };
}

/** Throws AppError(OUT_OF_RANGE) unless `date` (Date | ISO string | DateTime) is inside the window. */
export function assertWithinWindow(date, timezone, now = new Date(), label = 'Date') {
  const dt = DateTime.isDateTime(date) ? date : DateTime.fromJSDate(date instanceof Date ? date : new Date(date));
  if (!dt.isValid) throw new AppError(ErrorCodes.VALIDATION, `${label} is not a valid date/time.`);
  const { min, max, timezone: zone } = getWindow(timezone, now);
  if (dt < min || dt > max) {
    const fmt = (d) => d.toLocaleString(DateTime.DATE_FULL);
    throw new AppError(
      ErrorCodes.OUT_OF_RANGE,
      `${label} must be between ${fmt(min)} and ${fmt(max)} (at most ${MAX_MONTHS_AHEAD} month from today, ${zone}).`,
    );
  }
  return dt;
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** Date-only bounds cover whole days in the user's zone; offset-less date-times are read in that zone too. */
function parseBound(value, zone, edge) {
  if (!value) return null;
  const iso = DateTime.fromISO(value, { zone });
  const dt = iso.isValid ? iso : DateTime.fromJSDate(new Date(value)).setZone(zone);
  if (!dt.isValid) return null;
  return DATE_ONLY.test(value) ? dt[edge]('day') : dt;
}

/**
 * Clamp a [from,to] listing range into the VIEW window (never throws).
 * @returns {{from: string, to: string} | null} ISO instants, or null when nothing of the requested range lies inside
 *   the view window (outside it, or `from` after `to`) - callers must not send such an empty range to Google, which rejects it.
 */
export function clampRange(from, to, timezone, now = new Date()) {
  const { min, max, timezone: zone } = getViewWindow(timezone, now);
  const lower = parseBound(from, zone, 'startOf');
  const upper = parseBound(to, zone, 'endOf');
  const start = lower && lower > min ? lower : min;
  const end = upper && upper < max ? upper : max;
  return start < end ? { from: start.toUTC().toISO(), to: end.toUTC().toISO() } : null;
}
