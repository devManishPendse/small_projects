// Date/time formatting for replies. Everything is rendered in the user's timezone.
import { DateTime } from 'luxon';

/** Parses a Task.start/end value ("yyyy-MM-dd" for all-day, ISO instant otherwise) into the user's zone. */
export function toZoned(value, zone) {
  return DateTime.fromISO(value, { zone }).setLocale('en-US');
}

export function formatDay(dt, now) {
  const sameYear = dt.year === now.setZone(dt.zone).year;
  return dt.setLocale('en-US').toFormat(sameYear ? 'ccc d LLL' : 'ccc d LLL yyyy');
}

export function formatTime(dt) {
  return dt.setLocale('en-US').toFormat('h:mm a');
}

export function formatDateTime(dt, now) {
  return `${formatDay(dt, now)}, ${formatTime(dt)}`;
}

/** "Fri 28 Nov, 5:00 PM" or "Fri 28 Nov (all day)". */
export function formatTaskWhen(task, zone, now) {
  const start = toZoned(task.start, zone);
  return task.allDay ? `${formatDay(start, now)} (all day)` : formatDateTime(start, now);
}

/** One numbered/bulleted line describing a task. */
export function formatTaskLine(task, zone, now) {
  const flags = [];
  if (task.status === 'done') flags.push('done');
  if (task.priority === 'high') flags.push('high priority');
  if (task.kind === 'reminder') flags.push('reminder');
  if (task.kind === 'event') flags.push('calendar event');
  const suffix = flags.length ? ` (${flags.join(', ')})` : '';
  return `${task.title} - ${formatTaskWhen(task, zone, now)}${suffix}`;
}

export function formatWindow(window, now) {
  return `${formatDay(window.min, now)} and ${window.max.setLocale('en-US').toFormat('ccc d LLL yyyy')}`;
}
