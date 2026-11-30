import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../app.js';
import { signBody } from '../webhook.js';
import { serve, call, fakeGitHub, testConfig, SAMPLE_DIFF } from './helpers.js';

const PR_URL = 'https://github.com/acme/shop/pull/7';

async function boot({ config = {}, gh = fakeGitHub(), ...rest } = {}) {
  const app = createApp({ config: testConfig(config), fetchImpl: gh.fetch, ...rest });
  const srv = await serve(app);
  return { ...srv, app, gh };
}

test('health reports demo mode, token state and sends security headers', async () => {
  const s = await boot();
  const r = await call(s.base, '/api/health');
  assert.equal(r.status, 200);
  assert.deepEqual([r.json.ok, r.json.mode, r.json.model, r.json.githubToken, r.json.webhook, r.json.authRequired], [true, 'demo', null, false, false, false]);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(r.headers.get('referrer-policy'), 'no-referrer');
  assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal(r.headers.get('x-powered-by'), null);
  const live = await boot({ config: { anthropicApiKey: 'k', model: 'claude-opus-5-5', githubToken: 'g' } });
  const h = await call(live.base, '/api/health');
  assert.deepEqual([h.json.mode, h.json.model, h.json.githubToken], ['claude', 'claude-opus-5-5', true]);
  assert.ok(!h.text.includes('"k"') && !h.text.includes('"g"'));
  await Promise.all([s.close(), live.close()]);
});

test('load: the bundled sample works offline and returns parsed files', async () => {
  const s = await boot({ gh: { fetch: async () => { throw new Error('network must not be used'); } } });
  const r = await call(s.base, '/api/pr/load', { method: 'POST', body: { sample: true } });
  assert.equal(r.status, 200);
  assert.equal(r.json.source, 'sample');
  assert.equal(r.json.pr.title, 'Add order search endpoint and coupon support');
  assert.equal(r.json.files.length, 9);
  assert.equal(r.json.pr.additions, 51);
  assert.equal(r.json.files.find((f) => f.path === 'src/config.js').hunks[0].lines[0].position, 1);
  await s.close();
});

test('load: fetches a PR through the (mock) GitHub API', async () => {
  const s = await boot();
  const r = await call(s.base, '/api/pr/load', { method: 'POST', body: { url: PR_URL } });
  assert.equal(r.status, 200);
  assert.equal(r.json.source, 'github');
  assert.equal(r.json.pr.number, 7);
  assert.equal(r.json.pr.headRef, 'feat/search');
  assert.ok(r.json.warnings.some((w) => /GITHUB_TOKEN/.test(w.message)));
  await s.close();
});

test('load: validation and upstream errors', async () => {
  const s = await boot();
  const post = (body, raw) => call(s.base, '/api/pr/load', { method: 'POST', body, raw, headers: raw ? { 'Content-Type': 'application/json' } : {} });
  assert.equal((await post({})).status, 400);
  assert.equal((await post({ url: 'https://example.com/a/b/pull/1' })).json.code, 'bad_url');
  assert.equal((await post({ url: 42 })).status, 400);
  const missing = await post({ url: 'https://github.com/acme/shop/pull/999' });
  assert.equal(missing.status, 404);
  assert.match(missing.json.error, /not found/i);
  const badJson = await post(undefined, '{not json');
  assert.equal(badJson.status, 400);
  assert.equal(badJson.json.code, 'bad_json');
  assert.ok(!badJson.text.includes('at '), 'no stack traces');
  assert.equal((await call(s.base, '/api/nope')).status, 404);
  await s.close();
});

test('review: sample PR in demo mode', async () => {
  const s = await boot();
  const r = await call(s.base, '/api/pr/review', { method: 'POST', body: { sample: true } });
  assert.equal(r.status, 200);
  assert.equal(r.json.mode, 'demo');
  assert.equal(r.json.verdict, 'request_changes');
  assert.ok(r.json.findings.length >= 10);
  assert.equal(r.json.stats.bySeverity.blocker, 2);
  const f = r.json.findings.find((x) => /SQL injection/.test(x.title));
  assert.deepEqual([f.file, f.line, f.severity, f.category], ['src/routes/orders.js', 16, 'blocker', 'security']);
  assert.match(r.json.summary, /Demo-mode review/);
  assert.equal(r.json.commitId.length, 40);
  await s.close();
});

test('review: pasted diff, size limit and non-diff input', async () => {
  const s = await boot({ config: { maxPastedDiffBytes: 5000 } });
  const small = 'diff --git a/a.js b/a.js\n--- a/a.js\n+++ b/a.js\n@@ -1 +1,2 @@\n x\n+console.log(1);\n';
  const ok = await call(s.base, '/api/pr/review', { method: 'POST', body: { diff: small } });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.source, 'diff');
  assert.equal(ok.json.findings[0].line, 2);
  assert.equal((await call(s.base, '/api/pr/review', { method: 'POST', body: { diff: 'hello there' } })).json.code, 'bad_diff');
  assert.equal((await call(s.base, '/api/pr/review', { method: 'POST', body: { diff: '   ' } })).status, 400);
  assert.equal((await call(s.base, '/api/pr/review', { method: 'POST', body: { diff: SAMPLE_DIFF } })).status, 413);
  await s.close();
});

test('review: a GitHub URL is reviewed from the (cached) loaded PR', async () => {
  const s = await boot({ config: { prCacheTtlMs: 60000 } });
  await call(s.base, '/api/pr/load', { method: 'POST', body: { url: PR_URL } });
  const before = s.gh.calls.length;
  const r = await call(s.base, '/api/pr/review', { method: 'POST', body: { url: PR_URL } });
  assert.equal(r.status, 200);
  assert.equal(r.json.commitId, 'a'.repeat(40));
  assert.equal(r.json.findings.length > 5, true);
  assert.equal(s.gh.calls.length, before, 'review reuses the loaded PR');
  await s.close();
});

test('post: dry run builds the exact payload and explains why posting is blocked', async () => {
  const s = await boot();
  const review = (await call(s.base, '/api/pr/review', { method: 'POST', body: { url: PR_URL } })).json;
  const r = await call(s.base, '/api/pr/post', { method: 'POST', body: { url: PR_URL, review } });
  assert.equal(r.status, 200);
  assert.equal(r.json.dryRun, true);
  assert.equal(r.json.canPost, false);
  assert.match(r.json.blockedReason, /GITHUB_TOKEN/);
  assert.equal(r.json.payload.event, 'REQUEST_CHANGES');
  assert.equal(r.json.payload.commit_id, 'a'.repeat(40));
  assert.equal(r.json.payload.comments.length, review.findings.length);
  assert.ok(r.json.payload.comments.every((c) => c.side === 'RIGHT' && Number.isInteger(c.line) && c.path));
  assert.equal(s.gh.calls.filter((c) => c.method === 'POST').length, 0, 'a dry run never writes to GitHub');
  assert.deepEqual(r.json.target, { owner: 'acme', repo: 'shop', number: 7, url: 'https://github.com/acme/shop/pull/7' });
  await s.close();
});

test('post: dry run works for the sample, a real post does not', async () => {
  const s = await boot({ config: { githubToken: 'tok' } });
  const review = (await call(s.base, '/api/pr/review', { method: 'POST', body: { sample: true } })).json;
  const dry = await call(s.base, '/api/pr/post', { method: 'POST', body: { sample: true, review } });
  assert.equal(dry.status, 200);
  assert.equal(dry.json.canPost, false);
  assert.match(dry.json.blockedReason, /sample PR is not a real pull request/);
  const real = await call(s.base, '/api/pr/post', { method: 'POST', body: { sample: true, review, dryRun: false, confirm: true } });
  assert.equal(real.status, 400);
  await s.close();
});

test('post: a real post needs a token, confirm:true and a fresh review', async () => {
  const noToken = await boot();
  const review = (await call(noToken.base, '/api/pr/review', { method: 'POST', body: { url: PR_URL } })).json;
  const denied = await call(noToken.base, '/api/pr/post', { method: 'POST', body: { url: PR_URL, review, dryRun: false, confirm: true } });
  assert.equal(denied.status, 403);
  assert.equal(denied.json.code, 'no_token');
  await noToken.close();

  const s = await boot({ config: { githubToken: 'tok' } });
  const unconfirmed = await call(s.base, '/api/pr/post', { method: 'POST', body: { url: PR_URL, review, dryRun: false } });
  assert.equal(unconfirmed.status, 400);
  assert.equal(unconfirmed.json.code, 'confirm_required');

  const stale = await call(s.base, '/api/pr/post', { method: 'POST', body: { url: PR_URL, review: { ...review, commitId: 'b'.repeat(40) }, dryRun: false, confirm: true } });
  assert.equal(stale.status, 409);

  const dry = await call(s.base, '/api/pr/post', { method: 'POST', body: { url: PR_URL, review } });
  assert.equal(dry.json.canPost, true);

  // exclude one finding in the UI -> it must not be posted
  const picked = review.findings.map((f, i) => (i === 0 ? { ...f, included: false } : f));
  const done = await call(s.base, '/api/pr/post', { method: 'POST', body: { url: PR_URL, review: { ...review, findings: picked }, dryRun: false, confirm: true } });
  assert.equal(done.status, 200);
  assert.equal(done.json.posted, true);
  assert.equal(done.json.htmlUrl.includes('pullrequestreview'), true);
  const sent = s.gh.calls.find((c) => c.method === 'POST');
  assert.equal(sent.path, '/repos/acme/shop/pulls/7/reviews');
  assert.equal(sent.auth, 'Bearer tok');
  assert.equal(sent.body.comments.length, review.findings.length - 1);
  assert.equal(sent.body.event, 'REQUEST_CHANGES');
  await s.close();
});

test('post: malformed review objects are rejected with 400', async () => {
  const s = await boot();
  for (const review of [undefined, {}, { verdict: 'nope' }, { verdict: 'comment', findings: [{ file: 'a' }] }]) {
    const r = await call(s.base, '/api/pr/post', { method: 'POST', body: { sample: true, review } });
    assert.equal(r.status, 400, JSON.stringify(review));
  }
  await s.close();
});

test('access token protects /api/pr/* but not /api/health', async () => {
  const s = await boot({ config: { accessToken: 's3cret' } });
  assert.equal((await call(s.base, '/api/health')).json.authRequired, true);
  assert.equal((await call(s.base, '/api/pr/load', { method: 'POST', body: { sample: true } })).status, 401);
  assert.equal((await call(s.base, '/api/pr/load', { method: 'POST', body: { sample: true }, headers: { Authorization: 'Bearer wrong' } })).status, 401);
  assert.equal((await call(s.base, '/api/pr/load', { method: 'POST', body: { sample: true }, headers: { Authorization: 'Bearer s3cret' } })).status, 200);
  await s.close();
});

test('rate limiting kicks in per IP and is configurable', async () => {
  const s = await boot({ config: { rateLimit: { max: 2, windowMs: 60000 } } });
  const hit = () => call(s.base, '/api/pr/load', { method: 'POST', body: { sample: true } });
  assert.equal((await hit()).status, 200);
  assert.equal((await hit()).status, 200);
  const limited = await hit();
  assert.equal(limited.status, 429);
  assert.ok(limited.headers.get('retry-after'));
  assert.equal((await call(s.base, '/api/health')).status, 200);
  await s.close();
});

// ---------------------------------------------------------------------------------------------
// webhook
// ---------------------------------------------------------------------------------------------

const hook = (s, event, payload, { secret = 'whsec', signature } = {}) => {
  const raw = JSON.stringify(payload);
  return call(s.base, '/api/webhook', {
    method: 'POST',
    raw,
    headers: { 'Content-Type': 'application/json', 'X-GitHub-Event': event, 'X-GitHub-Delivery': 'd-1', 'X-Hub-Signature-256': signature ?? signBody(secret, raw) },
  });
};
const prPayload = (action = 'opened', extra = {}) => ({ action, repository: { name: 'shop', owner: { login: 'acme' } }, pull_request: { number: 7, draft: false, ...extra } });

test('webhook is disabled (404) unless GITHUB_WEBHOOK_SECRET is set', async () => {
  const s = await boot();
  assert.equal((await hook(s, 'ping', {})).status, 404);
  assert.equal((await call(s.base, '/api/webhook/events')).status, 404);
  assert.equal((await call(s.base, '/api/health')).json.webhook, false);
  await s.close();
});

test('webhook verifies X-Hub-Signature-256 against the raw body', async () => {
  const s = await boot({ config: { webhookSecret: 'whsec' } });
  assert.equal((await hook(s, 'ping', { zen: 'x' })).json.pong, true);
  assert.equal((await hook(s, 'ping', {}, { signature: 'sha256=' + '0'.repeat(64) })).status, 401);
  assert.equal((await hook(s, 'ping', {}, { signature: 'nonsense' })).status, 401);
  assert.equal((await hook(s, 'ping', {}, { secret: 'other' })).status, 401);
  const unsigned = await call(s.base, '/api/webhook', { method: 'POST', body: {}, headers: { 'X-GitHub-Event': 'ping' } });
  assert.equal(unsigned.status, 401);
  await s.close();
});

test('webhook ignores other events, unsupported actions and drafts', async () => {
  const s = await boot({ config: { webhookSecret: 'whsec' } });
  assert.equal((await hook(s, 'push', {})).json.ignored, true);
  assert.equal((await hook(s, 'pull_request', prPayload('closed'))).json.ignored, true);
  assert.equal((await hook(s, 'pull_request', prPayload('opened', { draft: true }))).json.reason, 'Draft pull request.');
  assert.equal((await hook(s, 'pull_request', { action: 'opened' })).status, 400);
  await s.close();
});

test('webhook: opened PR is reviewed in the background and listed under /api/webhook/events', async () => {
  const s = await boot({ config: { webhookSecret: 'whsec' } });
  const r = await hook(s, 'pull_request', prPayload('opened'));
  assert.equal(r.status, 202);
  await s.app.locals.webhookIdle();
  const events = (await call(s.base, '/api/webhook/events')).json.events;
  assert.equal(events.length, 1);
  assert.deepEqual([events[0].repo, events[0].number, events[0].status, events[0].verdict, events[0].posted], ['acme/shop', 7, 'done', 'request_changes', false]);
  assert.ok(events[0].counts.blocker >= 1);
  assert.equal(s.gh.calls.filter((c) => c.method === 'POST').length, 0, 'does not post unless WEBHOOK_AUTO_POST is on');
  await s.close();
});

test('webhook: with WEBHOOK_AUTO_POST and a token it posts a COMMENT review (never approve / request changes)', async () => {
  const s = await boot({ config: { webhookSecret: 'whsec', webhookAutoPost: true, githubToken: 'tok' } });
  await hook(s, 'pull_request', prPayload('synchronize'));
  await s.app.locals.webhookIdle();
  const sent = s.gh.calls.find((c) => c.method === 'POST');
  assert.equal(sent.body.event, 'COMMENT');
  assert.ok(sent.body.comments.length > 5);
  const [e] = (await call(s.base, '/api/webhook/events')).json.events;
  assert.equal(e.posted, true);
  await s.close();
});

test('webhook: failures are recorded, not thrown', async () => {
  const s = await boot({ config: { webhookSecret: 'whsec' }, gh: { fetch: async () => new Response('{"message":"Not Found"}', { status: 404 }) } });
  assert.equal((await hook(s, 'pull_request', prPayload())).status, 202);
  await s.app.locals.webhookIdle();
  const [e] = (await call(s.base, '/api/webhook/events')).json.events;
  assert.equal(e.status, 'error');
  assert.match(e.error, /not found/i);
  await s.close();
});

test('SPA fallback serves index.html when the client has been built', async (t) => {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist/index.html');
  if (!fs.existsSync(dist)) return t.skip('client not built');
  const s = await boot();
  const r = await call(s.base, '/some/deep/link');
  assert.equal(r.status, 200);
  assert.match(r.text, /<div id="root">/);
  assert.equal((await call(s.base, '/api/unknown')).status, 404);
  await s.close();
});

test('no CORS headers are sent, so other websites cannot call the API from a browser', async () => {
  const s = await boot();
  try {
    const res = await fetch(`${s.base}/api/health`, { headers: { Origin: 'http://evil.example' } });
    assert.equal(res.headers.get('access-control-allow-origin'), null);
    const pre = await fetch(`${s.base}/api/pr/load`, { method: 'OPTIONS', headers: { Origin: 'http://evil.example', 'Access-Control-Request-Method': 'POST' } });
    assert.equal(pre.headers.get('access-control-allow-origin'), null);
  } finally {
    await s.close();
  }
});
