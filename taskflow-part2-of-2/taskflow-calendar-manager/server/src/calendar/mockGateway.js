// In-memory CalendarGateway that behaves like Google Calendar v3 (generated ids, merge-patch semantics,
// exclusive all-day end, recurring series expanded like singleEvents=true).
// A store is either per demo session (memory only) or the shared, file-backed local calendar:
// every mutation calls store.persist() when the store has one (see localCalendar.js).
// Events deliberately have no htmlLink: a local event cannot be opened in the real Google Calendar.
import { randomBytes } from 'node:crypto';
import { DateTime } from 'luxon';
import { AppError, ErrorCodes } from '../errors.js';
import { expandRecurrence, resolveInstance } from './recurrence.js';
import { seedEvents } from './yearSeed.js';

const ID_ALPHABET = '0123456789abcdefghijklmnopqrstuv'; // Google event ids use base32hex
// The calendar lives in server memory (and one JSON file), so it is bounded. Listing never truncates below this.
export const MAX_MOCK_EVENTS = 2000;

const newEventId = () => Array.from(randomBytes(26), (byte) => ID_ALPHABET[byte % 32]).join('');

/** RFC 7386 merge patch, which is how Google's events.patch treats nested objects; null deletes a key, arrays are replaced. */
function mergePatch(target, patch) {
  if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) return structuredClone(patch);
  const result = target !== null && typeof target === 'object' && !Array.isArray(target) ? { ...target } : {};
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete result[key];
    else result[key] = mergePatch(result[key], value);
  }
  return result;
}

/** `events` restores previously saved resources as-is; otherwise the store is seeded with a year of sample data. */
export function createMockStore({ timezone, now = () => new Date(), events }) {
  const store = { timezone, now, events: new Map(), persist: null, createdAt: now().toISOString() };
  if (events) for (const event of events) store.events.set(event.id, event);
  else for (const resource of seedEvents({ now: now(), timezone })) insert(store, resource);
  return store;
}

function insert(store, resource) {
  if (!resource?.start || !resource?.end) throw new AppError(ErrorCodes.GOOGLE_ERROR, 'Google rejected the event: start and end are required.');
  if (store.events.size >= MAX_MOCK_EVENTS) {
    throw new AppError(ErrorCodes.VALIDATION, `The calendar is full (${MAX_MOCK_EVENTS} events). Delete some tasks to add more.`);
  }
  const id = newEventId();
  const stamp = store.now().toISOString();
  const event = {
    kind: 'calendar#event',
    status: 'confirmed',
    ...structuredClone(resource),
    id,
    created: stamp,
    updated: stamp,
  };
  store.events.set(id, event);
  return event;
}

const SERIES_ID = /^([0-9a-v]+)_/;

function boundsOf(event, timezone) {
  const at = (time) => (time.dateTime ? Date.parse(time.dateTime) : DateTime.fromISO(time.date, { zone: timezone }).toMillis());
  return { start: at(event.start), end: at(event.end) };
}

export function createMockGateway(store) {
  const find = (id) => {
    const event = store.events.get(id);
    if (!event) throw new AppError(ErrorCodes.NOT_FOUND, 'Event not found.');
    return event;
  };
  // Single occurrences of a repeating series are readable (like Google) but only the series can be changed.
  const findInstance = (id) => {
    const series = store.events.get(SERIES_ID.exec(id)?.[1]);
    const instance = series?.recurrence ? resolveInstance(series, id, store.timezone) : null;
    if (!instance) throw new AppError(ErrorCodes.NOT_FOUND, 'Event not found.');
    return instance;
  };
  const changed = () => store.persist?.();

  return {
    async listEvents({ timeMin, timeMax }) {
      const from = Date.parse(timeMin);
      const to = Date.parse(timeMax);
      return [...store.events.values()]
        .flatMap((event) => (event.recurrence?.length ? expandRecurrence(event, from, to, store.timezone) : [event]))
        .map((event) => ({ event, ...boundsOf(event, store.timezone) }))
        .filter(({ start, end }) => end > from && start < to)
        .sort((a, b) => a.start - b.start)
        .map(({ event }) => structuredClone(event));
    },

    async getEvent(id) {
      return structuredClone(store.events.has(id) ? find(id) : findInstance(id));
    },

    async insertEvent(resource) {
      const event = structuredClone(insert(store, resource));
      changed();
      return event;
    },

    async patchEvent(id, patch) {
      const merged = { ...mergePatch(find(id), patch), id, updated: store.now().toISOString() };
      store.events.set(id, merged);
      changed();
      return structuredClone(merged);
    },

    async deleteEvent(id) {
      find(id);
      store.events.delete(id);
      changed();
    },
  };
}
