// Sample data for the local calendar: about a year of realistic work + personal life, generated
// deterministically (fixed PRNG seed) relative to "now" in the user's timezone.
// Covers 1 month of history (mostly done, a few overdue) and the next 12 months.
//   managed events   -> tasks / reminders created "by TaskFlow" (editable)
//   unmanaged events -> repeating meetings, birthdays, holidays (read-only, like events from other apps)
import { DateTime } from 'luxon';
import { buildEventResource } from '../services/taskMapper.js';

const HISTORY_DAYS = 30;
const FUTURE_DAYS = 365;

// mulberry32: tiny seeded PRNG so every fresh calendar looks the same.
function prng(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const timed = (day, hour, minutes = 60) => {
  const start = day.set({ hour: Math.floor(hour), minute: (hour % 1) * 60 });
  return { allDay: false, start, end: start.plus({ minutes }) };
};
const allDay = (day, length = 1) => ({ allDay: true, start: day, end: day.plus({ days: length }) });

// Hand-written items near "today" so the first screen is rich.
const HIGHLIGHTS = [
  { title: 'Send weekly status update', description: 'Short summary for the leadership channel.', kind: 'task', priority: 'low', status: 'done', reminderMinutes: 30, at: 0, hour: 8, minutes: 30 },
  { title: 'Submit expense report', description: 'Attach the receipts from the client visit.', kind: 'task', priority: 'medium', reminderMinutes: 60, at: 0, hour: 17 },
  { title: 'Call Alex about the vendor contract', kind: 'reminder', priority: 'high', reminderMinutes: 10, at: 1, hour: 9, minutes: 15 },
  { title: 'Prepare sprint demo slides', description: 'Highlights, metrics and a live walkthrough.', kind: 'task', priority: 'high', reminderMinutes: 30, at: 2, hour: 14, minutes: 90 },
  { title: 'Offsite planning day', description: 'Agenda, venue and travel logistics.', kind: 'task', priority: 'low', reminderMinutes: 480, at: 5, days: 1 },
  { title: 'Dentist appointment', kind: 'reminder', priority: 'medium', reminderMinutes: 60, at: 8, hour: 11, minutes: 30 },
  { title: 'Renew SSL certificates', description: 'Staging and production certificates expire soon.', kind: 'task', priority: 'high', reminderMinutes: 120, at: 12, hour: 16 },
  { title: 'Quarterly planning workshop', description: 'Two-day planning session with all teams.', kind: 'task', priority: 'medium', reminderMinutes: 1440, at: 16, days: 2 },
  { title: 'Draft performance self-review', description: 'Cover goals, impact and growth areas.', kind: 'task', priority: 'medium', reminderMinutes: 30, at: 22, hour: 13, minutes: 120 },
  { title: 'Water the plants', kind: 'reminder', priority: 'low', reminderMinutes: 0, at: -3, hour: 18, minutes: 15, status: 'open' }, // overdue
  { title: 'Send invoice to Northwind', description: 'Net-30 terms. Include PO number.', kind: 'task', priority: 'high', reminderMinutes: 60, at: -2, hour: 15, status: 'open' }, // overdue
];

// Fixed calendar dates that come back every year: [month, day, title, kind, priority, description]
const YEARLY_TASKS = [
  [1, 5, 'Plan the year: goals and OKRs', 'task', 'high', 'Write down the three outcomes that matter most this year.'],
  [1, 31, 'File quarterly estimated taxes', 'task', 'high', 'Gather statements and confirm the amount with the accountant.'],
  [2, 14, 'Book anniversary dinner', 'reminder', 'medium', ''],
  [3, 15, 'Annual health checkup', 'task', 'medium', 'Fasting required: no food after 9 PM the night before.'],
  [3, 28, 'Quarterly business review prep', 'task', 'high', 'Metrics deck, roadmap, risks.'],
  [4, 10, 'Renew passport (check expiry)', 'task', 'medium', ''],
  [5, 2, 'Car service', 'reminder', 'low', 'Oil, filters, brake check.'],
  [6, 12, 'Mid-year performance review', 'task', 'high', 'Collect peer feedback first.'],
  [6, 30, 'Renew domain names', 'task', 'medium', ''],
  [7, 15, 'Plan summer vacation', 'task', 'low', 'Flights, stay and leave approval.'],
  [7, 31, 'Income tax return deadline', 'task', 'high', 'Upload documents and e-verify the return.'],
  [8, 20, 'Review insurance policies', 'task', 'medium', ''],
  [9, 5, 'Back-to-school shopping', 'task', 'low', ''],
  [9, 25, 'Quarterly business review prep', 'task', 'high', 'Metrics deck, roadmap, risks.'],
  [10, 8, 'Annual dental cleaning', 'reminder', 'medium', ''],
  [10, 20, 'Budget planning for next year', 'task', 'high', 'Headcount, tools, travel.'],
  [11, 12, 'Renew software licences', 'task', 'medium', ''],
  [11, 25, 'Book year-end team dinner', 'task', 'low', ''],
  [12, 10, 'Year-end performance review', 'task', 'high', 'Self-review + manager review.'],
  [12, 20, 'Pack for holiday travel', 'reminder', 'low', ''],
];

const WORK = [
  'Review pull requests', 'Update project roadmap', 'Write release notes', 'Refactor billing module', 'Prepare customer demo',
  'Interview candidate', 'Security training module', 'Update documentation', 'Triage support tickets', 'Plan team offsite agenda',
  'Review quarterly budget', 'Write design doc', 'Onboarding session for new hire', 'Clean up backlog', 'Customer feedback call',
];
const PERSONAL = [
  'Grocery shopping', 'Pay electricity bill', 'Call parents', 'Book flight tickets', 'Renew car insurance',
  'Meal prep for the week', 'Read a book chapter', 'Backup laptop', 'Clean the apartment', 'Pick up dry cleaning',
];
const REMINDERS = ['Take vitamins', 'Stretch break', 'Drink water', 'Check the mailbox', 'Submit timesheet', 'Call the plumber'];
const PRIORITIES = ['low', 'medium', 'medium', 'high'];
const REMINDER_CHOICES = [0, 10, 15, 30, 60, 120, 1440];

// Repeating series (read-only events). `first` is the weekday of the first occurrence relative to a Monday.
const SERIES = [
  { summary: 'Weekly team sync', rule: 'FREQ=WEEKLY;BYDAY=MO', weekday: 1, hour: 10, minutes: 30, description: 'Standing agenda: wins, blockers, priorities.' },
  { summary: 'Sprint planning', rule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO', weekday: 1, hour: 14, minutes: 60 },
  { summary: 'Sprint demo & retro', rule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=FR', weekday: 5, hour: 15, minutes: 60 },
  { summary: '1:1 with manager', rule: 'FREQ=WEEKLY;BYDAY=TH', weekday: 4, hour: 11, minutes: 30 },
  { summary: 'Gym', rule: 'FREQ=WEEKLY;BYDAY=TU,SA', weekday: 2, hour: 7, minutes: 60 },
  { summary: 'Pay rent', rule: 'FREQ=MONTHLY', monthDay: 1, allDay: true },
  { summary: 'Monthly business review', rule: 'FREQ=MONTHLY', monthDay: 5, hour: 16, minutes: 90 },
];
const BIRTHDAYS = [['Sam', 3, 18], ['Priya', 5, 9], ['Mom', 6, 21], ['Alex', 8, 30], ['Dad', 10, 12], ['Maya', 12, 3]];
const HOLIDAYS = [[1, 1, "New Year's Day"], [1, 26, 'Republic Day'], [8, 15, 'Independence Day'], [10, 2, 'Gandhi Jayanti'], [12, 25, 'Christmas Day']];

/** Next occurrence of month/day on or after `from` (Feb 29 -> Feb 28 in non-leap years). */
function nextYearly(from, month, day) {
  for (const year of [from.year, from.year + 1]) {
    const date = DateTime.fromObject({ year, month, day: Math.min(day, DateTime.fromObject({ year, month }).daysInMonth) }, { zone: from.zone });
    if (date >= from) return date;
  }
  return null;
}

const timeResource = (dt, timezone, isAllDay) => (isAllDay
  ? { date: dt.toISODate() }
  : { dateTime: dt.toISO({ suppressMilliseconds: true }), timeZone: timezone });

function series(today, timezone) {
  const windowStart = today.minus({ days: HISTORY_DAYS });
  const base = (def) => ({
    summary: def.summary,
    ...(def.description && { description: def.description }),
    reminders: { useDefault: true },
  });

  const rules = SERIES.map((def) => {
    let first;
    if (def.monthDay) first = windowStart.set({ day: def.monthDay }).plus({ months: windowStart.day > def.monthDay ? 1 : 0 });
    else first = windowStart.plus({ days: ((def.weekday - windowStart.weekday + 7) % 7) });
    const timedStart = def.allDay ? first : first.set({ hour: Math.floor(def.hour), minute: (def.hour % 1) * 60 });
    const end = def.allDay ? first.plus({ days: 1 }) : timedStart.plus({ minutes: def.minutes });
    return { ...base(def), start: timeResource(timedStart, timezone, def.allDay), end: timeResource(end, timezone, def.allDay), recurrence: [`RRULE:${def.rule}`] };
  });

  const yearly = (month, day, summary, extra = {}) => {
    const first = nextYearly(windowStart, month, day).minus({ years: 1 }); // anchor in the past so history shows too
    return {
      summary,
      start: { date: first.toISODate() },
      end: { date: first.plus({ days: 1 }).toISODate() },
      recurrence: ['RRULE:FREQ=YEARLY'],
      reminders: { useDefault: true },
      ...extra,
    };
  };
  const birthdays = BIRTHDAYS.map(([name, month, day]) => yearly(month, day, `${name}'s birthday`, { colorId: '4' }));
  const holidays = HOLIDAYS.map(([month, day, name]) => yearly(month, day, name, { colorId: '2', transparency: 'transparent' }));
  return [...rules, ...birthdays, ...holidays];
}

export function seedEvents({ now, timezone }) {
  const today = DateTime.fromJSDate(now).setZone(timezone).startOf('day');
  const last = today.plus({ days: FUTURE_DAYS });
  const random = prng(20261127);
  const pick = (list) => list[Math.floor(random() * list.length)];
  const tasks = [];
  const add = (task, schedule) => tasks.push(buildEventResource({
    description: '', status: 'open', priority: 'medium', reminderMinutes: 30, ...task, schedule, timezone,
  }));

  for (const item of HIGHLIGHTS) {
    const day = today.plus({ days: item.at });
    add(item, item.days ? allDay(day, item.days) : timed(day, item.hour, item.minutes ?? 60));
  }

  for (const [month, day, title, kind, priority, description] of YEARLY_TASKS) {
    const date = nextYearly(today.minus({ days: HISTORY_DAYS }), month, day);
    if (!date || date > last) continue;
    const past = date < today;
    add(
      { title, description, kind, priority, status: past ? 'done' : 'open', reminderMinutes: kind === 'reminder' ? 60 : 1440 },
      kind === 'reminder' ? timed(date, 9, 15) : allDay(date),
    );
  }

  // Everyday filler: roughly one item every other day, a bit busier on weekdays.
  for (let offset = -HISTORY_DAYS; offset <= FUTURE_DAYS; offset += 1) {
    const day = today.plus({ days: offset });
    const weekday = day.weekday <= 5;
    const roll = random();
    if (roll > (weekday ? 0.55 : 0.25)) continue;
    const reminder = random() < 0.22;
    const past = offset < 0;
    const done = past && random() < 0.8;
    const kind = reminder ? 'reminder' : 'task';
    const title = reminder ? pick(REMINDERS) : pick(weekday && random() < 0.7 ? WORK : PERSONAL);
    const common = {
      title, kind, priority: pick(PRIORITIES), status: done ? 'done' : 'open',
      reminderMinutes: pick(REMINDER_CHOICES),
    };
    if (!reminder && random() < 0.12) add(common, allDay(day));
    else add(common, timed(day, 8 + Math.floor(random() * 10) + (random() < 0.5 ? 0 : 0.5), reminder ? 15 : pick([30, 45, 60, 90])));
  }

  const allHands = today.plus({ days: 4 });
  const oneOff = {
    summary: 'Company all-hands',
    start: timeResource(allHands.set({ hour: 15 }), timezone, false),
    end: timeResource(allHands.set({ hour: 16 }), timezone, false),
    reminders: { useDefault: true },
  };
  return [...tasks, oneOff, ...series(today, timezone)];
}
