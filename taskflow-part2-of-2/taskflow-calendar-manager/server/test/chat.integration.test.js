// The chat module against the real TaskService + mock calendar (seeded demo data), so the payloads the
// executor sends are validated by the production code path rather than only by the test fake.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { handleChat } from '../src/chat/index.js';
import { createTestService, NOW } from './helpers.js';

const TZ = 'Europe/Berlin';

async function setup() {
  const { service } = createTestService({ timezone: TZ });
  const say = (message, history = []) => handleChat({ message, history, timezone: TZ, tasks: service, now: NOW, env: {} });
  return { service, say };
}

describe('chat with the real task service', () => {
  it('creates a reminder and a timed task with the right fields', async () => {
    const { service, say } = await setup();
    const reminder = await say('remind me to call John tomorrow at 5pm');
    assert.equal(reminder.actions[0].type, 'created');
    assert.equal(reminder.actions[0].task.kind, 'reminder');
    assert.equal(reminder.actions[0].task.start, '2026-11-28T17:00:00+01:00');
    assert.equal(reminder.actions[0].task.end, '2026-11-28T17:15:00+01:00');

    const task = await say('create a high priority task to review PR next monday 10am');
    assert.equal(task.actions[0].task.priority, 'high');
    assert.equal(task.actions[0].task.start, '2026-11-30T10:00:00+01:00');

    const titles = (await service.list({})).map((t) => t.title);
    assert.ok(titles.includes('Call John') && titles.includes('Review PR'));
  });

  it('creates all-day tasks for date-only requests', async () => {
    const { say } = await setup();
    const result = await say('add task book venue on Dec 5');
    const [action] = result.actions;
    assert.deepEqual({ allDay: action.task.allDay, start: action.task.start, end: action.task.end }, { allDay: true, start: '2026-12-05', end: '2026-12-06' });
  });

  it('refuses out-of-range requests without touching the calendar', async () => {
    const { service, say } = await setup();
    const before = (await service.list({})).length;
    const result = await say('remind me to renew passport on 15 Feb at 9am');
    assert.deepEqual(result.actions, []);
    assert.match(result.reply, /1 month ahead/);
    assert.equal((await service.list({})).length, before);
  });

  it('lists seeded items for today and this week', async () => {
    const { say } = await setup();
    const today = await say('what do I have today');
    const titles = today.actions[0].tasks.map((t) => t.title);
    assert.ok(titles.includes('Send weekly status update') && titles.includes('Submit expense report'));
    const week = await say('what do I have this week');
    assert.ok(week.actions[0].tasks.length >= 3);
  });

  it('completes, reschedules (timed and all-day) and deletes seeded tasks', async () => {
    const { service, say } = await setup();

    await say('mark submit expense report as done');
    assert.equal((await service.list({})).find((t) => t.title === 'Submit expense report').status, 'done');

    const moved = await say('move prepare sprint demo slides to next friday 3pm');
    const slides = moved.actions[0].task;
    assert.equal(slides.start, '2026-12-04T15:00:00+01:00');
    assert.equal(slides.end, '2026-12-04T16:30:00+01:00', 'keeps the 90 minute duration');

    const offsite = await say('reschedule offsite planning day to tomorrow');
    assert.deepEqual({ allDay: offsite.actions[0].task.allDay, start: offsite.actions[0].task.start }, { allDay: true, start: '2026-11-28' });

    const removed = await say('delete dentist appointment');
    assert.equal(removed.actions[0].type, 'deleted');
    assert.ok(!(await service.list({})).some((t) => t.title === 'Dentist appointment'));
  });

  it('leaves events TaskFlow did not create alone', async () => {
    const { service, say } = await setup();
    const result = await say('delete company all-hands');
    assert.match(result.reply, /didn't create/);
    assert.ok((await service.list({})).some((t) => t.title === 'Company all-hands'));
  });

  it('asks which one when two seeded tasks match, then acts on the answer', async () => {
    const { service, say } = await setup();
    const first = await say('mark plan as done');
    assert.match(first.reply, /Which one do you mean/);
    const history = [{ role: 'user', content: 'mark plan as done' }, { role: 'assistant', content: first.reply }];
    const second = await say('the first one', history);
    assert.equal(second.actions[0].type, 'completed');
    const done = (await service.list({})).filter((t) => t.status === 'done').map((t) => t.title);
    assert.ok(done.includes(second.actions[0].task.title));
  });
});
