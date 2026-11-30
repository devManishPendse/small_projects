// Minimal RFC 5545 RRULE expansion for the local calendar, mirroring what Google returns with
// events.list(singleEvents: true): one resource per occurrence, id "<seriesId>_<start>", recurringEventId set.
// Supported: FREQ=DAILY|WEEKLY|MONTHLY|YEARLY, INTERVAL, BYDAY (WEEKLY), COUNT, UNTIL.
// Occurrences keep their wall-clock time across DST. MONTHLY on the 29th-31st clamps to the month end.
import { DateTime } from 'luxon';

const WEEKDAYS = { MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6, SU: 7 };
const FREQUENCIES = new Set(['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY']);
const MAX_OCCURRENCES = 5000; // hard stop for runaway rules
const TIMED_SUFFIX = "yyyyMMdd'T'HHmmss'Z'";

export function parseRule(recurrence) {
  const line = (recurrence ?? []).find((entry) => /^RRULE:/i.test(entry));
  if (!line) return null;
  const parts = Object.fromEntries(line.replace(/^RRULE:/i, '').split(';').map((kv) => kv.split('=')));
  const freq = String(parts.FREQ ?? '').toUpperCase();
  if (!FREQUENCIES.has(freq)) return null;
  const byDay = (parts.BYDAY?.split(',') ?? []).map((d) => WEEKDAYS[d.slice(-2).toUpperCase()]).filter(Boolean).sort((a, b) => a - b);
  const until = parts.UNTIL
    ? DateTime.fromFormat(parts.UNTIL.slice(0, 8), 'yyyyMMdd', { zone: 'utc' }).endOf('day')
    : null;
  return {
    freq,
    interval: Math.max(1, Number.parseInt(parts.INTERVAL, 10) || 1),
    byDay,
    count: Number.parseInt(parts.COUNT, 10) || null,
    until: until?.isValid ? until : null,
  };
}

/** Candidate starts in chronological order, beginning with `dtstart` itself. */
function* candidates({ freq, interval, byDay }, dtstart) {
  for (let n = 0; ; n += 1) {
    if (freq === 'WEEKLY') {
      const days = byDay.length ? byDay : [dtstart.weekday];
      for (const day of days) {
        const start = dtstart.plus({ weeks: n * interval, days: day - dtstart.weekday });
        if (start >= dtstart) yield start;
      }
    } else {
      const unit = { DAILY: 'days', MONTHLY: 'months', YEARLY: 'years' }[freq];
      yield dtstart.plus({ [unit]: n * interval });
    }
  }
}

const isAllDay = (event) => Boolean(event.start?.date);

function seriesStart(event, zone) {
  return isAllDay(event)
    ? DateTime.fromISO(event.start.date, { zone })
    : DateTime.fromISO(event.start.dateTime, { zone });
}

/** Suffix used in instance ids: the UTC start for timed events, yyyyMMdd for all-day ones. */
export function instanceSuffix(start, allDay) {
  return allDay ? start.toFormat('yyyyMMdd') : start.toUTC().toFormat(TIMED_SUFFIX);
}

/** Occurrences of a recurring `event` overlapping [fromMs, toMs), as individual event resources. */
export function expandRecurrence(event, fromMs, toMs, fallbackZone) {
  const rule = parseRule(event.recurrence);
  if (!rule) return [];
  const zone = event.start.timeZone || fallbackZone;
  const allDay = isAllDay(event);
  const dtstart = seriesStart(event, zone);
  if (!dtstart.isValid) return [];
  const length = allDay
    ? { days: DateTime.fromISO(event.end.date, { zone }).diff(dtstart, 'days').days }
    : { milliseconds: DateTime.fromISO(event.end.dateTime, { zone }).toMillis() - dtstart.toMillis() };

  const { recurrence, ...base } = event;
  const instances = [];
  let produced = 0;
  for (const start of candidates(rule, dtstart)) {
    if (produced >= MAX_OCCURRENCES || (rule.count && produced >= rule.count)) break;
    if (rule.until && start > rule.until) break;
    if (start.toMillis() >= toMs) break;
    produced += 1;
    const end = start.plus(length);
    if (end.toMillis() <= fromMs) continue;

    const time = (dt) => (allDay ? { date: dt.toISODate() } : { dateTime: dt.toISO({ suppressMilliseconds: true }), timeZone: zone });
    instances.push({
      ...base,
      id: `${event.id}_${instanceSuffix(start, allDay)}`,
      recurringEventId: event.id,
      start: time(start),
      end: time(end),
      originalStartTime: time(start),
    });
  }
  return instances;
}

/** One occurrence by its instance id ("<seriesId>_<suffix>"), or null. */
export function resolveInstance(event, instanceId, fallbackZone) {
  const suffix = instanceId.slice(event.id.length + 1);
  const zone = event.start.timeZone || fallbackZone;
  const at = isAllDay(event)
    ? DateTime.fromFormat(suffix, 'yyyyMMdd', { zone })
    : DateTime.fromFormat(suffix, TIMED_SUFFIX, { zone: 'utc' });
  if (!at.isValid) return null;
  return expandRecurrence(event, at.toMillis(), at.toMillis() + 1, fallbackZone).find((i) => i.id === instanceId) ?? null;
}
