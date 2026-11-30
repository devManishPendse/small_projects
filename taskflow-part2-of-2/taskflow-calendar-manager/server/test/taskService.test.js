import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createTestService, expectAppError } from './helpers.js';

const TZ = 'Europe/Berlin'; // UTC+1 in winter; "today" is 27 Nov, window ends 27 Dec 23:59:59.999
const setup = () => createTestService({ timezone: TZ });

describe('taskService.create', () => {
  it('maps a timed task to a Google event with timezone fields, defaults and extended properties', async () => {
    const { service, gateway } = setup();
    const task = await service.create({ title: '  Write report ', start: '2026-12-01T09:00:00', priority: 'high' });

    assert.deepEqual(
      { ...task, id: undefined },
      {
        id: undefined, title: 'Write report', description: '', start: '2026-12-01T09:00:00+01:00', end: '2026-12-01T10:00:00+01:00',
        allDay: false, status: 'open', priority: 'high', kind: 'task', reminderMinutes: 30, managed: true, recurring: false, htmlLink: null,
      },
    );

    const event = await gateway.getEvent(task.id);
    assert.equal(event.summary, 'Write report');
    assert.deepEqual(event.start, { dateTime: '2026-12-01T09:00:00+01:00', timeZone: TZ });
    assert.deepEqual(event.end, { dateTime: '2026-12-01T10:00:00+01:00', timeZone: TZ });
    assert.equal(event.colorId, '11');
    assert.deepEqual(event.reminders, { useDefault: false, overrides: [{ method: 'popup', minutes: 30 }] });
    assert.deepEqual(event.extendedProperties.private, { taskflow: '1', kind: 'task', status: 'open', priority: 'high' });
  });

  it('honours offsets in the input and renders in the user timezone', async () => {
    const { service } = setup();
    const task = await service.create({ title: 'Offset', start: '2026-12-01T09:00:00Z' });
    assert.equal(task.start, '2026-12-01T10:00:00+01:00');
  });

  it('defaults reminders to 15 minutes with a 10 minute popup, and uses priority colours', async () => {
    const { service, gateway } = setup();
    const reminder = await service.create({ title: 'Call mum', start: '2026-12-02T17:00:00', kind: 'reminder', priority: 'low' });
    assert.equal(reminder.kind, 'reminder');
    assert.equal(reminder.end, '2026-12-02T17:15:00+01:00');
    assert.equal(reminder.reminderMinutes, 10);
    assert.equal((await gateway.getEvent(reminder.id)).colorId, '10');
    const medium = await service.create({ title: 'Default priority', start: '2026-12-02T17:00:00' });
    assert.equal(medium.priority, 'medium');
    assert.equal((await gateway.getEvent(medium.id)).colorId, '5');
  });

  it('creates all-day tasks with date fields and an exclusive end', async () => {
    const { service, gateway } = setup();
    const task = await service.create({ title: 'Conference', start: '2026-12-10', description: 'Hall B' });
    assert.deepEqual({ allDay: task.allDay, start: task.start, end: task.end, description: task.description }, { allDay: true, start: '2026-12-10', end: '2026-12-11', description: 'Hall B' });
    const event = await gateway.getEvent(task.id);
    assert.deepEqual(event.start, { date: '2026-12-10' });
    assert.deepEqual(event.end, { date: '2026-12-11' });

    const multi = await service.create({ title: 'Trip', start: '2026-12-10', end: '2026-12-13', allDay: true });
    assert.equal(multi.end, '2026-12-13');
  });

  it('validates the last day of an all-day task against the window', async () => {
    const { service } = setup();
    await service.create({ title: 'Last day ok', start: '2026-12-27' });
    await assert.rejects(service.create({ title: 'Day after', start: '2026-12-28' }), expectAppError('OUT_OF_RANGE', 422));
    await assert.rejects(
      service.create({ title: 'Spills over', start: '2026-12-26', end: '2026-12-29' }),
      expectAppError('OUT_OF_RANGE', 422),
    );
  });

  it('rejects out-of-range start and end, accepts the exact boundaries', async () => {
    const { service } = setup();
    await assert.rejects(service.create({ title: 'Far', start: '2027-01-15T10:00:00' }), expectAppError('OUT_OF_RANGE'));
    await assert.rejects(service.create({ title: 'Yesterday', start: '2026-11-26T23:59:00' }), expectAppError('OUT_OF_RANGE'));
    await assert.rejects(
      service.create({ title: 'End too far', start: '2026-12-27T23:00:00', end: '2026-12-28T00:00:00' }),
      expectAppError('OUT_OF_RANGE'),
    );
    await service.create({ title: 'Ends at the last moment', start: '2026-12-27T23:00:00', end: '2026-12-27T23:59:59.999' });
    await service.create({ title: 'Starts at the first moment', start: '2026-11-27T00:00:00' });
  });

  it('rejects end before or equal to start', async () => {
    const { service } = setup();
    await assert.rejects(service.create({ title: 'x', start: '2026-12-01T10:00:00', end: '2026-12-01T09:00:00' }), expectAppError('VALIDATION', 400));
    await assert.rejects(service.create({ title: 'x', start: '2026-12-01T10:00:00', end: '2026-12-01T10:00:00' }), expectAppError('VALIDATION'));
    await assert.rejects(service.create({ title: 'x', start: '2026-12-05', end: '2026-12-05', allDay: true }), expectAppError('VALIDATION'));
  });

  it('rejects malformed input', async () => {
    const { service } = setup();
    const invalid = expectAppError('VALIDATION', 400);
    await assert.rejects(service.create({ start: '2026-12-01T10:00:00' }), invalid);
    await assert.rejects(service.create({ title: '   ', start: '2026-12-01T10:00:00' }), invalid);
    await assert.rejects(service.create({ title: 'a'.repeat(201), start: '2026-12-01T10:00:00' }), invalid);
    await assert.rejects(service.create({ title: 'x', start: 'tomorrow' }), invalid);
    await assert.rejects(service.create({ title: 'x', start: '2026-13-45T10:00:00' }), invalid);
    await assert.rejects(service.create({ title: 'x', start: '2026-12-01T10:00:00', priority: 'urgent' }), invalid);
    await assert.rejects(service.create({ title: 'x', start: '2026-12-01T10:00:00', kind: 'event' }), invalid);
    await assert.rejects(service.create({ title: 'x', start: '2026-12-01T10:00:00', reminderMinutes: 40321 }), invalid);
    await assert.rejects(service.create({ title: 'x', start: '2026-12-01T10:00:00', reminderMinutes: -1 }), invalid);
    await assert.rejects(service.create({ title: 'x', start: '2026-12-01' , allDay: false }), invalid);
    await assert.rejects(service.create(undefined), invalid);
  });

  it('caps the default end of a timed task at the end of the window instead of rejecting it', async () => {
    const { service } = setup();
    const task = await service.create({ title: 'Late', start: '2026-12-27T23:30:00' });
    assert.match(task.end, /^2026-12-27T23:59:59\.999\+01:00$/);
    await assert.rejects(service.create({ title: 'Late', start: '2026-12-27T23:30:00', end: '2026-12-28T00:30:00' }), expectAppError('OUT_OF_RANGE'));
  });

  it('accepts reminderMinutes at both bounds; null means no reminder, omitted means the default', async () => {
    const { service } = setup();
    assert.equal((await service.create({ title: 'a', start: '2026-12-01T10:00:00', reminderMinutes: 0 })).reminderMinutes, 0);
    assert.equal((await service.create({ title: 'b', start: '2026-12-01T10:00:00', reminderMinutes: 40320 })).reminderMinutes, 40320);
    const none = await service.create({ title: 'c', start: '2026-12-01T10:00:00', end: null, description: null, reminderMinutes: null });
    assert.equal(none.reminderMinutes, null);
    const byDefault = await service.create({ title: 'd', start: '2026-12-01T10:00:00' });
    assert.equal(byDefault.reminderMinutes, 30);
  });

  it('can remove the reminder of an existing task with reminderMinutes: null', async () => {
    const { service } = setup();
    const task = await service.create({ title: 'e', start: '2026-12-01T10:00:00' });
    const updated = await service.update(task.id, { reminderMinutes: null });
    assert.equal(updated.reminderMinutes, null);
  });
});

describe('taskService.update / remove', () => {
  const create = (service, extra = {}) => service.create({ title: 'Task', start: '2026-12-01T09:00:00', priority: 'high', ...extra });

  it('updates title, description and priority colour', async () => {
    const { service, gateway } = setup();
    const { id } = await create(service);
    const updated = await service.update(id, { title: 'Renamed', description: 'Details', priority: 'low' });
    assert.deepEqual([updated.title, updated.description, updated.priority], ['Renamed', 'Details', 'low']);
    const event = await gateway.getEvent(id);
    assert.equal(event.colorId, '10');
    assert.equal(event.extendedProperties.private.priority, 'low');
    assert.equal((await service.update(id, { description: '' })).description, '');
  });

  it('marks done with graphite colour and restores the priority colour on reopen', async () => {
    const { service, gateway } = setup();
    const { id } = await create(service);

    const done = await service.update(id, { status: 'done' });
    assert.equal(done.status, 'done');
    let event = await gateway.getEvent(id);
    assert.equal(event.colorId, '8');
    assert.equal(event.extendedProperties.private.status, 'done');
    assert.equal(event.extendedProperties.private.taskflow, '1');

    await service.update(id, { priority: 'medium' });
    assert.equal((await gateway.getEvent(id)).colorId, '8', 'done tasks stay graphite when priority changes');

    const reopened = await service.update(id, { status: 'open' });
    assert.equal(reopened.status, 'open');
    event = await gateway.getEvent(id);
    assert.equal(event.colorId, '5');
    assert.equal(event.extendedProperties.private.status, 'open');
  });

  it('can complete a task whose dates are already outside the window', async () => {
    const { service, gateway } = setup();
    const { id } = await create(service);
    await gateway.patchEvent(id, { start: { dateTime: '2026-11-01T09:00:00+01:00' }, end: { dateTime: '2026-11-01T10:00:00+01:00' } });
    assert.equal((await service.update(id, { status: 'done' })).status, 'done');
  });

  it('reschedules, keeping the duration when only the start moves', async () => {
    const { service } = setup();
    const { id } = await create(service, { end: '2026-12-01T11:30:00' });
    const moved = await service.update(id, { start: '2026-12-03T14:00:00' });
    assert.equal(moved.start, '2026-12-03T14:00:00+01:00');
    assert.equal(moved.end, '2026-12-03T16:30:00+01:00');
    const stretched = await service.update(id, { end: '2026-12-03T18:00:00' });
    assert.equal(stretched.end, '2026-12-03T18:00:00+01:00');
  });

  it('switches between timed and all-day, requiring a start', async () => {
    const { service, gateway } = setup();
    const { id } = await create(service);
    await assert.rejects(service.update(id, { allDay: true }), expectAppError('VALIDATION'));
    const allDay = await service.update(id, { start: '2026-12-04' });
    assert.deepEqual([allDay.allDay, allDay.start, allDay.end], [true, '2026-12-04', '2026-12-05']);
    assert.deepEqual((await gateway.getEvent(id)).start, { date: '2026-12-04' });
    const timed = await service.update(id, { start: '2026-12-04T08:00:00' });
    assert.deepEqual([timed.allDay, timed.start, timed.end], [false, '2026-12-04T08:00:00+01:00', '2026-12-04T09:00:00+01:00']);
    assert.equal((await gateway.getEvent(id)).start.date, undefined);
  });

  it('enforces the window on changed dates and leaves the event untouched', async () => {
    const { service } = setup();
    const original = await create(service);
    await assert.rejects(service.update(original.id, { start: '2027-03-01T09:00:00' }), expectAppError('OUT_OF_RANGE', 422));
    await assert.rejects(service.update(original.id, { end: '2027-03-01T09:00:00' }), expectAppError('OUT_OF_RANGE', 422));
    await assert.rejects(service.update(original.id, { end: '2026-12-01T08:00:00' }), expectAppError('VALIDATION'));
    await assert.rejects(service.update(original.id, { start: '2026-12-02', allDay: false }), expectAppError('VALIDATION'));
    const after = await service.get(original.id);
    assert.deepEqual({ ...after }, { ...original });
  });

  describe('tasks that started before today (in progress)', () => {
    const startedBefore = async (extra = {}, event = {}) => {
      const ctx = setup();
      const { id } = await create(ctx.service, extra);
      await ctx.gateway.patchEvent(id, {
        start: { dateTime: '2026-11-25T09:00:00+01:00' }, end: { dateTime: '2026-11-28T17:00:00+01:00' }, ...event,
      });
      return { ...ctx, id };
    };

    it('lets the end be changed, even to a time on the first day, without touching the start', async () => {
      const { service, id } = await startedBefore();
      assert.equal((await service.update(id, { end: '2026-11-29T17:00:00' })).end, '2026-11-29T17:00:00+01:00');
      assert.equal((await service.update(id, { end: '2026-11-27T18:00:00+01:00' })).end, '2026-11-27T18:00:00+01:00');
    });

    it('accepts a start that is the same instant in another format, and still checks the end', async () => {
      const { service, id } = await startedBefore();
      const same = await service.update(id, { start: '2026-11-25T08:00:00.000Z', end: '2026-11-28T18:00:00.000+01:00', kind: 'reminder' });
      assert.deepEqual([same.start, same.end], ['2026-11-25T09:00:00+01:00', '2026-11-28T18:00:00+01:00']);
      await assert.rejects(service.update(id, { end: '2027-03-01T09:00:00' }), expectAppError('OUT_OF_RANGE', 422));
      await assert.rejects(service.update(id, { end: '2026-11-26T09:00:00' }), expectAppError('OUT_OF_RANGE', 422));
    });

    it('still refuses to move the start to another time before today', async () => {
      const { service, id } = await startedBefore();
      await assert.rejects(service.update(id, { start: '2026-11-24T09:00:00' }), expectAppError('OUT_OF_RANGE', 422));
      await assert.rejects(service.update(id, { start: '2026-11-25T10:00:00' }), expectAppError('OUT_OF_RANGE', 422));
    });

    it('lets an all-day task be extended, but not moved earlier or flipped onto a past day', async () => {
      const { service, id } = await startedBefore({ start: '2026-12-01', end: '2026-12-02', allDay: true }, {
        start: { date: '2026-11-25' }, end: { date: '2026-11-29' },
      });
      assert.equal((await service.update(id, { end: '2026-11-30' })).end, '2026-11-30');
      assert.equal((await service.update(id, { start: '2026-11-25', end: '2026-12-02' })).end, '2026-12-02');
      await assert.rejects(service.update(id, { start: '2026-11-24' }), expectAppError('OUT_OF_RANGE', 422));
      await assert.rejects(service.update(id, { start: '2026-11-25T09:00:00', allDay: false }), expectAppError('OUT_OF_RANGE', 422));
    });
  });

  it('rejects empty and invalid patches', async () => {
    const { service } = setup();
    const { id } = await create(service);
    await assert.rejects(service.update(id, {}), expectAppError('VALIDATION'));
    await assert.rejects(service.update(id, { status: 'archived' }), expectAppError('VALIDATION'));
    await assert.rejects(service.update(id, { title: '' }), expectAppError('VALIDATION'));
  });

  it('returns NOT_FOUND for unknown ids', async () => {
    const { service } = setup();
    await assert.rejects(service.update('nope', { title: 'x' }), expectAppError('NOT_FOUND', 404));
    await assert.rejects(service.remove('nope'), expectAppError('NOT_FOUND', 404));
    await assert.rejects(service.get('nope'), expectAppError('NOT_FOUND'));
  });

  it('deletes managed tasks', async () => {
    const { service } = setup();
    const { id } = await create(service);
    await service.remove(id);
    await assert.rejects(service.get(id), expectAppError('NOT_FOUND'));
    assert.ok(!(await service.list()).some((task) => task.id === id));
  });

  it('refuses to edit or delete events that TaskFlow did not create (403)', async () => {
    const { service } = setup();
    const foreign = (await service.list()).find((task) => !task.managed);
    assert.ok(foreign, 'seed contains plain events');
    assert.equal(foreign.kind, 'event');
    await assert.rejects(service.update(foreign.id, { title: 'Hacked' }), expectAppError('FORBIDDEN', 403));
    await assert.rejects(service.update(foreign.id, { status: 'done' }), expectAppError('FORBIDDEN'));
    await assert.rejects(service.remove(foreign.id), expectAppError('FORBIDDEN', 403));
    assert.equal((await service.get(foreign.id)).title, foreign.title);
  });
});

describe('taskService.list', () => {
  it('returns the seeded calendar sorted by start, with non-managed events as read-only kind "event"', async () => {
    const { service } = setup();
    const tasks = await service.list();
    assert.ok(tasks.length >= 200, 'a year of sample data');
    const starts = tasks.map((task) => new Date(task.allDay ? `${task.start}T00:00:00+01:00` : task.start).getTime());
    assert.deepEqual(starts, [...starts].sort((a, b) => a - b));
    assert.ok(tasks.filter((task) => !task.managed).length >= 5, 'repeating meetings, holidays and birthdays');
    assert.ok(tasks.some((task) => task.recurring && !task.managed), 'recurring occurrences are flagged');
    assert.ok(tasks.every((task) => !task.recurring || (!task.managed && task.kind === 'event')));
    assert.ok(tasks.filter((task) => !task.managed).every((task) => task.kind === 'event' && task.status === 'open'));
    assert.ok(tasks.some((task) => task.allDay));
    assert.ok(tasks.some((task) => task.status === 'done'));
    assert.ok(tasks.some((task) => task.kind === 'reminder'));
    assert.deepEqual([...new Set(tasks.filter((t) => t.managed).map((t) => t.priority))].sort(), ['high', 'low', 'medium']);
  });

  it('clamps the requested range to the view window (1 month back, 12 months ahead)', async () => {
    const { service, gateway } = setup();
    await gateway.insertEvent({
      summary: 'Far future', start: { dateTime: '2028-03-01T10:00:00+01:00' }, end: { dateTime: '2028-03-01T11:00:00+01:00' },
    });
    await gateway.insertEvent({
      summary: 'Long ago', start: { dateTime: '2026-09-20T10:00:00+01:00' }, end: { dateTime: '2026-09-20T11:00:00+01:00' },
    });
    const titles = (await service.list({ from: '2020-01-01T00:00:00Z', to: '2030-01-01T00:00:00Z' })).map((task) => task.title);
    assert.ok(!titles.includes('Far future'));
    assert.ok(!titles.includes('Long ago'));

    const narrow = await service.list({ from: '2026-12-01T00:00:00Z', to: '2026-12-02T00:00:00Z' });
    assert.ok(narrow.every((task) => task.start.startsWith('2026-12-01') || task.start.startsWith('2026-12-02')));
  });
});
