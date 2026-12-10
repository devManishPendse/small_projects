// Unit tests for the demo rewrite engine (pure functions, no network).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rewriteDemo, looksNonEnglish } from './engine.js';
import { normalizeChanges, validateRewriteRequest } from './schema.js';

const run = (text, mode, opts) => rewriteDemo(text, mode, opts);
const has = (changes, pred) => changes.some(pred);

test('grammar mode fixes typos, apostrophes and capitalisation but keeps the tone', () => {
  const { rewritten, changes } = run('i recieved teh report and i dont think its ready', 'grammar');
  assert.equal(rewritten, "I received the report and I don't think it's ready.");
  assert.ok(has(changes, (c) => c.type === 'spelling' && c.before === 'recieved' && c.after === 'received'));
  assert.ok(has(changes, (c) => c.type === 'spelling' && c.after === "don't"));
});

test('grammar mode does not rewrite vocabulary or expand contractions', () => {
  const { rewritten } = run("We can't utilize this, it's gonna take a lot of time.", 'grammar');
  assert.match(rewritten, /can't utilize/);
  assert.match(rewritten, /gonna/);
});

test('subject-verb agreement, "should of" and a/an are corrected', () => {
  const { rewritten, changes } = run('She dont like it. We should of called. It is a apple and an car.', 'grammar');
  assert.match(rewritten, /She doesn't like it/);
  assert.match(rewritten, /should have called/);
  assert.match(rewritten, /an apple and a car/);
  assert.ok(has(changes, (c) => /subject-verb agreement/i.test(c.reason)));
});

test('"to" vs "too", "their are" and repeated words', () => {
  const { rewritten } = run('The price is to high. their are issues with the the plan.', 'grammar');
  assert.match(rewritten, /too high/);
  assert.match(rewritten, /There are issues/);
  assert.doesNotMatch(rewritten, /the the/);
});

test('spacing and punctuation fixes', () => {
  const { rewritten } = run('Hello ,world  this is great!!! Really ?', 'grammar');
  assert.equal(rewritten, 'Hello, world this is great! Really?');
});

test('formal mode expands contractions and swaps slang', () => {
  const { rewritten, changes } = run("Hey Sam, I can't make it. We're gonna be late, thx.", 'formal');
  assert.match(rewritten, /cannot make it/);
  assert.match(rewritten, /We will be late/);
  assert.match(rewritten, /thank you/i);
  assert.ok(has(changes, (c) => c.type === 'contraction' && c.before === "can't" && c.after === 'cannot'));
  assert.ok(has(changes, (c) => c.type === 'vocabulary' && c.before === 'gonna'));
});

test('formal mode uses a formal greeting and sign-off', () => {
  const { rewritten } = run('hi anna,\n\nplease send the file.\n\nthanks,\nbob', 'formal');
  assert.match(rewritten, /^Dear Anna,/);
  assert.match(rewritten, /Best regards,\nBob$/);
});

test('"in order to" and "utilize" are simplified with an explained change', () => {
  const { rewritten, changes } = run('We will utilize the tool in order to save time.', 'casual');
  assert.equal(rewritten, "We'll use the tool to save time.");
  const c = changes.find((x) => x.before === 'utilize');
  assert.equal(c.after, 'use');
  assert.match(c.reason, /utilize/);
});

test('casual mode contracts and uses everyday words', () => {
  const { rewritten } = run('I am writing to inform you that we do not require additional assistance.', 'casual');
  assert.match(rewritten, /I'm writing to tell you/);
  assert.match(rewritten, /don't need extra help/);
});

test('casual mode relaxes a stiff salutation and sign-off', () => {
  const { rewritten } = run('Dear Team,\n\nThank you for your assistance.\n\nBest regards,\nDana', 'casual');
  assert.match(rewritten, /^Hi team,/);
  assert.match(rewritten, /Thanks for your help/);
  assert.match(rewritten, /Best,\nDana$/);
});

test('short mode drops fillers, hedges and pleasantries and is genuinely shorter', () => {
  const input = 'Hi Sam, I hope this email finds you well. I just wanted to let you know that I think we should basically move the meeting to Friday. Thank you very much.';
  const { rewritten, changes } = run(input, 'short');
  assert.ok(rewritten.length < input.length * 0.75, rewritten);
  assert.doesNotMatch(rewritten, /basically|I think|hope this email/i);
  assert.match(rewritten, /move the meeting to Friday/);
  assert.ok(has(changes, (c) => c.type === 'structure' && /pleasantry/i.test(c.reason)));
});

test('"let you know" is preserved (no false positive on the filler "you know")', () => {
  const { rewritten } = run('Please let you know as soon as you can.', 'short');
  assert.match(rewritten, /let you know/);
});

test('intensity 1 changes less than intensity 3', () => {
  const text = 'It is basically a really big problem, and I think that we should talk about it in order to fix it.';
  const light = run(text, 'short', { intensity: 1 });
  const strong = run(text, 'short', { intensity: 3 });
  assert.ok(strong.rewritten.length <= light.rewritten.length);
  const casualLight = run('Thank you. We apologize for the delay and require assistance.', 'casual', { intensity: 1 });
  assert.match(casualLight.rewritten, /require assistance/); // vocabulary swaps only from intensity 2
});

test('every change is a real edit with a reason and a valid type', () => {
  const { changes } = run('i recieved teh report. we dont have alot of time!!  Its late', 'formal');
  assert.ok(changes.length >= 5);
  for (const c of changes) {
    assert.notEqual(c.before, c.after);
    assert.ok(c.reason.length > 3);
    assert.ok(['spelling', 'grammar', 'punctuation', 'capitalization', 'contraction', 'vocabulary', 'wordiness', 'tone', 'structure'].includes(c.type));
  }
});

test('identical edits are merged into one change with a count', () => {
  const { changes } = run('i think i know and i agree', 'grammar');
  const c = changes.find((x) => x.before === 'i');
  assert.equal(c.count, 3);
});

test('already clean text is returned unchanged with no changes', () => {
  const clean = 'The quarterly report is attached. Please review it by Friday.';
  const { rewritten, changes } = run(clean, 'grammar');
  assert.equal(rewritten, clean);
  assert.equal(changes.length, 0);
});

test('multi-paragraph structure and URLs survive', () => {
  const { rewritten } = run('see https://example.com/docs for details.\n\n\n\nthanks', 'grammar');
  assert.match(rewritten, /https:\/\/example\.com\/docs/);
  assert.equal(rewritten.split('\n\n').length, 2);
});

test('engine is deterministic', () => {
  const t = 'We dont have alot of time, but i think its fine.';
  assert.deepEqual(run(t, 'formal'), run(t, 'formal'));
});

test('normalizeChanges drops no-ops and coerces unknown types', () => {
  const out = normalizeChanges([
    { type: 'bogus', before: 'a', after: 'b', reason: 'x' },
    { type: 'grammar', before: 'same', after: 'same', reason: 'noop' },
    { type: 'grammar', before: 'a', after: 'b' },
    null,
  ]);
  assert.deepEqual(out, [{ type: 'grammar', before: 'a', after: 'b', reason: 'x' }]);
});

test('validateRewriteRequest enforces the contract', () => {
  assert.ok(validateRewriteRequest({ text: 'hi', mode: 'formal' }).value);
  assert.match(validateRewriteRequest({ text: '', mode: 'formal' }).error, /enter some text/);
  assert.match(validateRewriteRequest({ text: 'hi', mode: 'angry' }).error, /mode/);
  assert.match(validateRewriteRequest({ text: 'hi', mode: 'short', intensity: 7 }).error, /intensity/);
  assert.match(validateRewriteRequest({ text: 'hi', mode: 'short', audience: 'aliens' }).error, /audience/);
  assert.match(validateRewriteRequest({ text: 'x'.repeat(9000), mode: 'short' }).error, /too long/);
  assert.equal(validateRewriteRequest({ text: 'hi', mode: 'short' }).value.intensity, 2);
});

test('their/they\'re, lets/let\'s and a missing space after a stray " ." are fixed', () => {
  const a = run("Their going to send it, so lets get it done. It was late .Ok then", 'grammar').rewritten;
  assert.match(a, /They're going to send it, so let's get it done/);
  assert.match(a, /late\. Ok then/);
});

test('formal greeting is rewritten once, without a chained intermediate change', () => {
  const { rewritten, changes } = run('hi there', 'formal', { intensity: 3 });
  assert.equal(rewritten, 'Hello everyone,');
  assert.equal(changes.filter((c) => c.type === 'tone').length, 1);
});

test('short mode drops mild hedges but keeps "a bit of"', () => {
  const { rewritten } = run('We could possibly meet next week. I need a bit of coffee, so wait a bit.', 'short');
  assert.doesNotMatch(rewritten, /possibly/);
  assert.match(rewritten, /a bit of coffee/);
  assert.match(rewritten, /wait\.$/);
});

test('"no" is corrected to "know" only where it cannot be a determiner or adverb', () => {
  const fix = (t) => run(t, 'grammar').rewritten;
  assert.equal(fix('I no what you mean.'), 'I know what you mean.');
  assert.equal(fix('We dont no why it failed.'), "We don't know why it failed.");
  assert.equal(fix('Let me no if you can come.'), 'Let me know if you can come.');
  assert.equal(fix('Please let me no.'), 'Please let me know.');
  const { changes } = run('I no what you mean.', 'grammar');
  assert.ok(has(changes, (c) => c.before === 'I no' && c.after === 'I know' && /know/.test(c.reason)));
  // legitimate uses of "no" stay untouched
  for (const t of ['There is no longer time.', 'No one came, to no avail.', "I can't say no to that.", 'We have no idea what they want.']) {
    assert.doesNotMatch(fix(t), /know/, t);
  }
});

test('the closing full stop is only added to plain prose paragraphs', () => {
  const fix = (t) => run(t, 'grammar').rewritten;
  assert.equal(fix('we met on monday to discuss the budget and the plan'), 'We met on Monday to discuss the budget and the plan.');
  // headings, labels, URLs, code, emoji, shouting and list items are left alone
  assert.equal(fix('Quarterly Planning Update For The Whole Team\n\nthe plan is to ship the beta next friday'),
    'Quarterly Planning Update For The Whole Team\n\nThe plan is to ship the beta next Friday.');
  for (const t of [
    'Subject: the meeting is moved to friday afternoon now',
    'Read more about the release notes at https://example.com/docs/start-here',
    'Great work everyone on the launch this week \u{1F389}',
    'const total = items.map((i) => i.price).reduce((a, b) => a + b, 0)',
    'URGENT ACTION REQUIRED BEFORE THE END OF THE WEEK PLEASE',
    '- remember to send the invoice to the client before friday',
  ]) {
    assert.doesNotMatch(fix(t), /[.]$/, t);
  }
  // a URL in the middle of a sentence does not stop the full stop
  assert.match(fix('see the docs at https://example.com/docs/start-here for details'), /for details\.$/);
});

test('non-English text is returned unchanged with a notice instead of being "corrected"', () => {
  const samples = [
    'Bonjour, je voudrais savoir si vous pouvez venir demain à la réunion avec nous.',
    'Hola, quería saber si puedes venir mañana a la reunión con nosotros por favor.',
    'Das ist ein kurzer Text über die Arbeit im Büro und wir sind sehr glücklich damit.',
    'Ciao, volevo sapere se puoi venire domani alla riunione con noi per favore grazie',
    '你好，我想知道你明天是否可以来参加我们的会议。',
  ];
  for (const s of samples) {
    for (const mode of ['formal', 'casual', 'short', 'grammar']) {
      const out = run(s, mode);
      assert.equal(out.rewritten, s, `${mode}: ${s}`);
      assert.deepEqual(out.changes, []);
      assert.match(out.notice, /only understands English/);
    }
  }
  // English with a few accented loanwords, typos or jargon is still processed
  assert.equal(looksNonEnglish('café résumé naïve — we met at the café to review the résumé today'), false);
  assert.equal(run('i recieved teh report and i dont think its ready for the team', 'grammar').notice, undefined);
  assert.equal(looksNonEnglish('Deploy the Kubernetes Helm chart to staging then run smoke tests against ingress'), false);
  assert.equal(looksNonEnglish('Hola'), false); // too short to judge
});
