import { attachTokenPersistence, createOAuthClient } from './googleAuth.js';
import { createGoogleGateway } from './googleGateway.js';
import { openLocalCalendar } from './localCalendar.js';
import { createMockGateway, createMockStore } from './mockGateway.js';

export { createMockStore } from './mockGateway.js';

/** Picks the gateway for a session: the local (mock) calendar for demo sessions, Google Calendar otherwise. */
export function createCalendarProvider({ config, sessions }) {
  return {
    forSession(session) {
      if (session.mode === 'demo') return createMockGateway(session.calendar);
      const client = createOAuthClient(config.google);
      client.setCredentials(session.tokens);
      attachTokenPersistence(client, sessions, session.id);
      return createGoogleGateway(client);
    },
  };
}

/**
 * Hands out the calendar behind a local login: one shared file-backed calendar (created lazily at the first
 * login, in that user's timezone), or - when LOCAL_CALENDAR_FILE is set empty - a fresh in-memory one per login.
 */
export function createLocalCalendars({ config, now }) {
  let shared;
  return {
    open(timezone) {
      if (!config.localCalendarFile) return createMockStore({ timezone, now });
      shared ??= openLocalCalendar({ file: config.localCalendarFile, timezone, now });
      return shared;
    },
  };
}
