// The "local calendar": an offline stand-in for Google Calendar. One shared mock store persisted to a
// JSON file, so tasks created in the UI or chat survive restarts. First run seeds a year of sample data.
import fs from 'node:fs';
import path from 'node:path';
import { createMockStore } from './mockGateway.js';

const FORMAT_VERSION = 1;

function writeAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, file);
}

function readSaved(file, log) {
  if (!fs.existsSync(file)) return null;
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (saved?.version !== FORMAT_VERSION || !Array.isArray(saved.events) || typeof saved.timezone !== 'string') {
      throw new Error('unexpected file format');
    }
    return saved;
  } catch (err) {
    const backup = `${file}.corrupt-${new Date().toISOString().replace(/[:.]/g, '-')}`;
    fs.renameSync(file, backup);
    log.warn(`[local-calendar] ${file} was unreadable (${err.message}); moved to ${backup} and starting from fresh sample data.`);
    return null;
  }
}

/**
 * Loads the saved calendar, or seeds a new one (a year of sample data relative to `now`, in `timezone`).
 * `reset` discards whatever is saved. Returns a mock store whose mutations are written back to `file`.
 */
export function openLocalCalendar({ file, timezone, now = () => new Date(), reset = false, log = console }) {
  const saved = reset ? null : readSaved(file, log);
  const store = saved
    ? createMockStore({ timezone: saved.timezone, now, events: saved.events })
    : createMockStore({ timezone, now });
  if (saved?.createdAt) store.createdAt = saved.createdAt;

  store.persist = () => {
    try {
      writeAtomic(file, { version: FORMAT_VERSION, timezone: store.timezone, createdAt: store.createdAt, events: [...store.events.values()] });
    } catch (err) {
      // The in-memory calendar keeps working; only durability is lost.
      log.warn(`[local-calendar] could not save ${file}: ${err.message}`);
    }
  };
  if (!saved) store.persist();
  return store;
}
