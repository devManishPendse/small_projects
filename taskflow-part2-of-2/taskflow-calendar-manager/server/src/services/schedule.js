// Turns user-supplied start/end/allDay into validated, timezone-aware DateTimes inside the 1-month window.
import { DateTime } from 'luxon';
import { AppError, ErrorCodes } from '../errors.js';
import { assertWithinWindow, getWindow } from '../limits.js';
import { formatMoment } from './taskMapper.js';

const DEFAULT_MINUTES = { task: 60, reminder: 15 };
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export const isDateOnly = (value) => DATE_ONLY.test(value);

const invalid = (message) => new AppError(ErrorCodes.VALIDATION, message);

function parseMoment(value, timezone, label) {
  const dt = DateTime.fromISO(value, { zone: timezone });
  if (!dt.isValid) throw invalid(`${label} is not a valid date or date-time.`);
  return dt;
}

function defaultTimedEnd(start, kind, timezone, now) {
  const end = start.plus({ minutes: DEFAULT_MINUTES[kind] });
  const { max } = getWindow(timezone, now);
  return start < max && end > max ? max : end;
}

/**
 * All-day: `end` is EXCLUSIVE (like Google and the Task type); default = start + 1 day.
 * Timed: default end = start + 60 min (task) / 15 min (reminder), capped at the end of the window so a default-length
 * task late on the last allowed day is still accepted.
 * Both the first and the last covered instant must be inside the window; `checkStart: false` (edits that leave the
 * start untouched) skips the first, so an in-progress task that began before today can still be extended or retyped.
 * @returns {{ allDay: boolean, start: DateTime, end: DateTime }}
 */
export function resolveSchedule({ start, end, allDay }, { timezone, kind, now, checkStart = true }) {
  const isAllDay = allDay ?? isDateOnly(start);
  if (!isAllDay && (isDateOnly(start) || (end && isDateOnly(end)))) {
    throw invalid('Timed tasks need a time (e.g. 2026-12-01T09:00); use allDay: true for date-only tasks.');
  }

  const startAt = parseMoment(start, timezone, 'Start');
  const endAt = end ? parseMoment(end, timezone, 'End') : null;
  const schedule = isAllDay
    ? { allDay: true, start: startAt.startOf('day'), end: endAt ? endAt.startOf('day') : startAt.startOf('day').plus({ days: 1 }) }
    : { allDay: false, start: startAt, end: endAt ?? defaultTimedEnd(startAt, kind, timezone, now) };

  if (schedule.end <= schedule.start) {
    throw invalid(isAllDay
      ? 'End date must be after the start date (the end of an all-day task is exclusive).'
      : 'End must be after start.');
  }

  const lastInstant = isAllDay ? schedule.end.minus({ days: 1 }).endOf('day') : schedule.end;
  if (checkStart) assertWithinWindow(schedule.start, timezone, now, 'Start date');
  assertWithinWindow(lastInstant, timezone, now, 'End date');
  return schedule;
}

/** True when `start` denotes the task's current start instant (or day, for all-day tasks), however it is formatted. */
function sameStart(existing, start, allDay, timezone) {
  const normalise = (value, label) => {
    const dt = parseMoment(value, timezone, label);
    return (allDay ? dt.startOf('day') : dt).toMillis();
  };
  return normalise(start, 'Start') === normalise(existing.start, 'Start');
}

/** Keep the existing length when only the start moves. */
function endAfterMove(existing, newStart, allDay, timezone) {
  if (newStart === existing.start) return existing.end;
  const span = parseMoment(existing.end, timezone, 'End').diff(parseMoment(existing.start, timezone, 'Start'));
  const moved = parseMoment(newStart, timezone, 'Start');
  return formatMoment(allDay ? moved.startOf('day').plus({ days: Math.round(span.as('days')) }) : moved.plus(span), allDay);
}

/**
 * Schedule after applying a PATCH to `existing` (a Task). Missing pieces come from the existing task;
 * switching all-day <-> timed requires an explicit new start.
 * @returns {{ allDay: boolean, start: DateTime, end: DateTime, flipped: boolean }}
 */
export function resolveScheduleUpdate(existing, patch, { timezone, kind, now }) {
  const allDay = patch.allDay ?? (patch.start === undefined ? existing.allDay : isDateOnly(patch.start));
  const flipped = allDay !== existing.allDay;
  if (flipped && patch.start === undefined) throw invalid('A new start is required when switching between all-day and timed.');

  const start = patch.start ?? existing.start;
  const end = patch.end ?? (flipped ? undefined : endAfterMove(existing, start, allDay, timezone));
  const checkStart = flipped || !sameStart(existing, start, allDay, timezone);
  return { ...resolveSchedule({ start, end, allDay }, { timezone, kind, now, checkStart }), flipped };
}
