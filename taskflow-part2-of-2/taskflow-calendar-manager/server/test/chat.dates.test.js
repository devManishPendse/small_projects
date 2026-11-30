// chrono-node reads the server's process timezone in places, so these cases run in child processes with different TZ
// values and must produce identical answers: the parser is only correct if the server's own zone is irrelevant.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const DATES_MODULE = fileURLToPath(new URL('../src/chat/dates.js', import.meta.url));
const PROCESS_ZONES = ['UTC', 'America/Los_Angeles', 'Pacific/Kiritimati', 'Pacific/Pago_Pago'];

const SCRIPT = `
  import { parseWhen, resolveStart } from ${JSON.stringify(DATES_MODULE)};
  const cases = JSON.parse(process.argv[1]);
  console.log(JSON.stringify(cases.map(([text, timezone, now]) => {
    const parsed = parseWhen(text, { now: new Date(now), timezone });
    return parsed && resolveStart(parsed.when)?.toISO();
  })));
`;

const parseInProcessZone = (zone, cases) => JSON.parse(execFileSync(
  process.execPath,
  ['--input-type=module', '-e', SCRIPT, JSON.stringify(cases)],
  { env: { ...process.env, TZ: zone }, encoding: 'utf8' },
));

// [text, user timezone, now, expected start]
const CASES = [
  // The date is today/tomorrow for the user but not for a server in another zone: never roll to next year.
  ['remind me to x on Nov 27 at 11:15pm', 'Asia/Kolkata', '2026-11-27T12:30:00Z', '2026-11-27T23:15:00.000+05:30'],
  ['remind me to x on Nov 28 at 9am', 'Asia/Kolkata', '2026-11-27T15:00:00Z', '2026-11-28T09:00:00.000+05:30'],
  ['x on oct 25 at 1:30am', 'Europe/London', '2026-10-24T20:00:00Z', '2026-10-25T01:30:00.000+01:00'],
  ['x on dec 5 at 9am', 'America/Los_Angeles', '2026-11-27T10:00:00Z', '2026-12-05T09:00:00.000-08:00'],
  // A day that has already passed this year does roll over; 29 Feb waits for a leap year.
  ['x on nov 26 at 9am', 'Europe/Berlin', '2026-11-27T10:00:00Z', '2027-11-26T09:00:00.000+01:00'],
  ['x on feb 29 at 9am', 'UTC', '2027-11-27T10:00:00Z', '2028-02-29T09:00:00.000Z'],
  // Relative durations are real elapsed time, also across a DST change in the user's zone.
  ['x in 5 hours', 'Europe/London', '2026-10-24T22:30:00Z', '2026-10-25T03:30:00.000+00:00'],
  ['x in 3 hours', 'America/New_York', '2026-03-08T05:30:00Z', '2026-03-08T04:30:00.000-04:00'],
  ['x in 3 hours', 'America/New_York', '2026-11-01T05:30:00Z', '2026-11-01T03:30:00.000-05:00'],
  ['x in 3 hours', 'Europe/London', '2026-03-28T23:30:00Z', '2026-03-29T03:30:00.000+01:00'],
  ['x in 90 minutes', 'Asia/Kolkata', '2026-11-27T12:30:00Z', '2026-11-27T19:30:00.000+05:30'],
  // "the 30th" does not exist in February: it must not be ignored (which would book the next 9am instead).
  ['pay rent on the 30th at 9am', 'UTC', '2026-01-31T10:00:00Z', '2026-03-30T09:00:00.000Z'],
  ['pay rent on the 31st at 9am', 'UTC', '2026-11-27T10:00:00Z', '2026-12-31T09:00:00.000Z'],
  ['pay rent on the 29th at 9am', 'UTC', '2026-01-30T10:00:00Z', '2026-03-29T09:00:00.000Z'],
  ['pay rent on the 15th at 9am', 'UTC', '2026-11-27T10:00:00Z', '2026-12-15T09:00:00.000Z'],
];

describe('chat date parsing is independent of the server timezone', () => {
  for (const zone of PROCESS_ZONES) {
    it(`TZ=${zone}`, () => {
      const actual = parseInProcessZone(zone, CASES.map(([text, timezone, now]) => [text, timezone, now]));
      assert.deepEqual(actual, CASES.map(([, , , expected]) => expected));
    });
  }
});
