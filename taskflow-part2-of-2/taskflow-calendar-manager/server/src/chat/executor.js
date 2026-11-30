// The single place where a validated chat intent becomes TaskService calls.
// Both providers (rules and LLM) go through here, so the 1-month window, reminder rules and the
// wording of replies are identical regardless of who understood the user.
//
// Every method resolves to { ok, reply, actions, ...extra }. User-level problems (out of range, not found,
// ambiguous, validation) come back as ok:false with a friendly reply; UNAUTHENTICATED / GOOGLE_ERROR (and
// anything unexpected) are rethrown for the route to handle.
import { DateTime } from 'luxon';
import { AppError, ErrorCodes } from '../errors.js';
import { assertWithinWindow, getWindow } from '../limits.js';
import { formatDateTime, formatDay, formatTaskLine, formatTaskWhen, formatWindow, toZoned } from './format.js';
import { findMatches, preferDay } from './matcher.js';
import { cleanTitle, clip, stripMarkup } from './text.js';

const DEFAULT_MINUTES = { reminder: 15, task: 60 };
const MAX_CANDIDATES = 8;
const MAX_DESCRIPTION = 2000;

const ok = (reply, actions = [], extra = {}) => ({ ok: true, reply, actions, ...extra });
const fail = (reply, extra = {}) => ({ ok: false, reply, actions: [], ...extra });

/** Compact, size-bounded task view for tool results. */
export function compactTask(task) {
  return {
    id: task.id,
    title: clip(task.title, 120),
    start: task.start,
    end: task.end,
    all_day: task.allDay,
    status: task.status,
    priority: task.priority,
    kind: task.kind,
    editable: task.managed,
  };
}

/** Accepts "yyyy-MM-dd" (all-day) or an ISO date-time; offset-less values are read in the user's zone. */
function parseMoment(value, zone) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  const dt = DateTime.fromISO(text, { zone }).setLocale('en-US');
  return dt.isValid ? { dt, dateOnly: /^\d{4}-\d{2}-\d{2}$/.test(text) } : null;
}

/**
 * @param {object} deps
 * @param {import('../services/taskService.js').TaskService} deps.tasks
 * @param {string} deps.timezone  IANA zone
 * @param {Date} deps.now
 * @param {string} deps.calendarName  how replies refer to the calendar ("Google Calendar" or "local calendar")
 */
export function createExecutor({ tasks, timezone: zone, now, calendarName = 'Google Calendar' }) {
  const nowDt = DateTime.fromJSDate(now).setZone(zone).setLocale('en-US');

  /** Reply for a date outside the 1-month window, offering the nearest allowed day. */
  function outOfRangeReply(dt) {
    const window = getWindow(zone, now);
    const alternative = (dt > window.max ? window.max : window.min).startOf('day');
    return fail(
      `I can only schedule up to 1 month ahead, so please pick a date between ${formatWindow(window, nowDt)}. `
      + `${formatDay(dt, nowDt)} is outside that range. Want me to use ${formatDay(alternative, nowDt)} instead, or choose another date?`,
      { outOfRange: true, alternative },
    );
  }

  /** The start is fine but the end is beyond the window (a multi-day or long task), so there is no better start to offer. */
  function endOutOfRangeReply() {
    return fail(
      `I can only schedule up to 1 month ahead, and that would run past ${getWindow(zone, now).max.setLocale('en-US').toFormat('ccc d LLL yyyy')}. `
      + 'Want to shorten it or end it earlier?',
      { outOfRange: true },
    );
  }

  /** null when `dt` is inside the window, otherwise the refusal result. */
  function rangeProblem(dt) {
    try {
      assertWithinWindow(dt, zone, now);
      return null;
    } catch (error) {
      if (error instanceof AppError && error.code === ErrorCodes.OUT_OF_RANGE) return outOfRangeReply(dt);
      throw error;
    }
  }

  function translateError(error, start) {
    if (!(error instanceof AppError)) throw error;
    switch (error.code) {
      case ErrorCodes.OUT_OF_RANGE:
        return start ? (rangeProblem(start) ?? endOutOfRangeReply()) : fail(`I can only work with dates up to 1 month ahead (${formatWindow(getWindow(zone, now), nowDt)}).`);
      case ErrorCodes.VALIDATION:
        return fail(`I couldn't save that (${clip(error.message, 120)}). Could you rephrase it?`);
      case ErrorCodes.NOT_FOUND:
        return fail("I couldn't find that task any more - it may have been deleted already.");
      case ErrorCodes.FORBIDDEN:
        return fail(`That is a calendar event TaskFlow didn't create, so I can't change it. You can edit it directly in ${calendarName}.`);
      default:
        throw error;
    }
  }

  async function guarded(start, run) {
    try {
      return await run();
    } catch (error) {
      return translateError(error, start);
    }
  }

  // ---- resolving which task the user means ------------------------------------------------------------------

  /**
   * @param {{task?:object, id?:string, query?:string, onDate?:DateTime}} ref
   * @param {'complete'|'modify'} action
   * @returns {Promise<{status:'one', task:object} | {status:'none'|'many', result:object, candidates?:object[]}>}
   */
  async function resolve(ref, action) {
    if (ref.task) return { status: 'one', task: ref.task };

    let matches;
    let label;
    if (ref.id) {
      label = 'that task';
      try {
        matches = [await tasks.get(String(ref.id))];
      } catch (error) {
        if (!(error instanceof AppError) || error.code !== ErrorCodes.NOT_FOUND) throw error;
        matches = [];
      }
    } else {
      const query = stripMarkup(ref.query);
      if (!query) return { status: 'none', result: fail('Which task do you mean? Tell me its name.') };
      label = `"${clip(query)}"`;
      matches = findMatches(await tasks.list({}), query);
    }

    if (!matches.length) {
      return { status: 'none', result: fail(`I couldn't find a task matching ${label}. Ask me "what do I have this week?" to see your list.`) };
    }

    const canUse = action === 'complete' ? (t) => t.managed && t.status !== 'done' : (t) => t.managed;
    let usable = matches.filter(canUse);
    if (!usable.length) {
      const [first] = matches;
      const reason = first.managed
        ? `${clip(first.title)} is already marked as done.`
        : `${clip(first.title)} is a calendar event TaskFlow didn't create, so I can't change it. You can edit it directly in ${calendarName}.`;
      return { status: 'none', result: fail(reason) };
    }
    if (ref.onDate && usable.length > 1) usable = preferDay(usable, ref.onDate, zone);
    if (usable.length === 1) return { status: 'one', task: usable[0] };

    const candidates = usable.slice(0, MAX_CANDIDATES);
    const lines = candidates.map((task, i) => `${i + 1}. ${formatTaskLine(task, zone, nowDt)}`);
    const reply = `I found ${usable.length} tasks matching ${label}. Which one do you mean?\n${lines.join('\n')}\nReply with a number, for example "2".`;
    return { status: 'many', candidates, result: fail(reply, { needs: 'selection', candidates }) };
  }

  // ---- create -----------------------------------------------------------------------------------------------

  async function create({ kind = 'task', title, start, end, allDay, priority, description }) {
    const cleanedTitle = cleanTitle(title);
    if (!cleanedTitle) return fail('What should I call it?', { needs: 'title' });

    const moment = parseMoment(start, zone);
    if (!moment) return fail('I need a valid date and time for that.', { needs: 'when' });
    const dateOnly = moment.dateOnly || allDay === true;
    const { dt } = moment;

    if (kind === 'reminder') {
      if (dateOnly) return fail(`What time on ${formatDay(dt, nowDt)} should I remind you?`, { needs: 'time' });
      if (dt <= nowDt) {
        return fail(`That time (${formatDateTime(dt, nowDt)}) has already passed. What future time should I use for the reminder?`, { needs: 'time' });
      }
    }

    const payload = { title: cleanedTitle, kind, allDay: dateOnly };
    if (dateOnly) {
      payload.start = dt.toISODate();
    } else {
      payload.start = dt.toISO();
      const endMoment = parseMoment(end, zone);
      if (endMoment && !endMoment.dateOnly) {
        if (endMoment.dt <= dt) return fail('The end time has to be after the start time.');
        payload.end = endMoment.dt.toISO();
      }
    }
    if (priority) payload.priority = priority;
    if (description) payload.description = stripMarkup(description).slice(0, MAX_DESCRIPTION);

    return guarded(dt, async () => {
      const task = await tasks.create(payload);
      const when = formatTaskWhen(task, zone, nowDt);
      const reply = kind === 'reminder'
        ? `Done - reminder set for ${when}: ${task.title}. It is now on your ${calendarName} with a popup alert.`
        : `Done - I added ${task.title} for ${when}${priority === 'high' ? ' (high priority)' : ''} and it is now on your ${calendarName}.`;
      return ok(reply, [{ type: 'created', task }], { task: compactTask(task) });
    });
  }

  // ---- list -------------------------------------------------------------------------------------------------

  /** `from`/`to`: "yyyy-MM-dd" (whole days, inclusive) or ISO instants. Defaults to the whole window. */
  async function list({ from, to, status = 'any', priority, kind, label } = {}) {
    const window = getWindow(zone, now);
    const lower = parseMoment(from, zone);
    const upper = parseMoment(to, zone);
    const start = lower ? (lower.dateOnly ? lower.dt.startOf('day') : lower.dt) : window.min;
    const finish = upper ? (upper.dateOnly ? upper.dt.endOf('day') : upper.dt) : window.max;

    if (finish < start) return fail('That range ends before it starts. Which dates do you want to look at?');
    if (finish < window.min || start > window.max) {
      return fail(`I can only look at your calendar between ${formatWindow(window, nowDt)} (up to 1 month ahead).`);
    }

    const found = await tasks.list({ from: start.toUTC().toISO(), to: finish.toUTC().toISO() });
    const items = found.filter((task) => (
      (status === 'any' || task.status === status)
      && (!priority || task.priority === priority)
      && (!kind || task.kind === kind)
    ));

    const qualifier = [status === 'open' && 'pending', status === 'done' && 'completed', priority && `${priority}-priority`]
      .filter(Boolean).join(' ');
    const noun = kind === 'reminder' ? 'reminder' : 'item';
    const period = label ?? `between ${formatDay(start, nowDt)} and ${formatDay(finish, nowDt)}`;
    const description = `${qualifier ? `${qualifier} ` : ''}${noun}${items.length === 1 ? '' : 's'}`;
    const data = { tasks: items.map(compactTask) };
    const actions = [{ type: 'listed', tasks: items }];

    if (!items.length) {
      return ok(`You have no ${description} ${period}. Want me to add something?`, actions, data);
    }
    // The items themselves render as a `listed` action card, so the reply only summarises.
    return ok(`You have ${items.length} ${description} ${period}.`, actions, data);
  }

  // ---- update / complete / delete ---------------------------------------------------------------------------

  /** Computes the start/end/allDay patch that moves `task` to `target`, keeping its duration and (for date-only moves) its time of day. */
  function buildSchedulePatch(task, { start, end, allDay }) {
    const oldStart = toZoned(task.start, zone);
    const oldEnd = toZoned(task.end, zone);
    const target = parseMoment(start, zone);
    if (!target) return { problem: fail('I need a valid date and time to move it to.', { needs: 'when' }) };

    const toAllDay = allDay === true || (task.allDay && target.dateOnly);
    if (toAllDay) {
      const days = task.allDay ? Math.max(1, Math.round(oldEnd.startOf('day').diff(oldStart.startOf('day'), 'days').days)) : 1;
      const first = target.dt.startOf('day');
      return { newStart: first, patch: { start: first.toISODate(), end: first.plus({ days }).toISODate(), allDay: true } };
    }

    const minutes = task.allDay ? DEFAULT_MINUTES[task.kind] ?? DEFAULT_MINUTES.task : oldEnd.diff(oldStart, 'minutes').minutes;
    const newStart = target.dateOnly ? target.dt.set({ hour: oldStart.hour, minute: oldStart.minute }) : target.dt;
    const explicitEnd = parseMoment(end, zone);
    const { max } = getWindow(zone, now);
    const keptEnd = newStart.plus({ minutes });
    // Like a new task's default end: a move to late on the last allowed day is capped at the window instead of refused.
    const newEnd = explicitEnd && !explicitEnd.dateOnly ? explicitEnd.dt : (newStart < max && keptEnd > max ? max : keptEnd);
    if (newEnd <= newStart) return { problem: fail('The end time has to be after the start time.') };
    return { newStart, patch: { start: newStart.toISO(), end: newEnd.toISO(), allDay: false } };
  }

  async function update({ ref, title, start, end, allDay, priority }) {
    const found = await resolve(ref, 'modify');
    if (found.status !== 'one') return found.result;
    const { task } = found;

    const patch = {};
    const cleanedTitle = title === undefined ? undefined : cleanTitle(title);
    if (cleanedTitle) patch.title = cleanedTitle;
    if (priority) patch.priority = priority;

    let newStart = null;
    if (start !== undefined || allDay === true) {
      const schedule = buildSchedulePatch(task, { start: start ?? task.start, end, allDay });
      if (schedule.problem) return schedule.problem;
      ({ newStart } = schedule);
      Object.assign(patch, schedule.patch);
      if (task.kind === 'reminder' && !patch.allDay && newStart <= nowDt) {
        return fail(`That time (${formatDateTime(newStart, nowDt)}) has already passed. What future time should I use?`, { needs: 'time' });
      }
    }
    if (!Object.keys(patch).length) return fail('Tell me what to change - the title, date/time or priority.');

    return guarded(newStart, async () => {
      const updated = await tasks.update(task.id, patch);
      const when = formatTaskWhen(updated, zone, nowDt);
      const reply = newStart
        ? `Done - I moved ${updated.title} to ${when}, and your ${calendarName} is updated.`
        : `Done - I updated ${updated.title}.`;
      return ok(reply, [{ type: 'updated', task: updated }], { task: compactTask(updated) });
    });
  }

  async function complete({ ref }) {
    const found = await resolve(ref, 'complete');
    if (found.status !== 'one') return found.result;
    return guarded(null, async () => {
      const done = await tasks.update(found.task.id, { status: 'done' });
      return ok(`Nice - I marked ${done.title} as done.`, [{ type: 'completed', task: done }], { task: compactTask(done) });
    });
  }

  async function remove({ ref }) {
    const found = await resolve(ref, 'modify');
    if (found.status !== 'one') return found.result;
    const { task } = found;
    return guarded(null, async () => {
      await tasks.remove(task.id);
      const when = formatTaskWhen(task, zone, nowDt);
      return ok(`Done - I deleted ${task.title} (${when}) from your ${calendarName}.`, [{ type: 'deleted', task }], { task: compactTask(task) });
    });
  }

  return { create, list, update, complete, remove, resolve, rangeProblem };
}
