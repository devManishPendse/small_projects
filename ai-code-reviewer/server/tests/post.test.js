import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReviewPayload, submitReview, sanitizeReview, commentBody } from '../post.js';
import { parseUnifiedDiff } from '../diff.js';
import { createGitHubClient, HttpError } from '../github.js';
import { fakeGitHub, SAMPLE_DIFF } from './helpers.js';

const files = parseUnifiedDiff(SAMPLE_DIFF);
const finding = (over = {}) => ({ id: 'f1', severity: 'major', category: 'bug', file: 'src/routes/orders.js', line: 25, title: 'Promise not awaited', explanation: 'Await it.', suggestion: null, ...over });
const base = (findings, verdict = 'comment') => ({ verdict, summary: 'Overall fine.', findings });

test('maps findings to inline comments with line + side RIGHT and a diff position', () => {
  const built = buildReviewPayload({ review: base([finding(), finding({ id: 'f2', file: 'src/config.js', line: 6, severity: 'blocker', category: 'security', title: 'Secret' })]), files, commitId: 'c'.repeat(40) });
  assert.equal(built.payload.event, 'COMMENT');
  assert.equal(built.payload.commit_id, 'c'.repeat(40));
  assert.equal(built.payload.comments.length, 2);
  const c = built.payload.comments[0];
  assert.deepEqual([c.path, c.line, c.side], ['src/routes/orders.js', 25, 'RIGHT']);
  assert.ok(!('position' in c), 'line/side and position must not be combined');
  assert.equal(built.inline[0].position, 23); // preview-only metadata
  assert.match(c.body, /Major/);
  assert.equal(built.fallback.length, 0);
});

test('findings outside the diff (or in unknown files) fall back to the review body', () => {
  const built = buildReviewPayload({
    review: base([finding(), finding({ id: 'f2', line: 8, title: 'Not in diff' }), finding({ id: 'f3', file: 'nope.js', line: 1, title: 'Unknown file' })]),
    files,
    commitId: null,
  });
  assert.equal(built.payload.comments.length, 1);
  assert.equal(built.fallback.length, 2);
  assert.match(built.fallback[0].reason, /not in the diff/);
  assert.match(built.fallback[1].reason, /not part of this pull request/);
  assert.match(built.payload.body, /Additional findings/);
  assert.match(built.payload.body, /src\/routes\/orders\.js:8/);
  assert.ok(!('commit_id' in built.payload));
});

test('excluded findings are not posted; deleted-only lines are not commentable on the right side', () => {
  const built = buildReviewPayload({ review: base([finding({ included: false }), finding({ id: 'f2', file: 'public/js/orders-table.js', line: 9, title: 'XSS' })]), files });
  assert.equal(built.payload.comments.length, 1);
  assert.equal(built.payload.comments[0].path, 'public/js/orders-table.js');
});

test('suggestions become ```suggestion blocks inline and plain code blocks in the body', () => {
  const f = finding({ suggestion: '  await db.query(x);' });
  assert.match(commentBody(f, { inline: true }), /```suggestion\n {2}await db\.query\(x\);\n```/);
  assert.match(commentBody(f, { inline: false }), /Suggested replacement/);
  assert.match(commentBody(finding({ suggestion: '' }), { inline: true }), /```suggestion\n```/); // deletes the line
});

test('verdict maps to the GitHub event and risky combinations raise warnings', () => {
  const approve = buildReviewPayload({ review: base([finding({ severity: 'blocker' })], 'approve'), files, commitId: 'a'.repeat(40) });
  assert.equal(approve.event, 'APPROVE');
  assert.ok(approve.warnings.some((w) => /approving while 1 blocker/.test(w)));
  const rc = buildReviewPayload({ review: base([], 'request_changes'), files, commitId: 'a'.repeat(40) });
  assert.equal(rc.event, 'REQUEST_CHANGES');
  assert.ok(rc.warnings.some((w) => /requesting changes but no blocker/.test(w)));
});

test('caps inline comments and moves the overflow into the body', () => {
  const many = Array.from({ length: 5 }, (_, i) => finding({ id: `f${i}`, title: `T${i}` }));
  const built = buildReviewPayload({ review: base(many), files, maxInline: 2 });
  assert.equal(built.payload.comments.length, 2);
  assert.equal(built.fallback.length, 3);
});

test('sanitizeReview rejects malformed input with 400', () => {
  for (const bad of [null, {}, { verdict: 'merge' }, { verdict: 'comment', findings: 'x' }, { verdict: 'comment', findings: [{ file: 'a', line: 0, title: 't' }] }, { verdict: 'comment', findings: [{ file: '', line: 1 }] }]) {
    assert.throws(() => sanitizeReview(bad), (e) => e instanceof HttpError && e.status === 400);
  }
  const ok = sanitizeReview({ verdict: 'comment', summary: 5 === 5 ? 'x' : '', findings: [{ file: 'a.js', line: '3', title: 't', severity: 'weird', suggestion: 'a ``` b' }] });
  assert.equal(ok.findings[0].severity, 'minor');
  assert.equal(ok.findings[0].suggestion, null);
});

test('submitReview posts once on success', async () => {
  const gh = fakeGitHub();
  const built = buildReviewPayload({ review: base([finding()]), files, commitId: 'a'.repeat(40) });
  const res = await submitReview(createGitHubClient({ token: 't', fetchImpl: gh.fetch }), { owner: 'acme', repo: 'shop', number: 7 }, built);
  assert.equal(res.posted, true);
  assert.equal(res.degraded, false);
  assert.equal(gh.calls.length, 1);
  assert.equal(gh.calls[0].body.comments.length, 1);
});

test('on a 422 about comment placement it retries once with the findings folded into the body', async () => {
  const gh = fakeGitHub({ reviewResponses: [{ status: 422, body: { message: 'Unprocessable Entity', errors: ['Pull request review thread line must be part of the diff'] } }] });
  const built = buildReviewPayload({ review: base([finding()]), files, commitId: 'a'.repeat(40) });
  const res = await submitReview(createGitHubClient({ token: 't', fetchImpl: gh.fetch }), { owner: 'acme', repo: 'shop', number: 7 }, built);
  assert.equal(res.degraded, true);
  assert.equal(gh.calls.length, 2);
  assert.equal(gh.calls[1].body.comments.length, 0);
  assert.match(gh.calls[1].body.body, /Inline findings/);
});

test('approving your own PR and stale commits get specific errors', async () => {
  const own = fakeGitHub({ reviewResponses: [{ status: 422, body: { message: 'Unprocessable Entity', errors: ['Can not approve your own pull request'] } }] });
  const built = buildReviewPayload({ review: base([], 'approve'), files });
  await assert.rejects(() => submitReview(createGitHubClient({ token: 't', fetchImpl: own.fetch }), { owner: 'acme', repo: 'shop', number: 7 }, built), (e) => e.code === 'own_pr');
  assert.equal(own.calls.length, 1);

  const stale = fakeGitHub({ reviewResponses: [{ status: 422, body: { message: 'Unprocessable Entity', errors: ['commit_id is not part of the pull request'] } }] });
  await assert.rejects(() => submitReview(createGitHubClient({ token: 't', fetchImpl: stale.fetch }), { owner: 'acme', repo: 'shop', number: 7 }, buildReviewPayload({ review: base([finding()]), files })), (e) => e.code === 'stale_commit' && e.status === 409);
});
