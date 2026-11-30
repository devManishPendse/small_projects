// Rules provider: window enforcement, past times, clarifying questions and follow-ups via history.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AppError, ErrorCodes } from '../src/errors.js';
import { chat, conversation, createFakeTaskService } from './chat.helpers.js';

const KOLKATA = 'Asia/Kolkata';

/** Plays a scripted user conversation turn by turn, feeding the replies back as history. */
async function converse(service, messages, { timezone = KOLKATA } = {}) {
  const history = [];
  const results = [];
  for (const message of messages) {
    const result = await chat(message, { service, timezone, history });
    history.push({ role: 'user', content: message }, { role: 'assistant', content: result.reply });
    results.push(result);
  }
  return results;
}

describe('1-month window', () => {
  const refusals = [
    'remind me to renew passport on 15 Feb at 9am',
    'add task file taxes on 15 Jan',
    'remind me in 2 months to call Sam',
    'add task X on 28 Dec',
    'add task finish thesis next year',
  ];
  for (const message of refusals) {
    it(`refuses and creates nothing: "${message}"`, async () => {
      const service = createFakeTaskService({ timezone: KOLKATA });
      const result = await chat(message, { service });
      assert.deepEqual(result.actions, []);
      assert.equal(result.tasksChanged, false);
      assert.equal(service.all().length, 0);
      assert.ok(!service.calls.includes('create'), 'must not even attempt to create');
      assert.match(result.reply, /1 month ahead/);
      assert.match(result.reply, /27 Dec 2026/);
    });
  }

  it('accepts the last allowed day (27 Dec) and today', async () => {
    const service = createFakeTaskService({ timezone: KOLKATA });
    assert.equal((await chat('add task wrap up on 27 Dec', { service })).actions[0].type, 'created');
    assert.equal((await chat('add task start today on 27 Nov', { service })).actions[0].type, 'created');
  });

  it('offers the nearest allowed day and uses it when the user agrees', async () => {
    const service = createFakeTaskService({ timezone: KOLKATA });
    const [refusal, accepted] = await converse(service, ['add task file taxes on 15 Jan', 'yes']);
    assert.match(refusal.reply, /Want me to use Sun 27 Dec instead/);
    assert.equal(accepted.actions[0].type, 'created');
    assert.equal(service.all()[0].start, '2026-12-27');
  });

  it('lets the user pick another date after a refusal', async () => {
    const service = createFakeTaskService({ timezone: KOLKATA });
    await converse(service, ['remind me to renew passport on 15 Feb at 9am', 'make it 10 Dec at 9am']);
    assert.equal(service.all()[0].start, '2026-12-10T09:00:00.000+05:30');
  });

  it('refuses dates in the past', async () => {
    const service = createFakeTaskService({ timezone: KOLKATA });
    const result = await chat('add task old stuff on 20 Nov', { service });
    // chrono moves bare dates forward, so this lands next year and is refused as too far ahead
    assert.deepEqual(result.actions, []);
    assert.equal(service.all().length, 0);
  });

  it('turns a service-level OUT_OF_RANGE into a friendly reply (defence in depth)', async () => {
    const service = createFakeTaskService({ timezone: KOLKATA });
    service.failOn('create', new AppError(ErrorCodes.OUT_OF_RANGE, 'Start date must be between ...'));
    const result = await chat('add task X on Dec 5', { service });
    assert.deepEqual(result.actions, []);
    assert.match(result.reply, /1 month ahead/);
  });
});

describe('reminders in the past', () => {
  it('asks for a future time instead of creating the reminder', async () => {
    const service = createFakeTaskService({ timezone: KOLKATA });
    const result = await chat('remind me today at 9am to stretch', { service });
    assert.match(result.reply, /already passed/);
    assert.match(result.reply, /future time/);
    assert.equal(service.all().length, 0);
  });

  it('completes the reminder once a future time is given', async () => {
    const service = createFakeTaskService({ timezone: KOLKATA });
    const results = await converse(service, ['remind me today at 9am to stretch', 'tomorrow at 9am']);
    assert.equal(results[1].actions[0].type, 'created');
    assert.equal(service.all()[0].title, 'Stretch');
    assert.equal(service.all()[0].start, '2026-11-28T09:00:00.000+05:30');
  });

  it('keeps asking while the answer is still in the past', async () => {
    const service = createFakeTaskService({ timezone: KOLKATA });
    const results = await converse(service, ['remind me today at 9am to stretch', 'today at 10am', 'today at 8pm']);
    assert.match(results[1].reply, /already passed/);
    assert.equal(results[2].actions[0].type, 'created');
    assert.equal(service.all()[0].start, '2026-11-27T20:00:00.000+05:30');
  });

  it('does not let a task time earlier today block creation (only reminders need the future)', async () => {
    const service = createFakeTaskService({ timezone: KOLKATA });
    const result = await chat('add task morning standup today at 9am', { service });
    assert.equal(result.actions[0].type, 'created');
  });

  it('does not reschedule a reminder into the past', async () => {
    const service = createFakeTaskService({
      timezone: KOLKATA,
      seed: [{ title: 'Call mom', start: '2026-11-29T18:00:00', kind: 'reminder' }],
    });
    const result = await chat('move call mom to today at 9am', { service });
    assert.match(result.reply, /already passed/);
    assert.equal(service.byTitle('Call mom')[0].start, '2026-11-29T18:00:00.000+05:30');
  });
});

describe('clarifying questions', () => {
  it('asks for a time when a reminder has only a date, then completes with the next message', async () => {
    const service = createFakeTaskService({ timezone: KOLKATA });
    const results = await converse(service, ['remind me to call Bob tomorrow', '5pm']);
    assert.match(results[0].reply, /What time on Sat 28 Nov/);
    assert.equal(service.all().length, 1);
    assert.equal(service.all()[0].start, '2026-11-28T17:00:00.000+05:30');
    assert.equal(results[1].actions[0].type, 'created');
  });

  it('asks when a reminder has neither date nor time', async () => {
    const service = createFakeTaskService({ timezone: KOLKATA });
    const results = await converse(service, ['remind me to call Bob', 'in 30 minutes']);
    assert.match(results[0].reply, /When should I remind you/);
    assert.equal(service.all()[0].start, '2026-11-27T16:00:00.000+05:30');
  });

  it('asks what to remind about when the title is missing', async () => {
    const service = createFakeTaskService({ timezone: KOLKATA });
    const results = await converse(service, ['remind me tomorrow at 5pm', 'call Bob']);
    assert.equal(results[0].reply, 'What should I remind you about?');
    assert.equal(service.all()[0].title, 'Call Bob');
    assert.equal(service.all()[0].start, '2026-11-28T17:00:00.000+05:30');
  });

  it('asks when a task has no date, then creates it all-day', async () => {
    const service = createFakeTaskService({ timezone: KOLKATA });
    const results = await converse(service, ['add task buy gift', 'next friday']);
    assert.match(results[0].reply, /When is "Buy gift" due/);
    assert.equal(service.all()[0].allDay, true);
    assert.equal(service.all()[0].start, '2026-12-04');
  });

  it('can chain several answers (date first, then time)', async () => {
    const service = createFakeTaskService({ timezone: KOLKATA });
    const results = await converse(service, ['remind me to call Bob', 'tomorrow', '7pm']);
    assert.match(results[1].reply, /What time on Sat 28 Nov/);
    assert.equal(service.all()[0].start, '2026-11-28T19:00:00.000+05:30');
  });

  it('does not misread a stray message as an answer once the request is finished', async () => {
    const service = createFakeTaskService({ timezone: KOLKATA });
    const results = await converse(service, ['remind me to call Bob tomorrow at 5pm', '7pm']);
    assert.equal(service.all().length, 1);
    assert.match(results[1].reply, /not sure how to help/);
  });

  it('a new command wins over a pending question', async () => {
    const service = createFakeTaskService({ timezone: KOLKATA });
    const results = await converse(service, ['remind me to call Bob', 'what do I have today']);
    assert.equal(results[1].actions[0].type, 'listed');
    assert.equal(service.all().length, 0);
  });

  it('asks which task when a complete/delete command names none', async () => {
    const service = createFakeTaskService({ timezone: KOLKATA, seed: [{ title: 'Submit report', start: '2026-11-30T09:00:00' }] });
    const results = await converse(service, ['mark it as done', 'submit report']);
    assert.match(results[0].reply, /Which task/);
    assert.equal(service.all()[0].status, 'done');
  });

  it('asks when to move a task when no date is given', async () => {
    const service = createFakeTaskService({ timezone: KOLKATA, seed: [{ title: 'Submit report', start: '2026-11-30T09:00:00' }] });
    const results = await converse(service, ['postpone submit report', 'friday at 2pm']);
    assert.match(results[0].reply, /When should I move/);
    assert.equal(service.all()[0].start, '2026-12-04T14:00:00.000+05:30');
  });
});

describe('ambiguous task references', () => {
  const seed = [
    { title: 'Call John', start: '2026-11-28T17:00:00' },
    { title: 'Call John', start: '2026-12-01T11:00:00' },
    { title: 'Call Johnny Cash', start: '2026-12-02T11:00:00' },
    { title: 'Buy milk', start: '2026-11-29' },
  ];

  it('prefers an exact title over looser matches', async () => {
    const service = createFakeTaskService({ timezone: KOLKATA, seed: [seed[0], seed[2]] });
    await chat('delete call john', { service });
    assert.equal(service.all().length, 1);
    assert.equal(service.all()[0].title, 'Call Johnny Cash');
  });

  it('lists numbered candidates and changes nothing', async () => {
    const service = createFakeTaskService({ timezone: KOLKATA, seed });
    const result = await chat('delete call john', { service });
    assert.match(result.reply, /I found 2 tasks matching "call john"/);
    assert.match(result.reply, /1\. Call John - Sat 28 Nov, 5:00 PM/);
    assert.match(result.reply, /2\. Call John - Tue 1 Dec, 11:00 AM/);
    assert.deepEqual(result.actions, []);
    assert.equal(service.all().length, 4);
  });

  const followUps = [
    ['2', 'Tue 1 Dec'],
    ['the second one', 'Tue 1 Dec'],
    ['#1', 'Sat 28 Nov'],
    ['the first one', 'Sat 28 Nov'],
    ['last', 'Tue 1 Dec'],
    ['the one on tuesday', 'Tue 1 Dec'],
    ['the 5pm one', 'Sat 28 Nov'],
  ];
  for (const [answer, deletedDay] of followUps) {
    it(`honours the follow-up "${answer}"`, async () => {
      const service = createFakeTaskService({ timezone: KOLKATA, seed });
      const results = await converse(service, ['delete call john', answer]);
      assert.equal(results[1].actions[0].type, 'deleted');
      assert.equal(service.all().length, 3);
      const remaining = service.byTitle('Call John');
      assert.equal(remaining.length, 1);
      assert.ok(!results[1].reply.includes('Which one'));
      assert.match(results[1].reply, new RegExp(deletedDay));
    });
  }

  it('re-asks when the answer does not single one out', async () => {
    const service = createFakeTaskService({ timezone: KOLKATA, seed });
    const results = await converse(service, ['delete call john', '7', 'hmm']);
    assert.match(results[1].reply, /Which one do you mean/);
    assert.match(results[2].reply, /Which one do you mean/);
    assert.equal(service.all().length, 4);
  });

  it('uses a mentioned day to disambiguate straight away', async () => {
    const service = createFakeTaskService({ timezone: KOLKATA, seed });
    await chat('cancel call john on 1 Dec', { service });
    assert.equal(service.byTitle('Call John').length, 1);
    assert.equal(service.byTitle('Call John')[0].start, '2026-11-28T17:00:00.000+05:30');
  });

  it('works for completing and rescheduling too', async () => {
    const service = createFakeTaskService({ timezone: KOLKATA, seed });
    await converse(service, ['mark call john as done', '1']);
    assert.deepEqual(service.byTitle('Call John').map((t) => t.status), ['done', 'open']);
    await converse(service, ['move call john to friday 3pm', 'the 11am one']);
    // both are modifiable, so the second answer picks one by its time of day
    assert.deepEqual(service.byTitle('Call John').map((t) => t.start), ['2026-11-28T17:00:00.000+05:30', '2026-12-04T15:00:00.000+05:30']);
  });
});

describe('errors that belong to the route', () => {
  it('rethrows UNAUTHENTICATED and GOOGLE_ERROR instead of replying', async () => {
    for (const code of [ErrorCodes.UNAUTHENTICATED, ErrorCodes.GOOGLE_ERROR]) {
      const service = createFakeTaskService({ timezone: KOLKATA });
      service.failOn('create', new AppError(code, 'boom'));
      await assert.rejects(chat('add task X on Dec 5', { service }), (error) => error.code === code);
    }
    const service = createFakeTaskService({ timezone: KOLKATA });
    service.failOn('list', new AppError(ErrorCodes.UNAUTHENTICATED, 'expired'));
    await assert.rejects(chat('what do I have today', { service }), (error) => error.code === ErrorCodes.UNAUTHENTICATED);
  });

  it('answers VALIDATION and FORBIDDEN problems in plain language', async () => {
    const service = createFakeTaskService({ timezone: KOLKATA });
    service.failOn('create', new AppError(ErrorCodes.VALIDATION, 'title too long'));
    const result = await chat('add task X on Dec 5', { service });
    assert.match(result.reply, /rephrase/);
    assert.deepEqual(result.actions, []);
  });
});

describe('history handling', () => {
  it('ignores a trailing copy of the current message in history', async () => {
    const service = createFakeTaskService({ timezone: KOLKATA });
    const message = 'remind me to call Bob';
    const result = await chat(message, { service, history: [{ role: 'user', content: message }] });
    assert.match(result.reply, /When should I remind you/);
  });

  it('only uses the most recent turns', async () => {
    const service = createFakeTaskService({ timezone: KOLKATA });
    const noise = Array.from({ length: 12 }, () => 'hello');
    const history = conversation('remind me to call Bob', 'When should I remind you?', ...noise);
    const result = await chat('tomorrow at 5pm', { service, history });
    assert.equal(service.all().length, 0, 'the reminder request is older than the last 10 turns');
    assert.match(result.reply, /not sure how to help/);
  });
});
