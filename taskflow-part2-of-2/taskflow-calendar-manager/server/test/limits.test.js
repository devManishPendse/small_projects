import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DateTime } from 'luxon';
import { assertWithinWindow, clampRange, describeWindow, getWindow, resolveTimezone } from '../src/limits.js';
import { expectAppError } from './helpers.js';

const at = (iso) => new Date(iso);

describe('1-month window', () => {
  it('spans start of today to end of the same day next month', () => {
    const { min, max } = getWindow('UTC', at('2026-11-27T10:00:00Z'));
    assert.equal(min.toISO(), '2026-11-27T00:00:00.000Z');
    assert.equal(max.toISODate(), '2026-12-27');
    assert.equal(max.toFormat('HH:mm:ss.SSS'), '23:59:59.999');
  });

  it('clamps month-end: Jan 31 -> Feb 28 (and Feb 29 in leap years)', () => {
    assert.equal(describeWindow('UTC', at('2026-01-31T12:00:00Z')).maxDate, '2026-02-28');
    assert.equal(describeWindow('UTC', at('2028-01-31T12:00:00Z')).maxDate, '2028-02-29');
    assert.equal(describeWindow('UTC', at('2026-12-31T12:00:00Z')).maxDate, '2027-01-31');
  });

  it('is computed in the user timezone near midnight', () => {
    const now = at('2026-11-27T23:30:00Z');
    assert.equal(describeWindow('Asia/Tokyo', now).minDate, '2026-11-28'); // already tomorrow in Tokyo
    assert.equal(describeWindow('America/Los_Angeles', now).minDate, '2026-11-27');

    const lateEvening = at('2026-11-28T00:30:00Z'); // 27 Nov 19:30 in New York
    assert.doesNotThrow(() => assertWithinWindow(at('2026-11-27T17:00:00Z'), 'America/New_York', lateEvening));
    assert.throws(() => assertWithinWindow(at('2026-11-27T17:00:00Z'), 'UTC', lateEvening), expectAppError('OUT_OF_RANGE', 422));
  });

  it('accepts the very first and last instants, rejects 1 ms outside', () => {
    const now = at('2026-11-27T10:00:00Z');
    const { min, max } = getWindow('Europe/Berlin', now);
    assert.doesNotThrow(() => assertWithinWindow(min, 'Europe/Berlin', now));
    assert.doesNotThrow(() => assertWithinWindow(max, 'Europe/Berlin', now));
    assert.throws(() => assertWithinWindow(max.plus({ milliseconds: 1 }), 'Europe/Berlin', now), expectAppError('OUT_OF_RANGE'));
    assert.throws(() => assertWithinWindow(min.minus({ milliseconds: 1 }), 'Europe/Berlin', now), expectAppError('OUT_OF_RANGE'));
  });

  it('rejects yesterday and accepts today even if the time has passed', () => {
    const now = at('2026-11-27T10:00:00Z');
    assert.throws(() => assertWithinWindow('2026-11-26T12:00:00Z', 'UTC', now), expectAppError('OUT_OF_RANGE'));
    assert.doesNotThrow(() => assertWithinWindow('2026-11-27T01:00:00Z', 'UTC', now));
  });

  it('reports an unparseable date as VALIDATION', () => {
    assert.throws(() => assertWithinWindow('not a date', 'UTC'), expectAppError('VALIDATION', 400));
  });

  it('clampRange never leaves the view window (1 month back, 12 months ahead)', () => {
    const now = at('2026-11-27T10:00:00Z');
    const range = clampRange('2020-01-01T00:00:00Z', '2030-01-01T00:00:00Z', 'UTC', now);
    assert.equal(range.from, '2026-10-27T00:00:00.000Z');
    assert.equal(DateTime.fromISO(range.to, { zone: 'UTC' }).toISODate(), '2027-11-27');
    const inside = clampRange('2026-12-01T00:00:00Z', '2026-12-02T00:00:00Z', 'UTC', now);
    assert.deepEqual(inside, { from: '2026-12-01T00:00:00.000Z', to: '2026-12-02T00:00:00.000Z' });
  });

  it('returns null instead of an inverted or empty range', () => {
    const now = at('2026-11-27T10:00:00Z');
    assert.equal(clampRange('2028-06-01', undefined, 'UTC', now), null); // starts after the view window
    assert.equal(clampRange(undefined, '2026-10-01', 'UTC', now), null); // ends before the view window
    assert.equal(clampRange('2026-12-10', '2026-12-01', 'UTC', now), null); // from > to
    assert.equal(clampRange('2026-11-27T10:00:00Z', '2026-11-27T00:00:00Z', 'UTC', now), null);
    assert.ok(clampRange('2027-11-27', '2027-12-31', 'UTC', now)); // touches the last day
  });

  it('reads date-only bounds as whole days in the user timezone', () => {
    const now = at('2026-11-27T10:00:00Z');
    const range = clampRange('2026-12-01', '2026-12-01', 'Asia/Kolkata', now);
    assert.deepEqual(range, { from: '2026-11-30T18:30:00.000Z', to: '2026-12-01T18:29:59.999Z' });
    const unzoned = clampRange('2026-12-01T09:00:00', '2026-12-01T17:00:00', 'Asia/Kolkata', now);
    assert.deepEqual(unzoned, { from: '2026-12-01T03:30:00.000Z', to: '2026-12-01T11:30:00.000Z' });
  });
});

describe('resolveTimezone', () => {
  it('accepts IANA ids only; anything else becomes UTC, and a missing zone uses the fallback', () => {
    assert.equal(resolveTimezone('Europe/Berlin', 'UTC'), 'Europe/Berlin');
    assert.equal(resolveTimezone(' Asia/Kolkata ', 'UTC'), 'Asia/Kolkata');
    for (const bogus of ['UTC+3', 'system', 'local', 'Mars/Base', '+05:30']) {
      assert.equal(resolveTimezone(bogus, 'Europe/Paris'), 'UTC', bogus);
    }
    for (const missing of [undefined, '', '  ', 42]) assert.equal(resolveTimezone(missing, 'Europe/Paris'), 'Europe/Paris');
    assert.equal(resolveTimezone(undefined, 'system'), 'UTC');
  });
});
