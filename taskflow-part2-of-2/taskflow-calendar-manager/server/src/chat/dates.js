// Natural-language date parsing on top of chrono-node, done in the *user's* timezone.
//
// chrono works with JS Dates in the process timezone. We pass the user's UTC offset as the reference
// timezone, so chrono's date/time *components* describe wall-clock time in the user's zone, and we turn
// those components into Luxon DateTimes ourselves (never via Date), which keeps DST and the server's own
// TZ out of the picture.
import * as chrono from 'chrono-node';
import { DateTime } from 'luxon';

// "on the 15th" is common for recurring-ish chores but not understood by chrono's English parsers.
const dayOfMonthParser = {
  pattern: () => /\b(?:on\s+)?the\s+(\d{1,2})(?:st|nd|rd|th)\b/i,
  extract(context, match) {
    const day = Number(match[1]);
    if (day < 1 || day > 31) return null;
    const today = context.reference.getDateWithAdjustedTimezone();
    // The next month (counting this one) that has such a day. "the 31st" in a 30-day month lands on a later
    // month instead of being ignored, so the window check refuses it out loud rather than dropping the date.
    for (let offset = day < today.getDate() ? 1 : 0; offset < 5; offset++) {
      const target = new Date(today.getFullYear(), today.getMonth() + offset, day);
      if (target.getDate() === day) {
        return context.createParsingComponents({ day, month: target.getMonth() + 1, year: target.getFullYear() });
      }
    }
    return null;
  },
};

// People say "at 5" or "5:30" meaning the afternoon; chrono reads them as early morning.
// Only touches bare hours 1-6 without am/pm; zero-padded ("05:00") is taken literally as 24h.
const afternoonBias = {
  refine(context, results) {
    for (const result of results) {
      if (/\b0\d/.test(result.text)) continue;
      for (const part of [result.start, result.end]) {
        const hour = part?.get('hour');
        if (part?.isCertain('hour') && !part.isCertain('meridiem') && hour >= 1 && hour <= 6) {
          part.assign('hour', hour + 12);
          part.assign('meridiem', 1);
        }
      }
    }
    return results;
  },
};

const parser = chrono.en.casual.clone();
parser.parsers.push(dayOfMonthParser);
parser.refiners.push(afternoonBias);

// chrono's defaults for loose day parts are too early/late to be useful as reminder times.
const DAY_PARTS = [
  [/\bmorning\b/i, 9],
  [/\bafternoon\b/i, 15],
  [/\bevening\b/i, 18],
  [/\b(?:tonight|night)\b/i, 20],
];

/**
 * @typedef {object} When
 * @property {DateTime} date        start of the day, in the user's zone
 * @property {boolean} dateCertain  false when the day was only implied (e.g. "at 9am")
 * @property {{hour:number, minute:number}|null} time
 * @property {{hour:number, minute:number}|null} endTime
 */

/** First calendar day (today included) in `zone` that falls on month/day; skips years without it (29 Feb). */
function nextOccurrence(month, day, zone, local) {
  const today = local.startOf('day');
  for (let year = local.year; year <= local.year + 4; year++) {
    const candidate = DateTime.fromObject({ year, month, day }, { zone });
    if (candidate.isValid && candidate >= today) return candidate;
  }
  return null;
}

function toWhen(result, zone, local) {
  const { start, end } = result;
  const known = (part) => ({ hour: part.get('hour'), minute: part.get('minute') ?? 0 });

  if (start.isCertain('timezoneOffset')) {
    // An explicit zone ("5pm EST") or a relative duration ("in 5 hours", which chrono adds to the reference instant):
    // chrono's true instant is right, whereas re-reading its wall-clock fields in `zone` would be off by the DST
    // change that happens in between. Express the instant in the user's zone.
    const dt = DateTime.fromJSDate(start.date()).setZone(zone);
    return { date: dt.startOf('day'), dateCertain: true, time: { hour: dt.hour, minute: dt.minute }, endTime: null };
  }

  const dayPart = DAY_PARTS.find(([pattern]) => pattern.test(result.text));
  let time = null;
  if (start.isCertain('hour')) time = known(start);
  else if (dayPart) time = { hour: dayPart[1], minute: 0 };
  else if (start.isCertain('meridiem')) time = known(start);

  let date = DateTime.fromObject({ year: start.get('year'), month: start.get('month'), day: start.get('day') }, { zone });
  const dateCertain = ['day', 'weekday', 'month'].some((component) => start.isCertain(component));
  if (!start.isCertain('year') && start.isCertain('month') && start.isCertain('day')) {
    // chrono's forwardDate picks the year using the server's timezone; "Nov 27" said on 27 Nov must stay this year.
    date = nextOccurrence(start.get('month'), start.get('day'), zone, local) ?? date;
  }
  // chrono's forwardDate depends on the process timezone for edge cases, so "next occurrence" is decided here.
  if (time && !dateCertain) {
    date = local.startOf('day');
    if (date.set(time) <= local) date = date.plus({ days: 1 });
  } else if (time && start.isCertain('weekday') && !start.isCertain('day') && date.set(time) <= local) {
    date = date.plus({ weeks: 1 });
  }

  // A bare weekday that names today ("by friday", said on a Friday) means today; chrono would skip to next week.
  const today = local.startOf('day');
  if (!time && start.isCertain('weekday') && !start.isCertain('day') && !/\bnext\b/i.test(result.text) && date.equals(today.plus({ weeks: 1 }))) {
    date = today;
  }

  const sameDayEnd = end?.isCertain('hour') && end.get('day') === start.get('day') && end.get('month') === start.get('month');
  return { date, dateCertain, time, endTime: time && sameDayEnd ? known(end) : null };
}

/** Combines several chrono matches ("tomorrow ... at 5pm") into one When. */
function mergeWhens(whens) {
  return whens.reduce((merged, next) => ({
    date: !merged.dateCertain && next.dateCertain ? next.date : merged.date,
    dateCertain: merged.dateCertain || next.dateCertain,
    time: merged.time ?? next.time,
    endTime: merged.endTime ?? next.endTime,
  }));
}

/**
 * Finds date/time expressions in `text`.
 * @returns {{ when: When, spans: {index:number, length:number}[] } | null}
 */
export function parseWhen(text, { now, timezone }) {
  const local = DateTime.fromJSDate(now).setZone(timezone);
  const results = parser.parse(text, { instant: now, timezone: local.offset }, { forwardDate: true });
  if (!results.length) return null;
  return {
    when: mergeWhens(results.map((result) => toWhen(result, timezone, local))),
    spans: results.map((result) => ({ index: result.index, length: result.text.length })),
  };
}

/** Removes the matched spans (from parseWhen) from the text. */
export function removeSpans(text, spans) {
  return [...spans]
    .sort((a, b) => b.index - a.index)
    .reduce((rest, { index, length }) => `${rest.slice(0, index)} ${rest.slice(index + length)}`, text)
    .replace(/\s+/g, ' ')
    .trim();
}

/** The concrete start instant, or null while the time of day is still unknown. */
export function resolveStart(when) {
  return when.time ? when.date.set({ hour: when.time.hour, minute: when.time.minute }) : null;
}

export function resolveEnd(when) {
  return when.endTime ? when.date.set({ hour: when.endTime.hour, minute: when.endTime.minute }) : null;
}
