// Pure helpers for the calendar views: the browse (view) window, per-day indexing and heat levels.
import { DateTime } from 'luxon';
import { DAY_KEY, dayFromKey, endDayKey, startDayKey } from './dates.js';

/** Servers that predate the browse window only send the scheduling window; browse then equals schedule. */
export function withViewWindow(limits) {
  if (!limits) return limits;
  return {
    ...limits,
    viewMinDate: limits.viewMinDate ?? limits.minDate,
    viewMaxDate: limits.viewMaxDate ?? limits.maxDate,
  };
}

export const monthKeyOf = (dayKey) => dayKey.slice(0, 7);

/** First-of-month DateTimes from the month of `minKey` to the month of `maxKey`, inclusive. */
export function monthsInRange(minKey, maxKey) {
  const last = dayFromKey(maxKey).startOf('month');
  const months = [];
  for (let m = dayFromKey(minKey).startOf('month'); m <= last; m = m.plus({ months: 1 })) months.push(m);
  return months;
}

const EMPTY = Object.freeze([]);
export const NO_TASKS = EMPTY;

/**
 * Map of day key -> tasks touching that day, clipped to [fromKey, toKey]. One pass over the tasks (each task
 * only visits the days it spans), so cost is O(events + spanned days) instead of O(days x events).
 * Keeps the order of `tasks`, which the caller keeps sorted by start.
 */
export function indexByDay(tasks, fromKey, toKey) {
  const index = new Map();
  const push = (key, task) => {
    const list = index.get(key);
    if (list) list.push(task);
    else index.set(key, [task]);
  };
  for (const task of tasks) {
    const start = startDayKey(task);
    const end = endDayKey(task);
    const from = start > fromKey ? start : fromKey;
    const to = end < toKey ? end : toKey;
    if (from > to) continue;
    if (from === to) {
      push(from, task);
      continue;
    }
    for (let day = dayFromKey(from); ; day = day.plus({ days: 1 })) {
      const key = day.toFormat(DAY_KEY);
      if (key > to) break;
      push(key, task);
    }
  }
  return index;
}

/** 0 = nothing, 1 = 1-2 items, 2 = 3-4 items, 3 = 5 or more. */
export function heatLevel(count) {
  if (count <= 0) return 0;
  if (count <= 2) return 1;
  if (count <= 4) return 2;
  return 3;
}

export const HEAT_LABELS = ['None', '1-2 items', '3-4 items', '5+ items'];

export const formatDayShort = (key) => DateTime.fromFormat(key, DAY_KEY).toFormat('d LLL yyyy');
