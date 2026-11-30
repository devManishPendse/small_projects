// Re-creates the local calendar with fresh sample data (a year starting today). Discards saved changes.
import { buildConfig, loadEnvFile } from '../src/config.js';
import { openLocalCalendar } from '../src/calendar/localCalendar.js';
import { resolveTimezone } from '../src/limits.js';

loadEnvFile();
const config = buildConfig(process.env);
if (!config.localCalendarFile) {
  console.error('LOCAL_CALENDAR_FILE is empty, so the local calendar is memory-only and there is nothing to reset.');
  process.exit(1);
}
const timezone = resolveTimezone(process.env.DEFAULT_TIMEZONE);
const store = openLocalCalendar({ file: config.localCalendarFile, timezone, reset: true });
console.log(`Local calendar reset: ${store.events.size} events saved to ${config.localCalendarFile} (timezone ${timezone}).`);
