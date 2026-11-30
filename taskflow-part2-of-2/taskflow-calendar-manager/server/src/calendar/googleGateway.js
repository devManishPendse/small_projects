// CalendarGateway backed by the real Google Calendar v3 API (user's primary calendar).
import { google } from 'googleapis';
import { AppError, ErrorCodes } from '../errors.js';

const CALENDAR_ID = 'primary';
const MAX_RESULTS = 250; // page size
const MAX_PAGES = 12; // the 13-month view window of a busy calendar (recurring series expanded) needs a few pages

/** Maps any googleapis failure to an AppError. Upstream messages are never forwarded to the client. */
export function translateGoogleError(err) {
  if (err instanceof AppError) return err;
  const status = Number(err?.status ?? err?.response?.status ?? err?.code);
  const reason = String(err?.response?.data?.error ?? err?.message ?? '');

  let mapped;
  if (status === 401 || /invalid_grant|No refresh token is set/i.test(reason)) {
    mapped = new AppError(ErrorCodes.UNAUTHENTICATED, 'Your Google session has expired or access was revoked. Please sign in again.');
  } else if (status === 404 || status === 410) {
    mapped = new AppError(ErrorCodes.NOT_FOUND, 'Event not found in Google Calendar.');
  } else if (status === 429 || err?.response?.data?.error?.errors?.some?.((e) => /rateLimit|quota/i.test(e.reason))) {
    mapped = new AppError(ErrorCodes.GOOGLE_ERROR, 'Google Calendar is rate limiting requests. Please retry shortly.');
  } else if (status === 403) {
    mapped = new AppError(ErrorCodes.GOOGLE_ERROR, 'Google Calendar denied the request. Check that calendar access was granted.');
  } else {
    mapped = new AppError(ErrorCodes.GOOGLE_ERROR, 'Google Calendar is unavailable right now. Please try again.');
  }
  mapped.cause = err;
  return mapped;
}

/** @param auth an OAuth2 client with the user's credentials; `calendar` is injectable for tests. */
export function createGoogleGateway(auth, calendar = google.calendar({ version: 'v3', auth })) {
  const call = async (request) => {
    try {
      return (await request()).data;
    } catch (err) {
      throw translateGoogleError(err);
    }
  };

  return {
    async listEvents({ timeMin, timeMax }) {
      const events = [];
      let pageToken;
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const data = await call(() => calendar.events.list({
          calendarId: CALENDAR_ID,
          timeMin,
          timeMax,
          singleEvents: true,
          orderBy: 'startTime',
          maxResults: MAX_RESULTS,
          showDeleted: false,
          pageToken,
        }));
        events.push(...(data.items ?? []));
        pageToken = data.nextPageToken;
        if (!pageToken) break;
      }
      return events.filter((event) => event.status !== 'cancelled');
    },

    async getEvent(id) {
      const event = await call(() => calendar.events.get({ calendarId: CALENDAR_ID, eventId: id }));
      if (event.status === 'cancelled') throw new AppError(ErrorCodes.NOT_FOUND, 'Event not found in Google Calendar.');
      return event;
    },

    insertEvent(resource) {
      return call(() => calendar.events.insert({ calendarId: CALENDAR_ID, requestBody: resource, sendUpdates: 'none' }));
    },

    patchEvent(id, patch) {
      return call(() => calendar.events.patch({ calendarId: CALENDAR_ID, eventId: id, requestBody: patch, sendUpdates: 'none' }));
    },

    async deleteEvent(id) {
      await call(() => calendar.events.delete({ calendarId: CALENDAR_ID, eventId: id, sendUpdates: 'none' }));
    },
  };
}
