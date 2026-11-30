// Executor replies for window and range problems, against the real TaskService + mock calendar.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createExecutor } from '../src/chat/executor.js';
import { createTestService, NOW } from './helpers.js';

const TZ = 'UTC'; // window: 27 Nov 2026 .. 27 Dec 2026

function setup() {
  const { service, gateway } = createTestService({ timezone: TZ });
  let listCalls = 0;
  const tasks = { ...service, list: (range) => { listCalls += 1; return service.list(range); } };
  return { service, executor: createExecutor({ tasks, timezone: TZ, now: NOW }), listCalls: () => listCalls, gateway };
}

describe('executor: out-of-range replies name the date that is actually the problem', () => {
  it('offers the nearest allowed day when the start is outside the window', async () => {
    const { executor } = setup();
    const result = await executor.create({ title: 'Offsite', start: '2027-01-15T10:00' });
    assert.equal(result.ok, false);
    assert.match(result.reply, /Fri 15 Jan 2027 is outside that range/);
    assert.equal(result.alternative.toISODate(), '2026-12-27');
  });

  it('blames the end, without offering a new start, when only the end is beyond the window', async () => {
    const { executor, service } = setup();
    const result = await executor.create({ title: 'Offsite', start: '2026-12-27T22:00', end: '2026-12-28T02:00' });
    assert.equal(result.ok, false);
    assert.equal(result.outOfRange, true);
    assert.equal(result.alternative, undefined);
    assert.match(result.reply, /run past Sun 27 Dec 2026/);
    assert.doesNotMatch(result.reply, /is outside that range|instead/);
    assert.ok(!(await service.list({})).some((task) => task.title === 'Offsite'));
  });

  it('does the same when an update stretches a multi-day task past the window', async () => {
    const { executor, service } = setup();
    const trip = await service.create({ title: 'Trip', start: '2026-11-28', end: '2026-12-02', allDay: true });
    const result = await executor.update({ ref: { id: trip.id }, start: '2026-12-25', allDay: true });
    assert.equal(result.ok, false);
    assert.equal(result.alternative, undefined);
    assert.match(result.reply, /run past/);
  });
});

describe('executor: moving a task late on the last allowed day', () => {
  it('caps the kept duration at the end of the window instead of refusing', async () => {
    const { executor, service } = setup();
    const task = await service.create({ title: 'Sprint demo', start: '2026-11-28T10:00', end: '2026-11-28T11:00' });
    const result = await executor.update({ ref: { id: task.id }, start: '2026-12-27T23:00' });
    assert.equal(result.ok, true, result.reply);
    const moved = await service.get(task.id);
    assert.ok(moved.start.startsWith('2026-12-27T23:00'));
  });
});

describe('executor: listing', () => {
  it('replies without asking the calendar when the range is inverted', async () => {
    const { executor, listCalls } = setup();
    const result = await executor.list({ from: '2026-12-10', to: '2026-12-01' });
    assert.equal(result.ok, false);
    assert.match(result.reply, /ends before it starts/);
    assert.equal(listCalls(), 0);
  });
});
