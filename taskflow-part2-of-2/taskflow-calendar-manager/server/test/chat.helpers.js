// Test doubles for the chat module: an in-memory TaskService that behaves like the real one where it
// matters (window enforcement via limits.js, managed/read-only events, NOT_FOUND) and a scripted Anthropic client.
import { DateTime } from 'luxon';
import { AppError, ErrorCodes } from '../src/errors.js';
import { assertWithinWindow, clampRange } from '../src/limits.js';
import { handleChat } from '../src/chat/index.js';

// Friday 27 Nov 2026, 10:00 UTC = 15:30 in Kolkata = 02:00 in Los Angeles.
export const NOW = new Date('2026-11-27T10:00:00Z');
// Same day later: it is already Saturday 28 Nov 01:30 in Kolkata but still Friday 12:00 in Los Angeles.
export const NOW_CROSSING_MIDNIGHT = new Date('2026-11-27T20:00:00Z');

const DEFAULT_MINUTES = { reminder: 15, task: 60, event: 60 };

/**
 * @param {{ timezone: string, now?: Date, seed?: object[] }} options
 *   seed items: { title, start, end?, allDay?, kind?, status?, priority?, managed? } (start in the user's zone)
 */
export function createFakeTaskService({ timezone, now = NOW, seed = [] }) {
  const zone = timezone;
  const store = new Map();
  const calls = [];
  const failures = new Map();
  let sequence = 0;

  const at = (value) => DateTime.fromISO(value, { zone });
  const isDateOnly = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value);
  const copy = (task) => ({ ...task });

  function checkWindow(dt, label) {
    assertWithinWindow(dt, zone, now, label);
  }

  function build(input) {
    const allDay = input.allDay === true || isDateOnly(input.start);
    const start = at(input.start);
    if (!start.isValid) throw new AppError(ErrorCodes.VALIDATION, 'start is invalid');
    const kind = input.kind ?? 'task';
    let end;
    if (allDay) {
      end = input.end ? at(input.end) : start.plus({ days: 1 });
    } else {
      end = input.end ? at(input.end) : start.plus({ minutes: DEFAULT_MINUTES[kind] });
    }
    if (end <= start) throw new AppError(ErrorCodes.VALIDATION, 'end must be after start');
    checkWindow(start, 'Start date');
    checkWindow(allDay ? end.minus({ days: 1 }) : end, 'End date');
    return {
      title: String(input.title ?? '').trim(),
      description: input.description ?? '',
      start: allDay ? start.toISODate() : start.toISO(),
      end: allDay ? end.toISODate() : end.toISO(),
      allDay,
      status: input.status ?? 'open',
      priority: input.priority ?? 'medium',
      kind,
      reminderMinutes: kind === 'reminder' ? 10 : 30,
      managed: input.managed ?? true,
      htmlLink: null,
    };
  }

  function insert(input) {
    sequence += 1;
    const task = { id: `evt${sequence}`, ...build(input) };
    store.set(task.id, task);
    return task;
  }

  function guard(method) {
    calls.push(method);
    if (failures.has(method)) throw failures.get(method);
  }

  // Seed data bypasses the window so tests can place items anywhere.
  for (const item of seed) {
    sequence += 1;
    const allDay = item.allDay === true || isDateOnly(item.start);
    const start = at(item.start);
    const end = item.end ? at(item.end) : (allDay ? start.plus({ days: 1 }) : start.plus({ hours: 1 }));
    store.set(`evt${sequence}`, {
      id: `evt${sequence}`,
      title: item.title,
      description: '',
      start: allDay ? start.toISODate() : start.toISO(),
      end: allDay ? end.toISODate() : end.toISO(),
      allDay,
      status: item.status ?? 'open',
      priority: item.priority ?? 'medium',
      kind: item.kind ?? 'task',
      reminderMinutes: 30,
      managed: item.managed ?? true,
      htmlLink: null,
    });
  }

  return {
    calls,
    /** Makes every later call of `method` throw `error`. */
    failOn: (method, error) => failures.set(method, error),
    all: () => [...store.values()].map(copy),
    byTitle: (title) => [...store.values()].filter((task) => task.title === title).map(copy),

    async list({ from, to } = {}) {
      guard('list');
      const range = clampRange(from, to, zone, now);
      if (!range) return [];
      return [...store.values()]
        .filter((task) => at(task.start) <= DateTime.fromISO(range.to) && at(task.end) > DateTime.fromISO(range.from))
        .sort((a, b) => (a.start < b.start ? -1 : 1))
        .map(copy);
    },
    async get(id) {
      guard('get');
      if (!store.has(id)) throw new AppError(ErrorCodes.NOT_FOUND, 'Task not found');
      return copy(store.get(id));
    },
    async create(input) {
      guard('create');
      if (!String(input.title ?? '').trim()) throw new AppError(ErrorCodes.VALIDATION, 'title is required');
      return copy(insert(input));
    },
    async update(id, patch) {
      guard('update');
      const current = store.get(id);
      if (!current) throw new AppError(ErrorCodes.NOT_FOUND, 'Task not found');
      if (!current.managed) throw new AppError(ErrorCodes.FORBIDDEN, 'Not editable');
      const merged = { ...current, ...patch };
      const rebuilt = patch.start || patch.end || patch.allDay !== undefined ? build(merged) : {};
      const next = { ...current, ...patch, ...rebuilt, id };
      store.set(id, next);
      return copy(next);
    },
    async remove(id) {
      guard('remove');
      const current = store.get(id);
      if (!current) throw new AppError(ErrorCodes.NOT_FOUND, 'Task not found');
      if (!current.managed) throw new AppError(ErrorCodes.FORBIDDEN, 'Not editable');
      store.delete(id);
    },
  };
}

/** Runs one chat turn without an API key (rules provider). */
export function chat(message, { service, timezone = 'Asia/Kolkata', now = NOW, history = [], env = {} } = {}) {
  return handleChat({ message, history, timezone, tasks: service ?? createFakeTaskService({ timezone, now }), now, env });
}

/** Builds the history array the client would send after a conversation. */
export function conversation(...turns) {
  return turns.map((content, index) => ({ role: index % 2 === 0 ? 'user' : 'assistant', content }));
}

// ---- scripted Anthropic client -----------------------------------------------------------------------------

export const textResponse = (text) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text }] });
export const toolResponse = (...uses) => ({
  stop_reason: 'tool_use',
  content: uses.map(([name, input], index) => ({ type: 'tool_use', id: `toolu_${name}_${index}`, name, input })),
});

/** Returns the scripted responses in order; a function entry may throw to simulate an API failure. */
export function createStubClient(script) {
  const requests = [];
  return {
    requests,
    messages: {
      async create(params, options) {
        requests.push({ params: structuredClone(params), options });
        const next = script[requests.length - 1];
        if (next === undefined) throw new Error('stub client script exhausted');
        return typeof next === 'function' ? next(params) : next;
      },
    },
  };
}
