import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { DateTime } from 'luxon';
import { openLocalCalendar } from '../src/calendar/localCalendar.js';
import { createMockGateway, createMockStore } from '../src/calendar/mockGateway.js';
import { expandRecurrence, parseRule } from '../src/calendar/recurrence.js';
import { seedEvents } from '../src/calendar/yearSeed.js';
import { createTaskService } from '../src/services/taskService.js';
import { NOW, baseEnv, clock, expectAppError, startServer } from './helpers.js';

const TZ = 'Asia/Kolkata';
const ms = (iso) => Date.parse(iso);
const quiet = { warn() {} };
const tmpFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'taskflow-local-')), 'cal.json');

const series = (extra) => ({
  id: 'abc', summary: 'Series', start: { dateTime: '2026-11-02T10:00:00+05:30', timeZone: TZ },
  end: { dateTime: '2026-11-02T10:30:00+05:30', timeZone: TZ }, ...extra,
});

describe('recurrence expansion', () => {
  it('parses supported rules and rejects unknown frequencies', () => {
    assert.deepEqual(parseRule(['RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,FR;COUNT=4']), {
      freq: 'WEEKLY', interval: 2, byDay: [1, 5], count: 4, until: null,
    });
    assert.equal(parseRule(['RRULE:FREQ=HOURLY']), null);
    assert.equal(parseRule([]), null);
    assert.equal(parseRule(undefined), null);
  });

  it('expands a weekly rule into occurrences with Google-style ids', () => {
    const event = series({ recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=MO'] });
    const items = expandRecurrence(event, ms('2026-11-01T00:00:00Z'), ms('2026-12-01T00:00:00Z'), TZ);
    assert.deepEqual(items.map((i) => i.start.dateTime.slice(0, 10)), ['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30']);
    assert.equal(items[0].id, 'abc_20261102T043000Z');
    assert.equal(items[0].recurringEventId, 'abc');
    assert.equal(items[0].recurrence, undefined);
    assert.equal(items[0].end.dateTime, '2026-11-02T10:30:00+05:30');
  });

  it('supports INTERVAL, several BYDAY values, COUNT and UNTIL', () => {
    const all = [ms('2026-01-01T00:00:00Z'), ms('2028-01-01T00:00:00Z')];
    const days = (rule) => expandRecurrence(series({ recurrence: [`RRULE:${rule}`] }), ...all, TZ).map((i) => i.start.dateTime.slice(5, 10));
    assert.deepEqual(days('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO;COUNT=3'), ['11-02', '11-16', '11-30']);
    assert.deepEqual(days('FREQ=WEEKLY;BYDAY=TU,TH;COUNT=4'), ['11-03', '11-05', '11-10', '11-12']);
    assert.deepEqual(days('FREQ=DAILY;UNTIL=20261105T000000Z'), ['11-02', '11-03', '11-04', '11-05']);
    assert.deepEqual(days('FREQ=MONTHLY;COUNT=3'), ['11-02', '12-02', '01-02']);
  });

  it('expands all-day yearly rules and keeps multi-day length', () => {
    const birthday = { id: 'bd', summary: 'B-day', start: { date: '2025-03-18' }, end: { date: '2025-03-19' }, recurrence: ['RRULE:FREQ=YEARLY'] };
    const items = expandRecurrence(birthday, ms('2026-01-01T00:00:00Z'), ms('2028-01-01T00:00:00Z'), TZ);
    assert.deepEqual(items.map((i) => [i.start.date, i.end.date, i.id]), [
      ['2026-03-18', '2026-03-19', 'bd_20260318'], ['2027-03-18', '2027-03-19', 'bd_20270318'],
    ]);
  });

  it('keeps wall-clock time across a DST change', () => {
    const event = {
      id: 'ny', summary: 'Standup', start: { dateTime: '2026-03-02T09:00:00-05:00', timeZone: 'America/New_York' },
      end: { dateTime: '2026-03-02T09:15:00-05:00', timeZone: 'America/New_York' }, recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=MO'],
    };
    const items = expandRecurrence(event, ms('2026-03-01T00:00:00Z'), ms('2026-03-20T00:00:00Z'), 'UTC');
    assert.deepEqual(items.map((i) => i.start.dateTime), ['2026-03-02T09:00:00-05:00', '2026-03-09T09:00:00-04:00', '2026-03-16T09:00:00-04:00']);
  });

  it('only returns occurrences overlapping the requested range', () => {
    const event = series({ recurrence: ['RRULE:FREQ=DAILY'] });
    const items = expandRecurrence(event, ms('2026-11-10T00:00:00Z'), ms('2026-11-12T00:00:00Z'), TZ);
    assert.equal(items.length, 2);
  });
});

describe('mock gateway with recurring events', () => {
  const setup = () => {
    const store = createMockStore({ timezone: TZ, now: clock(), events: [] });
    return { store, gateway: createMockGateway(store) };
  };

  it('lists occurrences, reads one by id, and refuses to change a single occurrence', async () => {
    const { gateway } = setup();
    const base = await gateway.insertEvent({ ...series({}), id: undefined, recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=MO'] });
    const listed = await gateway.listEvents({ timeMin: '2026-11-01T00:00:00Z', timeMax: '2026-11-20T00:00:00Z' });
    assert.equal(listed.length, 3);
    assert.ok(listed.every((e) => e.recurringEventId === base.id && !e.recurrence));

    const one = await gateway.getEvent(listed[1].id);
    assert.equal(one.start.dateTime, listed[1].start.dateTime);
    await assert.rejects(gateway.getEvent(`${base.id}_20990101T000000Z`), expectAppError('NOT_FOUND'));
    await assert.rejects(gateway.patchEvent(listed[1].id, { summary: 'x' }), expectAppError('NOT_FOUND'));
    await assert.rejects(gateway.deleteEvent(listed[1].id), expectAppError('NOT_FOUND'));

    await gateway.deleteEvent(base.id); // deleting the series removes every occurrence
    assert.equal((await gateway.listEvents({ timeMin: '2026-11-01T00:00:00Z', timeMax: '2026-12-20T00:00:00Z' })).length, 0);
  });
});

describe('year seed', () => {
  const events = seedEvents({ now: NOW, timezone: TZ });
  const store = createMockStore({ timezone: TZ, now: clock(), events: [] });
  const gateway = createMockGateway(store);
  const service = createTaskService({ gateway, timezone: TZ, now: clock() });
  for (const e of events) store.events.set(`seed${store.events.size}`, { ...e, id: `seed${store.events.size}` });

  it('is deterministic', () => {
    assert.deepEqual(seedEvents({ now: NOW, timezone: TZ }), events);
  });

  it('spreads realistic data over the whole view window, all of it inside it', async () => {
    const tasks = await service.list();
    assert.ok(tasks.length > 250, `got ${tasks.length}`);
    const days = tasks.map((t) => t.start.slice(0, 10)).sort();
    assert.ok(days[0] >= '2026-10-27' && days.at(-1) <= '2027-11-27');
    const months = new Set(days.map((d) => d.slice(0, 7)));
    assert.ok(months.size >= 12, `only ${months.size} months have data`);
    const managed = tasks.filter((t) => t.managed);
    assert.ok(managed.length > 100);
    assert.deepEqual([...new Set(managed.map((t) => t.priority))].sort(), ['high', 'low', 'medium']);
    assert.deepEqual([...new Set(managed.map((t) => t.kind))].sort(), ['reminder', 'task']);
    assert.ok(managed.some((t) => t.allDay) && managed.some((t) => t.reminderMinutes === null || t.reminderMinutes >= 0));
  });

  it('has history that is mostly done, some overdue, and a future that is open', async () => {
    const tasks = (await service.list()).filter((t) => t.managed);
    const past = tasks.filter((t) => t.start.slice(0, 10) < '2026-11-27');
    const future = tasks.filter((t) => t.start.slice(0, 10) > '2026-11-27');
    assert.ok(past.filter((t) => t.status === 'done').length > past.filter((t) => t.status === 'open').length);
    assert.ok(past.some((t) => t.status === 'open'), 'overdue items exist');
    assert.ok(future.every((t) => t.status === 'open'));
  });

  it('includes repeating meetings, birthdays and holidays as read-only events', async () => {
    const events = (await service.list()).filter((t) => t.recurring);
    const titles = new Set(events.map((t) => t.title));
    for (const expected of ['Weekly team sync', 'Sprint planning', 'Pay rent', "Christmas Day", "Mom's birthday"]) assert.ok(titles.has(expected), expected);
    assert.ok(events.every((t) => !t.managed && t.kind === 'event'));
    assert.ok(events.filter((t) => t.title === 'Weekly team sync').length >= 50);
  });

  it('can be viewed for a year but still only scheduled 1 month ahead', async () => {
    const ahead = DateTime.fromISO('2027-03-10T10:00:00', { zone: TZ }).toISO();
    await assert.rejects(service.create({ title: 'Too far', start: ahead }), expectAppError('OUT_OF_RANGE', 422));
    const ok = await service.create({ title: 'Near', start: '2026-12-20T10:00:00' });
    assert.equal(ok.managed, true);
    // A far-future seeded item is visible but cannot be moved there.
    const far = (await service.list()).find((t) => t.managed && t.start > '2027-03-01');
    await assert.rejects(service.update(far.id, { start: '2027-06-01T10:00:00' }), expectAppError('OUT_OF_RANGE'));
  });

  it('keeps recurring occurrences read-only through the task service', async () => {
    const occurrence = (await service.list()).find((t) => t.recurring);
    await assert.rejects(service.update(occurrence.id, { title: 'x' }), expectAppError('FORBIDDEN'));
    await assert.rejects(service.remove(occurrence.id), expectAppError('FORBIDDEN'));
  });
});

describe('persistent local calendar', () => {
  it('seeds on first open, saves every change and restores them on the next open', async () => {
    const file = tmpFile();
    const first = openLocalCalendar({ file, timezone: TZ, now: clock(), log: quiet });
    assert.ok(fs.existsSync(file), 'seed is written immediately');
    const seeded = first.events.size;
    const service = createTaskService({ gateway: createMockGateway(first), timezone: TZ, now: clock() });

    const created = await service.create({ title: 'Survives restart', start: '2026-12-02T10:00:00', priority: 'high' });
    const done = (await service.list()).find((t) => t.managed && t.status === 'open' && t.title !== created.title);
    await service.update(done.id, { status: 'done' });
    const removed = (await service.list()).find((t) => t.managed && t.id !== created.id && t.id !== done.id);
    await service.remove(removed.id);

    const reopened = openLocalCalendar({ file, timezone: 'UTC', now: clock(), log: quiet });
    assert.equal(reopened.timezone, TZ, 'the saved timezone wins');
    assert.equal(reopened.events.size, seeded);
    const again = createTaskService({ gateway: createMockGateway(reopened), timezone: TZ, now: clock() });
    const tasks = await again.list();
    assert.equal(tasks.find((t) => t.id === created.id)?.title, 'Survives restart');
    assert.equal(tasks.find((t) => t.id === done.id).status, 'done');
    assert.ok(!tasks.some((t) => t.id === removed.id));
  });

  it('moves an unreadable file aside and starts from fresh sample data', () => {
    const file = tmpFile();
    fs.writeFileSync(file, '{ not json');
    const warnings = [];
    const store = openLocalCalendar({ file, timezone: TZ, now: clock(), log: { warn: (m) => warnings.push(m) } });
    assert.ok(store.events.size > 100);
    assert.match(warnings[0], /unreadable/);
    assert.ok(fs.readdirSync(path.dirname(file)).some((f) => f.includes('.corrupt-')));
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).version, 1);
  });

  it('reset discards saved changes', async () => {
    const file = tmpFile();
    const store = openLocalCalendar({ file, timezone: TZ, now: clock(), log: quiet });
    await createMockGateway(store).insertEvent({ summary: 'temp', start: { date: '2026-12-02' }, end: { date: '2026-12-03' } });
    const size = store.events.size;
    assert.equal(openLocalCalendar({ file, timezone: TZ, now: clock(), reset: true, log: quiet }).events.size, size - 1);
  });

  it('keeps working in memory when the file cannot be written', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'taskflow-local-'));
    const file = path.join(dir, 'cal.json');
    const warnings = [];
    const store = openLocalCalendar({ file, timezone: TZ, now: clock(), log: { warn: (m) => warnings.push(m) } });
    fs.rmSync(dir, { recursive: true });
    fs.writeFileSync(dir, 'a file where the directory should be');
    await createMockGateway(store).insertEvent({ summary: 'x', start: { date: '2026-12-02' }, end: { date: '2026-12-03' } });
    assert.match(warnings[0], /could not save/);
  });
});

describe('local calendar over HTTP', () => {
  it('shares one saved calendar between logins and keeps it after a "restart"', async () => {
    const file = tmpFile();
    const env = baseEnv({ LOCAL_CALENDAR_FILE: file });
    const api = { timezone: 'Europe/Berlin' };

    let server = await startServer({ env });
    await server.login(api);
    const created = await server.request('/api/tasks', { ...api, method: 'POST', body: { title: 'Persistent task', start: '2026-12-03T09:00:00' } });
    assert.equal(created.status, 201);
    await server.close();

    server = await startServer({ env });
    await server.login(api);
    const list = await server.request('/api/tasks', api);
    assert.ok(list.json.tasks.some((t) => t.title === 'Persistent task'));
    assert.ok(list.json.tasks.length > 250);
    assert.equal(list.json.limits.viewMaxDate, '2027-11-27');
    await server.close();
  });
});
