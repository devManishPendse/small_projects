import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MAX_MOCK_EVENTS, createMockGateway, createMockStore } from '../src/calendar/mockGateway.js';
import { NOW, clock, expectAppError } from './helpers.js';

const gateway = () => createMockGateway(createMockStore({ timezone: 'UTC', now: clock() }));
const emptyGateway = () => createMockGateway(createMockStore({ timezone: 'UTC', now: clock(), events: [] }));
const resource = (extra = {}) => ({
  summary: 'Sync', start: { dateTime: '2026-12-01T09:00:00Z' }, end: { dateTime: '2026-12-01T10:00:00Z' }, ...extra,
});

describe('mock calendar gateway', () => {
  it('generates Google-like ids and metadata on insert', async () => {
    const event = await gateway().insertEvent(resource({ colorId: '5', extendedProperties: { private: { a: '1' } } }));
    assert.match(event.id, /^[0-9a-v]{26}$/);
    assert.equal(event.htmlLink, undefined, 'demo events have no link into the real Google Calendar');
    assert.equal(event.status, 'confirmed');
    assert.equal(event.created, NOW.toISOString());
    assert.equal(event.colorId, '5');
  });

  it('applies merge-patch semantics: nested objects merge, null deletes, arrays replace', async () => {
    const g = gateway();
    const { id } = await g.insertEvent(resource({
      colorId: '5', description: 'x',
      extendedProperties: { private: { taskflow: '1', status: 'open' } },
      reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 5 }, { method: 'popup', minutes: 9 }] },
    }));
    const patched = await g.patchEvent(id, {
      colorId: null, description: null,
      extendedProperties: { private: { status: 'done' } },
      reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 1 }] },
    });
    assert.equal(patched.colorId, undefined);
    assert.equal(patched.description, undefined);
    assert.deepEqual(patched.extendedProperties.private, { taskflow: '1', status: 'done' });
    assert.deepEqual(patched.reminders.overrides, [{ method: 'popup', minutes: 1 }]);
    assert.equal(patched.id, id);
  });

  it('lists overlapping events in start order and returns copies', async () => {
    const g = emptyGateway();
    const a = await g.insertEvent(resource({ summary: 'late', start: { dateTime: '2030-01-01T12:00:00Z' }, end: { dateTime: '2030-01-01T13:00:00Z' } }));
    await g.insertEvent(resource({ summary: 'early', start: { dateTime: '2030-01-01T08:00:00Z' }, end: { dateTime: '2030-01-01T09:00:00Z' } }));
    await g.insertEvent(resource({ summary: 'all-day', start: { date: '2030-01-01' }, end: { date: '2030-01-02' } }));
    const events = await g.listEvents({ timeMin: '2030-01-01T00:00:00Z', timeMax: '2030-01-02T00:00:00Z' });
    assert.deepEqual(events.map((e) => e.summary), ['all-day', 'early', 'late']);
    events[2].summary = 'mutated';
    assert.equal((await g.getEvent(a.id)).summary, 'late');
    assert.equal((await g.listEvents({ timeMin: '2030-01-02T00:00:00Z', timeMax: '2030-01-03T00:00:00Z' })).length, 0);
  });

  it('throws NOT_FOUND for unknown or deleted events', async () => {
    const g = gateway();
    const { id } = await g.insertEvent(resource());
    await g.deleteEvent(id);
    await assert.rejects(g.getEvent(id), expectAppError('NOT_FOUND'));
    await assert.rejects(g.patchEvent(id, { summary: 'x' }), expectAppError('NOT_FOUND'));
    await assert.rejects(g.deleteEvent(id), expectAppError('NOT_FOUND'));
  });

  it('keeps each store isolated', async () => {
    const one = gateway();
    const two = gateway();
    await one.insertEvent(resource({ summary: 'only in one' }));
    const range = { timeMin: '2026-12-01T00:00:00Z', timeMax: '2026-12-02T00:00:00Z' };
    assert.equal((await one.listEvents(range)).length, (await two.listEvents(range)).length + 1);
  });

  it('bounds the store, and listing never hides stored events', async () => {
    const g = emptyGateway();
    const range = { timeMin: '2026-12-01T00:00:00Z', timeMax: '2026-12-02T00:00:00Z' };
    const before = (await g.listEvents(range)).length;
    const room = MAX_MOCK_EVENTS - (await g.listEvents({ timeMin: '2000-01-01T00:00:00Z', timeMax: '2100-01-01T00:00:00Z' })).length;
    for (let i = 0; i < room; i += 1) await g.insertEvent(resource());
    assert.equal((await g.listEvents(range)).length, before + room);
    await assert.rejects(g.insertEvent(resource()), expectAppError('VALIDATION'));
  });
});
