// Date helpers. Everything is rendered in the user's timezone (luxon's default zone, which
// is the browser zone - the same one sent to the server in X-Timezone).
// All-day tasks follow Google's convention: `end` is the EXCLUSIVE end date.
import { DateTime, Info } from 'luxon';

export const DAY_KEY = 'yyyy-MM-dd';

export const todayKey = () => DateTime.now().toFormat(DAY_KEY);
export const dayFromKey = (key) => DateTime.fromFormat(key, DAY_KEY);

/** Task start/end as DateTimes in the user's zone. */
export function startOf(task) {
  return task.allDay ? DateTime.fromISO(task.start).startOf('day') : DateTime.fromISO(task.start);
}

export function endOf(task) {
  return task.allDay ? DateTime.fromISO(task.end).startOf('day') : DateTime.fromISO(task.end);
}

export const startDayKey = (task) => startOf(task).toFormat(DAY_KEY);

/** Last calendar day (inclusive) the task touches. */
export function endDayKey(task) {
  const start = startOf(task);
  const end = endOf(task);
  if (!end.isValid || end <= start) return start.toFormat(DAY_KEY);
  // Both all-day and timed ranges end just before `end`, so a task ending at midnight stays on the previous day.
  return end.minus({ milliseconds: 1 }).toFormat(DAY_KEY);
}

/** True when `dayKey` falls on one of the days the task spans. */
export function occursOn(task, dayKey) {
  return startDayKey(task) <= dayKey && dayKey <= endDayKey(task);
}

export function isOverdue(task, now = DateTime.now()) {
  return task.kind !== 'event' && task.status === 'open' && endOf(task) < now;
}

export function compareByStart(a, b) {
  return startOf(a) - startOf(b) || Number(b.allDay) - Number(a.allDay);
}

const TIME = { hour: 'numeric', minute: '2-digit' };

export function formatTimeRange(task) {
  if (task.allDay) return 'All day';
  const start = startOf(task);
  const end = endOf(task);
  const startText = start.toLocaleString(TIME);
  if (!end.isValid || +end === +start) return startText;
  return `${startText} - ${end.toLocaleString(TIME)}`;
}

/** Compact clock time for calendar chips: "5pm", "5:30pm" (or "17:30" in 24-hour locales). */
export function shortTime(task) {
  if (task.allDay) return '';
  return startOf(task)
    .toLocaleString(TIME)
    .replace(/:00(?=\s?[AP]M)/i, '')
    .replace(/\s([AP]M)/i, (_, meridiem) => meridiem.toLowerCase());
}

/** e.g. "Fri 28 Nov, 5:00 PM - 5:15 PM" or "Fri 28 Nov, All day". */
export function formatWhen(task) {
  const start = startOf(task);
  const day = start.toFormat('ccc d LLL');
  const lastKey = endDayKey(task);
  if (task.allDay && lastKey !== startDayKey(task)) {
    return `${day} - ${dayFromKey(lastKey).toFormat('ccc d LLL')}`;
  }
  return `${day}, ${formatTimeRange(task)}`;
}

/** Heading for a day group: { label, sub }. */
export function dayHeading(key, today = todayKey()) {
  const day = dayFromKey(key);
  const diff = Math.round(day.diff(dayFromKey(today), 'days').days);
  const full = day.toFormat('cccc d LLLL');
  if (diff === 0) return { label: 'Today', sub: day.toFormat('ccc d LLL') };
  if (diff === 1) return { label: 'Tomorrow', sub: day.toFormat('ccc d LLL') };
  return { label: full, sub: '' };
}

export function formatWindow(limits) {
  const min = DateTime.fromISO(limits.minDate);
  const max = DateTime.fromISO(limits.maxDate);
  return { from: min.toFormat('d LLL'), to: max.toFormat('d LLL yyyy') };
}

/** Browse window, e.g. { from: "28 Oct 2026", to: "28 Nov 2027" }. */
export function formatViewWindow(limits) {
  return {
    from: DateTime.fromISO(limits.viewMinDate ?? limits.minDate).toFormat('d LLL yyyy'),
    to: DateTime.fromISO(limits.viewMaxDate ?? limits.maxDate).toFormat('d LLL yyyy'),
  };
}

export function formatLongDate(key) {
  return dayFromKey(key).toLocaleString(DateTime.DATE_FULL);
}

export function relativeSince(date, now = DateTime.now()) {
  if (!date) return 'Not synced yet';
  const seconds = Math.max(0, Math.round(now.diff(DateTime.fromJSDate(date), 'seconds').seconds));
  if (seconds < 45) return 'Synced just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `Synced ${minutes} min ago`;
  return `Synced at ${DateTime.fromJSDate(date).toLocaleString(TIME)}`;
}

/** First day of the week from the browser locale (1 = Monday ... 7 = Sunday). */
export function firstWeekday() {
  try {
    const locale = new Intl.Locale(navigator.language);
    const info = locale.getWeekInfo?.() ?? locale.weekInfo;
    if (info?.firstDay) return info.firstDay;
  } catch {
    // Older engines: fall back to ISO weeks.
  }
  return 1;
}

export function weekdayLabels(first = firstWeekday()) {
  const names = Info.weekdays('short'); // Monday first
  return Array.from({ length: 7 }, (_, i) => names[(first - 1 + i) % 7]);
}

/** All day keys shown in the month grid for `monthStart` (a DateTime at the first of the month). */
export function monthGridDays(monthStart, first = firstWeekday()) {
  const offset = (monthStart.weekday - first + 7) % 7;
  const gridStart = monthStart.minus({ days: offset });
  const weeks = Math.ceil((offset + monthStart.daysInMonth) / 7);
  return Array.from({ length: weeks * 7 }, (_, i) => gridStart.plus({ days: i }));
}
