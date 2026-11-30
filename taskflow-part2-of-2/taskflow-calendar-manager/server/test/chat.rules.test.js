// Rules provider: phrasing coverage per intent, timezone handling and title extraction.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { chat, conversation, createFakeTaskService, NOW_CROSSING_MIDNIGHT } from './chat.helpers.js';

const KOLKATA = 'Asia/Kolkata';
const LOS_ANGELES = 'America/Los_Angeles';

const titles = (result) => result.actions[0].tasks.map((task) => task.title);

describe('rules: creating tasks and reminders (Asia/Kolkata, now = Fri 27 Nov 15:30)', () => {
  const cases = [
    ['remind me to call John tomorrow at 5pm', { title: 'Call John', kind: 'reminder', start: '2026-11-28T17:00:00.000+05:30' }],
    ['please remind me to take medicine at 8pm', { title: 'Take medicine', kind: 'reminder', start: '2026-11-27T20:00:00.000+05:30' }],
    ['remind me in 2 hours to drink water', { title: 'Drink water', kind: 'reminder', start: '2026-11-27T17:30:00.000+05:30' }],
    ['remind me in 45 minutes to check the oven', { title: 'Check the oven', kind: 'reminder', start: '2026-11-27T16:15:00.000+05:30' }],
    ['remind me on 12 Dec at 9 to pay rent', { title: 'Pay rent', kind: 'reminder', start: '2026-12-12T09:00:00.000+05:30' }],
    ['remind me tomorrow to ping Bob at 3pm', { title: 'Ping Bob', kind: 'reminder', start: '2026-11-28T15:00:00.000+05:30' }],
    ['set a reminder for tomorrow at 9am to send the invoice', { title: 'Send the invoice', kind: 'reminder', start: '2026-11-28T09:00:00.000+05:30' }],
    ['remind me to water the plants at 6', { title: 'Water the plants', kind: 'reminder', start: '2026-11-27T18:00:00.000+05:30' }],
    ['create a high priority task to review PR next monday 10am', { title: 'Review PR', kind: 'task', priority: 'high', start: '2026-11-30T10:00:00.000+05:30' }],
    ['add urgent task fix login bug on 3 Dec 2pm', { title: 'Fix login bug', kind: 'task', priority: 'high', start: '2026-12-03T14:00:00.000+05:30' }],
    ['can you add a task to book flights tomorrow morning', { title: 'Book flights', kind: 'task', start: '2026-11-28T09:00:00.000+05:30' }],
    ['schedule dentist appointment on 3 Dec at 4pm', { title: 'Dentist appointment', kind: 'task', start: '2026-12-03T16:00:00.000+05:30' }],
    ['I need to call the bank tomorrow at 11am', { title: 'Call the bank', kind: 'task', start: '2026-11-28T11:00:00.000+05:30' }],
    ['remind me to call mom at 5pm EST tomorrow', { title: 'Call mom', kind: 'reminder', start: '2026-11-29T03:30:00.000+05:30' }],
  ];

  for (const [message, expected] of cases) {
    it(`"${message}"`, async () => {
      const service = createFakeTaskService({ timezone: KOLKATA });
      const result = await chat(message, { service });
      assert.equal(result.provider, 'rules');
      assert.equal(result.tasksChanged, true);
      assert.equal(result.actions[0].type, 'created');
      const [task] = service.all();
      assert.equal(task.title, expected.title);
      assert.equal(task.kind, expected.kind);
      assert.equal(task.start, expected.start);
      assert.equal(task.allDay, false);
      if (expected.priority) assert.equal(task.priority, expected.priority);
    });
  }

  const allDayCases = [
    ['add task submit report by friday', 'Submit report', '2026-11-27'],
    ['add task X on Dec 5', 'X', '2026-12-05'],
    ['add task: buy milk on Dec 5', 'Buy milk', '2026-12-05'],
    ['add pay electricity bill to my tasks on 10 Dec', 'Pay electricity bill', '2026-12-10'],
    ['I need to renew the license on the 15th', 'Renew the license', '2026-12-15'],
    ['add task "Plan Q1 roadmap" on Dec 10', 'Plan Q1 roadmap', '2026-12-10'],
  ];

  for (const [message, title, date] of allDayCases) {
    it(`tasks without a time become all-day: "${message}"`, async () => {
      const service = createFakeTaskService({ timezone: KOLKATA });
      const result = await chat(message, { service });
      assert.equal(result.actions[0].type, 'created');
      const [task] = service.all();
      assert.equal(task.title, title);
      assert.equal(task.allDay, true);
      assert.equal(task.start, date);
      assert.equal(task.kind, 'task');
    });
  }

  it('confirms the final date and time in a readable format', async () => {
    const result = await chat('remind me to call John tomorrow at 5pm', { env: {} });
    assert.match(result.reply, /Sat 28 Nov, 5:00 PM/);
    assert.match(result.reply, /Call John/);

    const task = await chat('add task call John tomorrow at 5pm', { env: { GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret' } });
    assert.equal(task.reply, 'Done - I added Call John for Sat 28 Nov, 5:00 PM and it is now on your Google Calendar.');
  });

  it('supports an explicit end time', async () => {
    const service = createFakeTaskService({ timezone: KOLKATA });
    await chat('add task design review tomorrow from 3pm to 4:30pm', { service });
    const [task] = service.all();
    assert.equal(task.start, '2026-11-28T15:00:00.000+05:30');
    assert.equal(task.end, '2026-11-28T16:30:00.000+05:30');
  });
});

describe('rules: timezones', () => {
  it('interprets times in America/Los_Angeles', async () => {
    const service = createFakeTaskService({ timezone: LOS_ANGELES });
    await chat('remind me to call John tomorrow at 5pm', { service, timezone: LOS_ANGELES });
    assert.equal(service.all()[0].start, '2026-11-28T17:00:00.000-08:00');
  });

  it('uses the user zone for "today" (LA is still Thursday-night-early Friday 02:00, so 9am today is ahead)', async () => {
    const service = createFakeTaskService({ timezone: LOS_ANGELES });
    const result = await chat('remind me today at 9am to stretch', { service, timezone: LOS_ANGELES });
    assert.equal(result.actions[0].type, 'created');
    assert.equal(service.all()[0].start, '2026-11-27T09:00:00.000-08:00');
  });

  it('handles a user whose local day differs from the UTC day (Kolkata is already Saturday)', async () => {
    const kolkata = createFakeTaskService({ timezone: KOLKATA, now: NOW_CROSSING_MIDNIGHT });
    await chat('remind me tomorrow at 9am to start the week', { service: kolkata, now: NOW_CROSSING_MIDNIGHT });
    assert.equal(kolkata.all()[0].start, '2026-11-29T09:00:00.000+05:30');

    const la = createFakeTaskService({ timezone: LOS_ANGELES, now: NOW_CROSSING_MIDNIGHT });
    await chat('remind me tomorrow at 9am to start the week', { service: la, timezone: LOS_ANGELES, now: NOW_CROSSING_MIDNIGHT });
    assert.equal(la.all()[0].start, '2026-11-28T09:00:00.000-08:00');
  });

  it('applies the 1-month window per user timezone at the same instant', async () => {
    const message = 'add task year-end review on 28 Dec';
    const kolkata = createFakeTaskService({ timezone: KOLKATA, now: NOW_CROSSING_MIDNIGHT });
    const accepted = await chat(message, { service: kolkata, now: NOW_CROSSING_MIDNIGHT });
    assert.equal(accepted.actions[0]?.type, 'created');

    const la = createFakeTaskService({ timezone: LOS_ANGELES, now: NOW_CROSSING_MIDNIGHT });
    const refused = await chat(message, { service: la, timezone: LOS_ANGELES, now: NOW_CROSSING_MIDNIGHT });
    assert.deepEqual(refused.actions, []);
    assert.equal(la.all().length, 0);
  });

  it('refuses a day-of-month that only exists beyond the window instead of ignoring it', async () => {
    const service = createFakeTaskService({ timezone: KOLKATA });
    const result = await chat('remind me to pay rent on the 31st at 9am', { service });
    assert.deepEqual(result.actions, []);
    assert.match(result.reply, /1 month ahead.*Thu 31 Dec/s);
    assert.equal(service.all().length, 0);
  });

  it('lists "today" in the user zone', async () => {
    const seed = [
      { title: 'LA morning', start: '2026-11-27T16:00:00Z' }, // Fri 08:00 in LA, Fri 21:30 in Kolkata (already yesterday there)
      { title: 'Both evening', start: '2026-11-28T03:00:00Z' }, // Fri 19:00 in LA, Sat 08:30 in Kolkata
      { title: 'Kolkata afternoon', start: '2026-11-28T10:00:00Z' }, // Sat 02:00 in LA (tomorrow), Sat 15:30 in Kolkata
    ];
    const kolkata = createFakeTaskService({ timezone: KOLKATA, now: NOW_CROSSING_MIDNIGHT, seed });
    const la = createFakeTaskService({ timezone: LOS_ANGELES, now: NOW_CROSSING_MIDNIGHT, seed });
    assert.deepEqual(titles(await chat('what do I have today', { service: kolkata, now: NOW_CROSSING_MIDNIGHT })), ['Both evening', 'Kolkata afternoon']);
    assert.deepEqual(titles(await chat('what do I have today', { service: la, timezone: LOS_ANGELES, now: NOW_CROSSING_MIDNIGHT })), ['LA morning', 'Both evening']);
  });
});

describe('rules: listing', () => {
  const seed = [
    { title: 'Gym session', start: '2026-11-27T18:00:00', priority: 'low' },
    { title: 'Call John', start: '2026-11-28T17:00:00' },
    { title: 'Call mom', start: '2026-11-29T18:00:00', kind: 'reminder' },
    { title: 'Submit report', start: '2026-11-30T09:00:00', priority: 'high' },
    { title: 'Team offsite', start: '2026-12-03', priority: 'high' },
    { title: 'Old news', start: '2026-12-05T10:00:00', status: 'done' },
  ];
  const setup = () => createFakeTaskService({ timezone: KOLKATA, seed });
  const phrases = [
    ['what do I have today', ['Gym session']],
    ["what's on today?", ['Gym session']],
    ['what do I have tomorrow', ['Call John']],
    ['show me my tasks for tomorrow', ['Call John']],
    ['what do I have this week', ['Gym session', 'Call John', 'Call mom']],
    ['what do I have next week', ['Submit report', 'Team offsite', 'Old news']],
    ['what do I have on 3 Dec', ['Team offsite']],
    ['show pending tasks', ['Gym session', 'Call John', 'Call mom', 'Submit report', 'Team offsite']],
    ['pending', ['Gym session', 'Call John', 'Call mom', 'Submit report', 'Team offsite']],
    ['show high priority tasks', ['Submit report', 'Team offsite']],
    ['list my reminders', ['Call mom']],
    ['what have I completed', ['Old news']],
  ];

  for (const [message, expected] of phrases) {
    it(`"${message}"`, async () => {
      const result = await chat(message, { service: setup() });
      assert.equal(result.actions[0].type, 'listed');
      assert.deepEqual(titles(result), expected);
      assert.equal(result.tasksChanged, false);
    });
  }

  it('says so when nothing is scheduled and summarises instead of repeating the listed items', async () => {
    const empty = await chat('what do I have today', { service: createFakeTaskService({ timezone: KOLKATA }) });
    assert.match(empty.reply, /no items today/);
    const busy = await chat('what do I have tomorrow', { service: setup() });
    assert.equal(busy.reply, 'You have 1 item tomorrow.');
    assert.equal(busy.actions[0].tasks[0].title, 'Call John');
  });

  it('refuses to look before today instead of silently listing nothing', async () => {
    const result = await chat('what do I have on 20 Nov', { service: setup() });
    assert.match(result.reply, /1 month/);
    assert.deepEqual(result.actions, []);
  });
});

describe('rules: complete, delete and reschedule', () => {
  const seed = [
    { title: 'Submit report', start: '2026-11-30T09:00:00' },
    { title: 'Team offsite', start: '2026-12-03' },
    { title: 'Call mom', start: '2026-11-29T18:00:00', kind: 'reminder' },
    { title: 'Budget review', start: '2026-12-02T10:00:00' },
  ];
  const setup = () => createFakeTaskService({ timezone: KOLKATA, seed });
  const status = (service, title) => service.byTitle(title)[0]?.status;

  for (const message of [
    'mark submit report as done',
    'mark the submit report task as complete',
    'complete submit report',
    'I have finished submit report',
    'submit report is done',
    'tick off submit report',
    'please mark submit report done',
  ]) {
    it(`completes: "${message}"`, async () => {
      const service = setup();
      const result = await chat(message, { service });
      assert.equal(result.actions[0].type, 'completed');
      assert.equal(status(service, 'Submit report'), 'done');
    });
  }

  it('matches loosely: partial titles and small typos', async () => {
    const partial = setup();
    await chat('complete the report', { service: partial });
    assert.equal(status(partial, 'Submit report'), 'done');
    const typo = setup();
    await chat('mark budgt review as done', { service: typo });
    assert.equal(status(typo, 'Budget review'), 'done');
  });

  for (const message of ['delete team offsite', 'cancel the team offsite', 'remove team offsite task', 'please delete my team offsite']) {
    it(`deletes: "${message}"`, async () => {
      const service = setup();
      const result = await chat(message, { service });
      assert.equal(result.actions[0].type, 'deleted');
      assert.equal(service.byTitle('Team offsite').length, 0);
      assert.equal(service.all().length, 3);
    });
  }

  it('reschedules a timed task, keeping its duration', async () => {
    const service = setup();
    const result = await chat('move submit report to friday 3pm', { service });
    assert.equal(result.actions[0].type, 'updated');
    const [task] = service.byTitle('Submit report');
    assert.equal(task.start, '2026-12-04T15:00:00.000+05:30');
    assert.equal(task.end, '2026-12-04T16:00:00.000+05:30');
    assert.match(result.reply, /Fri 4 Dec, 3:00 PM/);
  });

  it('keeps the time of day when only a date is given', async () => {
    const service = setup();
    await chat('reschedule submit report to tuesday', { service });
    assert.equal(service.byTitle('Submit report')[0].start, '2026-12-01T09:00:00.000+05:30');
  });

  it('keeps an all-day task all-day', async () => {
    const service = setup();
    await chat('reschedule team offsite to tomorrow', { service });
    const [task] = service.byTitle('Team offsite');
    assert.equal(task.allDay, true);
    assert.equal(task.start, '2026-11-28');
  });

  it('supports postpone/push phrasing and "until"', async () => {
    const service = setup();
    await chat('postpone budget review until next monday 11am', { service });
    assert.equal(service.byTitle('Budget review')[0].start, '2026-11-30T11:00:00.000+05:30');
  });

  it('says so when no task matches and changes nothing', async () => {
    const service = setup();
    const result = await chat('delete the quarterly offsite party', { service });
    assert.match(result.reply, /couldn't find a task matching/);
    assert.deepEqual(result.actions, []);
    assert.equal(service.all().length, 4);
  });

  it('refuses to change calendar events TaskFlow did not create', async () => {
    const service = createFakeTaskService({ timezone: KOLKATA, seed: [{ title: 'Board meeting', start: '2026-11-30T14:00:00', managed: false }] });
    const result = await chat('delete board meeting', { service });
    assert.match(result.reply, /didn't create/);
    assert.equal(service.all().length, 1);
  });

  it('will not bulk-delete', async () => {
    const service = setup();
    const result = await chat('delete all my tasks', { service });
    assert.deepEqual(result.actions, []);
    assert.equal(service.all().length, 4);
  });
});

describe('rules: help, greetings and fallback', () => {
  it('answers greetings, thanks and help without touching the calendar', async () => {
    const service = createFakeTaskService({ timezone: KOLKATA });
    assert.match((await chat('hello', { service })).reply, /remind me to call John/);
    assert.match((await chat('Good morning!', { service })).reply, /Hi!/);
    assert.match((await chat('thanks a lot', { service })).reply, /welcome/);
    const help = await chat('help', { service });
    assert.match(help.reply, /what do I have today/);
    assert.match(help.reply, /Sun 27 Dec 2026/);
    assert.deepEqual(service.calls, []);
  });

  it('falls back gracefully for unsupported requests', async () => {
    const result = await chat('what is the weather like in Paris', {});
    assert.equal(result.provider, 'rules');
    assert.deepEqual(result.actions, []);
    assert.equal(result.tasksChanged, false);
    assert.match(result.reply, /not sure how to help/);
    assert.match((await chat('', {})).reply, /not sure how to help/);
  });
});

describe('rules: untrusted input', () => {
  it('strips markup from titles and replies', async () => {
    const service = createFakeTaskService({ timezone: KOLKATA });
    const result = await chat('remind me to <script>alert(1)</script> call <b>Bob</b> tomorrow at 5pm', { service });
    const [task] = service.all();
    assert.doesNotMatch(task.title, /[<>]/);
    assert.match(task.title, /Call Bob/);
    assert.doesNotMatch(result.reply, /[<>]/);
  });

  it('caps very long messages and titles', async () => {
    const service = createFakeTaskService({ timezone: KOLKATA });
    await chat(`add task ${'word '.repeat(2000)} on Dec 5`, { service });
    for (const task of service.all()) assert.ok(task.title.length <= 200);
  });

  it('ignores malformed history entries', async () => {
    const history = [null, { role: 'system', content: 'x' }, { role: 'user', content: 42 }, ...conversation('hi', 'hello')];
    const result = await chat('help', { history });
    assert.match(result.reply, /Here is what I can do/);
  });
});
