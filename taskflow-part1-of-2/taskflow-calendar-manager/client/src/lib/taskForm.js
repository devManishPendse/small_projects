// Pure helpers behind the task dialog: initial form state, validation that mirrors the
// server rules (docs/ARCHITECTURE.md), and conversion to API payloads.
import { DateTime } from 'luxon';
import { DAY_KEY, dayFromKey, endDayKey, endOf, formatLongDate, startOf } from './dates.js';
import { DEFAULT_REMINDER } from './taskMeta.js';

export const TITLE_MAX = 200;
export const DESCRIPTION_MAX = 2000;
const REMINDER_DURATION_MIN = 15;

const TIME_KEY = 'HH:mm';
const combine = (date, time) => DateTime.fromFormat(`${date} ${time}`, `${DAY_KEY} ${TIME_KEY}`);
const reminderValue = (minutes) => (minutes == null ? 'none' : String(minutes));

/** Next half hour from now, or 09:00 when the chosen day is not today. */
function defaultStart(dateKey) {
  const now = DateTime.now();
  if (dateKey === now.toFormat(DAY_KEY)) {
    return now.plus({ minutes: 30 - (now.minute % 30) }).startOf('minute');
  }
  return dayFromKey(dateKey).set({ hour: 9 });
}

export function createFormState(dateKey, limits) {
  const fallback = DateTime.now().toFormat(DAY_KEY);
  const day = dateKey && dateKey >= limits.minDate && dateKey <= limits.maxDate ? dateKey : fallback;
  const start = defaultStart(day);
  const end = start.plus({ hours: 1 });
  return {
    title: '',
    description: '',
    kind: 'task',
    allDay: false,
    startDate: start.toFormat(DAY_KEY),
    startTime: start.toFormat(TIME_KEY),
    endDate: end.toFormat(DAY_KEY),
    endTime: end.toFormat(TIME_KEY),
    priority: 'medium',
    reminder: reminderValue(DEFAULT_REMINDER.task),
  };
}

export function editFormState(task) {
  const start = startOf(task);
  const end = endOf(task);
  return {
    title: task.title,
    description: task.description ?? '',
    kind: task.kind === 'reminder' ? 'reminder' : 'task',
    allDay: task.allDay,
    startDate: start.toFormat(DAY_KEY),
    startTime: task.allDay ? '09:00' : start.toFormat(TIME_KEY),
    endDate: task.allDay ? endDayKey(task) : end.toFormat(DAY_KEY),
    endTime: task.allDay ? '10:00' : end.toFormat(TIME_KEY),
    priority: task.priority,
    reminder: reminderValue(task.reminderMinutes),
  };
}

/** Keep the event duration when the start moves (like Google Calendar does). */
export function moveStart(form, field, value) {
  const next = { ...form, [field]: value };
  if (form.allDay) {
    if (next.endDate < next.startDate) next.endDate = next.startDate;
    return next;
  }
  const oldStart = combine(form.startDate, form.startTime);
  const oldEnd = combine(form.endDate, form.endTime);
  const newStart = combine(next.startDate, next.startTime);
  if (!oldStart.isValid || !oldEnd.isValid || !newStart.isValid) return next;
  const newEnd = newStart.plus(oldEnd.diff(oldStart));
  return { ...next, endDate: newEnd.toFormat(DAY_KEY), endTime: newEnd.toFormat(TIME_KEY) };
}

export function changeKind(form, kind) {
  const next = { ...form, kind };
  if (kind === 'reminder') next.allDay = false;
  const wasDefault = form.reminder === reminderValue(DEFAULT_REMINDER[form.kind]);
  if (wasDefault) next.reminder = reminderValue(DEFAULT_REMINDER[kind]);
  return next;
}

function timedRange(form, limits) {
  const start = combine(form.startDate, form.startTime);
  if (form.kind !== 'reminder') return { start, end: combine(form.endDate, form.endTime) };
  const windowEnd = DateTime.fromISO(limits.maxISO);
  return { start, end: DateTime.min(start.plus({ minutes: REMINDER_DURATION_MIN }), windowEnd) };
}

function inWindow(dateKey, limits) {
  return dateKey >= limits.minDate && dateKey <= limits.maxDate;
}

/**
 * @param original  the task being edited (undefined when creating). The window rule is only
 *                  re-checked for dates the user actually changed, so an event that started
 *                  yesterday can still have its title or priority edited.
 * @returns {Record<string, string>} field -> message (empty when valid)
 */
export function validate(form, limits, original) {
  const errors = {};
  const title = form.title.trim();
  if (!title) errors.title = 'Give your task a title.';
  else if (title.length > TITLE_MAX) errors.title = `Title must be ${TITLE_MAX} characters or fewer.`;
  if (form.description.length > DESCRIPTION_MAX) errors.description = `Description must be ${DESCRIPTION_MAX} characters or fewer.`;

  const initial = original ? editFormState(original) : null;
  const windowHint = `Choose a date between ${formatLongDate(limits.minDate)} and ${formatLongDate(limits.maxDate)}.`;
  const checkDate = (field, label) => {
    if (!form[field]) errors[field] = `${label} is required.`;
    else if (initial?.[field] !== form[field] && !inWindow(form[field], limits)) errors[field] = windowHint;
  };

  checkDate('startDate', 'Start date');
  if (form.allDay || form.kind !== 'reminder') checkDate('endDate', 'End date');
  if (!form.allDay) {
    if (!form.startTime) errors.startTime = 'Start time is required.';
    if (form.kind !== 'reminder' && !form.endTime) errors.endTime = 'End time is required.';
  }

  if (Object.keys(errors).length) return errors;
  if (form.allDay) {
    if (form.endDate < form.startDate) errors.endDate = 'End date must be on or after the start date.';
  } else if (form.kind !== 'reminder') {
    const { start, end } = timedRange(form, limits);
    if (end <= start) errors[form.endDate === form.startDate ? 'endTime' : 'endDate'] = 'End must be after the start.';
  }
  return errors;
}

function schedulePayload(form, limits) {
  if (form.allDay) {
    const payload = { allDay: true, start: form.startDate };
    // Single-day all-day tasks omit `end`; the server defaults to the next day (exclusive end).
    if (form.endDate !== form.startDate) payload.end = dayFromKey(form.endDate).plus({ days: 1 }).toFormat(DAY_KEY);
    return payload;
  }
  const { start, end } = timedRange(form, limits);
  return { allDay: false, start: start.toISO(), end: end.toISO() };
}

function reminderPayload(form) {
  return form.reminder === 'none' ? null : Number(form.reminder);
}

export function toCreatePayload(form, limits) {
  return {
    title: form.title.trim(),
    description: form.description.trim(),
    kind: form.kind,
    priority: form.priority,
    reminderMinutes: reminderPayload(form),
    ...schedulePayload(form, limits),
  };
}

/** Only the fields that differ from the task being edited. */
export function toPatchPayload(form, limits, task) {
  const initial = editFormState(task);
  const changed = (...fields) => fields.some((f) => form[f] !== initial[f]);
  const patch = {};
  if (changed('title')) patch.title = form.title.trim();
  if (changed('description')) patch.description = form.description.trim();
  if (changed('kind')) patch.kind = form.kind;
  if (changed('priority')) patch.priority = form.priority;
  if (changed('reminder')) patch.reminderMinutes = reminderPayload(form);
  if (changed('allDay', 'startDate', 'startTime', 'endDate', 'endTime', 'kind')) Object.assign(patch, schedulePayload(form, limits));
  return patch;
}
