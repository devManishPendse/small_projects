// Task <-> Google Calendar event mapping (the contract in docs/ARCHITECTURE.md).
import { DateTime } from 'luxon';

export const PRIORITIES = ['low', 'medium', 'high'];
export const MANAGED_KINDS = ['task', 'reminder'];
export const STATUSES = ['open', 'done'];
export const MAX_REMINDER_MINUTES = 40320; // Google's upper bound: 4 weeks

const PRIORITY_COLOR = { high: '11', medium: '5', low: '10' };
const DONE_COLOR = '8';

export const colorFor = (status, priority) => (status === 'done' ? DONE_COLOR : PRIORITY_COLOR[priority]);

/** Task-facing representation: ISO with offset for timed, yyyy-MM-dd for all-day. */
export const formatMoment = (dt, allDay) => (allDay ? dt.toISODate() : dt.toISO({ suppressMilliseconds: true }));

/**
 * Google event start/end object. With `clearOther` the unused field is nulled so a PATCH
 * switching between all-day and timed does not leave stale data behind.
 */
export function eventTime(dt, allDay, timezone, { clearOther = false } = {}) {
  if (allDay) return { date: dt.toISODate(), ...(clearOther && { dateTime: null, timeZone: null }) };
  return { dateTime: dt.toISO({ suppressMilliseconds: true }), timeZone: timezone, ...(clearOther && { date: null }) };
}

export const managedProperties = ({ kind, status, priority }) => ({ taskflow: '1', kind, status, priority });

/** `null` = no reminder at all (overrides must be present so Google does not fall back to the calendar default). */
export const popupReminder = (minutes) => ({
  useDefault: false,
  overrides: minutes === null ? [] : [{ method: 'popup', minutes }],
});

/** Full event resource for insertEvent. `schedule` = { allDay, start: DateTime, end: DateTime }. */
export function buildEventResource({ title, description, kind, priority, status, reminderMinutes, schedule, timezone }) {
  return {
    summary: title,
    ...(description && { description }),
    start: eventTime(schedule.start, schedule.allDay, timezone),
    end: eventTime(schedule.end, schedule.allDay, timezone),
    colorId: colorFor(status, priority),
    reminders: popupReminder(reminderMinutes),
    extendedProperties: { private: managedProperties({ kind, status, priority }) },
  };
}

function momentOf(time, timezone) {
  if (time?.date) return { value: time.date, allDay: true };
  const dt = DateTime.fromISO(time?.dateTime ?? '', { zone: timezone });
  return { value: dt.isValid ? formatMoment(dt, false) : '', allDay: false };
}

/** Google event -> Task. Events not created by TaskFlow are read-only `kind: "event"`. */
export function eventToTask(event, timezone) {
  const priv = event.extendedProperties?.private ?? {};
  const managed = priv.taskflow === '1';
  const start = momentOf(event.start, timezone);
  const end = event.end ? momentOf(event.end, timezone) : start;
  const reminder = event.reminders?.useDefault === false ? event.reminders.overrides?.[0] : undefined;

  return {
    id: event.id,
    title: event.summary || '(No title)',
    description: event.description ?? '',
    start: start.value,
    end: end.value,
    allDay: start.allDay,
    status: managed && priv.status === 'done' ? 'done' : 'open',
    priority: managed && PRIORITIES.includes(priv.priority) ? priv.priority : 'medium',
    kind: managed ? (priv.kind === 'reminder' ? 'reminder' : 'task') : 'event',
    reminderMinutes: Number.isInteger(reminder?.minutes) ? reminder.minutes : null,
    managed,
    recurring: Boolean(event.recurringEventId),
    htmlLink: event.htmlLink ?? null,
  };
}
