// Drives the real googleapis client + googleGateway + taskService over HTTP against a fake Calendar API.
// The fake only speaks the Calendar v3 REST shape (paths, query string, JSON bodies) and delegates storage to the
// mock gateway, so these tests prove what actually goes over the wire without needing Google credentials.
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { google } from 'googleapis';
import { createGoogleGateway } from '../src/calendar/googleGateway.js';
import { createMockGateway, createMockStore } from '../src/calendar/mockGateway.js';
import { createTaskService } from '../src/services/taskService.js';
import { NOW, clock } from './helpers.js';

const TZ = 'Europe/Berlin';
const EVENTS_PATH = /^\/calendar\/v3\/calendars\/primary\/events(?:\/([^/?]+))?$/;

function startFakeCalendarApi(mock) {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const url = new URL(req.url, 'http://fake');
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : undefined;
    requests.push({ method: req.method, path: url.pathname, query: url.searchParams, body, authorization: req.headers.authorization });

    const [, id] = EVENTS_PATH.exec(url.pathname) ?? [];
    const send = (status, payload) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(payload === undefined ? '' : JSON.stringify(payload));
    };
    try {
      if (req.method === 'GET' && !id) {
        const items = await mock.listEvents({ timeMin: url.searchParams.get('timeMin'), timeMax: url.searchParams.get('timeMax') });
        return send(200, { kind: 'calendar#events', items });
      }
      if (req.method === 'POST' && !id) return send(200, await mock.insertEvent(body));
      if (req.method === 'GET') return send(200, await mock.getEvent(id));
      if (req.method === 'PATCH') return send(200, await mock.patchEvent(id, body));
      if (req.method === 'DELETE') {
        await mock.deleteEvent(id);
        return send(204);
      }
      return send(405, {});
    } catch (err) {
      return send(err.status ?? 500, { error: { code: err.status ?? 500, message: err.message } });
    }
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, requests, port: server.address().port })));
}

describe('googleapis client over HTTP', () => {
  let fake;
  let service;
  let requests;

  before(async () => {
    const mock = createMockGateway(createMockStore({ timezone: TZ, now: clock() }));
    fake = await startFakeCalendarApi(mock);
    ({ requests } = fake);
    const auth = new google.auth.OAuth2('id', 'secret', 'http://localhost/cb');
    auth.setCredentials({ access_token: 'ya29.test-token', expiry_date: NOW.getTime() + 24 * 3600 * 1000 * 365 });
    const calendar = google.calendar({ version: 'v3', auth, rootUrl: `http://127.0.0.1:${fake.port}/` });
    service = createTaskService({ gateway: createGoogleGateway(auth, calendar), timezone: TZ, now: clock() });
  });

  after(() => fake.server.close());

  const last = () => requests[requests.length - 1];

  it('lists with the view window as RFC 3339 instants, singleEvents and startTime ordering, authorised with the bearer token', async () => {
    const tasks = await service.list();
    assert.ok(tasks.length >= 9);
    const list = requests.find((r) => r.method === 'GET' && !r.path.endsWith('/events/'));
    assert.equal(list.authorization, 'Bearer ya29.test-token');
    assert.equal(list.query.get('singleEvents'), 'true');
    assert.equal(list.query.get('orderBy'), 'startTime');
    assert.equal(list.query.get('maxResults'), '250');
    assert.equal(list.query.get('showDeleted'), 'false');
    assert.equal(list.query.get('timeMin'), '2026-10-26T23:00:00.000Z'); // Berlin midnight, one month back
    assert.equal(list.query.get('timeMax'), '2027-11-27T22:59:59.999Z'); // end of 27 Nov 2027 Berlin
  });

  it('sends a timed task as dateTime+timeZone with popup reminders and private extended properties', async () => {
    const task = await service.create({ title: 'Wire check', start: '2026-12-01T09:00:00', priority: 'high', reminderMinutes: 45 });
    const post = last();
    assert.equal(post.method, 'POST');
    assert.equal(post.query.get('sendUpdates'), 'none');
    assert.deepEqual(post.body, {
      summary: 'Wire check',
      start: { dateTime: '2026-12-01T09:00:00+01:00', timeZone: TZ },
      end: { dateTime: '2026-12-01T10:00:00+01:00', timeZone: TZ },
      colorId: '11',
      reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 45 }] },
      extendedProperties: { private: { taskflow: '1', kind: 'task', status: 'open', priority: 'high' } },
    });
    assert.equal(task.reminderMinutes, 45);
    assert.equal(task.start, '2026-12-01T09:00:00+01:00');
  });

  it('sends an all-day task as date-only fields with an exclusive end, and "no reminder" as empty overrides', async () => {
    const task = await service.create({ title: 'Offsite', start: '2026-12-10', end: '2026-12-12', reminderMinutes: null });
    const { body } = last();
    assert.deepEqual(body.start, { date: '2026-12-10' });
    assert.deepEqual(body.end, { date: '2026-12-12' });
    assert.deepEqual(body.reminders, { useDefault: false, overrides: [] });
    assert.equal(task.allDay, true);
    assert.equal(task.end, '2026-12-12');
    assert.equal(task.reminderMinutes, null);
  });

  it('patches only the changed fields; marking done sets status, graphite colour and the full private map', async () => {
    const created = await service.create({ title: 'To finish', start: '2026-12-02T14:00:00' });
    await service.update(created.id, { status: 'done' });
    const patch = last();
    assert.equal(patch.method, 'PATCH');
    assert.equal(patch.path.endsWith(`/events/${created.id}`), true);
    assert.deepEqual(patch.body, {
      extendedProperties: { private: { taskflow: '1', kind: 'task', status: 'done', priority: 'medium' } },
      colorId: '8',
    });
  });

  it('clears the unused start/end fields with explicit nulls when a task flips between timed and all-day', async () => {
    const created = await service.create({ title: 'Flip', start: '2026-12-03T09:00:00' });
    const flipped = await service.update(created.id, { start: '2026-12-04', allDay: true });
    assert.deepEqual(last().body.start, { date: '2026-12-04', dateTime: null, timeZone: null });
    assert.equal(flipped.allDay, true);
    assert.equal(flipped.start, '2026-12-04');
    assert.equal(flipped.end, '2026-12-05');

    const back = await service.update(created.id, { start: '2026-12-04T10:00:00', allDay: false });
    assert.equal(last().body.start.date, null);
    assert.equal(back.allDay, false);
    assert.equal(back.start, '2026-12-04T10:00:00+01:00');
  });

  it('deletes with DELETE /events/:id and reports NOT_FOUND for unknown ids', async () => {
    const created = await service.create({ title: 'Temp', start: '2026-12-05T09:00:00' });
    await service.remove(created.id);
    assert.equal(last().method, 'DELETE');
    await assert.rejects(service.get(created.id), (err) => err.code === 'NOT_FOUND' && err.status === 404);
  });
});
