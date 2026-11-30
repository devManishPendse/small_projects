import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePrUrl, createGitHubClient, loadPullRequest, diffFromFilePatches, HttpError, createPrLoader } from '../github.js';
import { parseUnifiedDiff } from '../diff.js';
import { fakeGitHub } from './helpers.js';

const REF = { owner: 'acme', repo: 'shop', number: 7 };
const client = (gh, token = '') => createGitHubClient({ token, fetchImpl: gh.fetch, retryDelayMs: 0 });

test('parsePrUrl accepts URLs, trailing paths and shorthand; rejects everything else', () => {
  assert.deepEqual(parsePrUrl('https://github.com/acme/shop/pull/7'), REF);
  assert.deepEqual(parsePrUrl('  github.com/acme/shop/pull/7/files?diff=split#x '), REF);
  assert.deepEqual(parsePrUrl('http://www.github.com/Acme/my.repo-x/pull/12345'), { owner: 'Acme', repo: 'my.repo-x', number: 12345 });
  assert.deepEqual(parsePrUrl('acme/shop#7'), REF);
  for (const bad of ['', null, undefined, 'https://gitlab.com/acme/shop/pull/7', 'https://github.com/acme/shop/issues/7', 'https://github.com/acme/shop/pull/0', 'https://github.com/acme/shop/pull/abc', 'https://github.com/../shop/pull/1', 'https://evil.com/?https://github.com/a/b/pull/1', 'x'.repeat(400)]) {
    assert.equal(parsePrUrl(bad), null, String(bad).slice(0, 40));
  }
});

test('loads metadata, files and diff (3 requests) and warns when there is no token', async () => {
  const gh = fakeGitHub();
  const loaded = await loadPullRequest(client(gh), REF);
  assert.equal(loaded.source, 'github');
  assert.equal(loaded.pr.title, 'Add search');
  assert.equal(loaded.pr.author.login, 'dev1');
  assert.equal(loaded.pr.headSha, 'a'.repeat(40));
  assert.equal(loaded.files.length, 9);
  assert.equal(loaded.files.find((f) => f.path === 'src/config.js').blobUrl.endsWith('src/config.js'), true);
  assert.equal(gh.calls.length, 3);
  assert.ok(gh.calls.some((c) => c.accept === 'application/vnd.github.v3.diff'));
  assert.ok(gh.calls.every((c) => c.auth === undefined));
  assert.ok(loaded.warnings.some((w) => /No GITHUB_TOKEN/.test(w.message)));
  assert.equal(loaded.rateLimit.remaining, 4990);
});

test('sends the bearer token and drops the unauthenticated warning', async () => {
  const gh = fakeGitHub();
  const loaded = await loadPullRequest(client(gh, 'tkn'), REF);
  assert.ok(gh.calls.every((c) => c.auth === 'Bearer tkn'));
  assert.equal(loaded.warnings.length, 0);
  const low = await loadPullRequest(client(fakeGitHub({ rateRemaining: '5' }), 'tkn'), REF);
  assert.ok(low.warnings.some((w) => w.level === 'warn' && /running low/.test(w.message)));
});

test('escalates the warning when the unauthenticated quota is almost used up', async () => {
  const loaded = await loadPullRequest(client(fakeGitHub({ rateRemaining: '3' })), REF);
  assert.equal(loaded.warnings[0].level, 'warn');
});

test('maps GitHub errors to friendly HttpErrors', async () => {
  const gh404 = { fetch: async () => new Response('{"message":"Not Found"}', { status: 404 }) };
  await assert.rejects(() => loadPullRequest(client(gh404), REF), (e) => e instanceof HttpError && e.status === 404 && e.code === 'not_found' && /GITHUB_TOKEN/.test(e.message));

  const gh401 = { fetch: async () => new Response('{"message":"Bad credentials"}', { status: 401 }) };
  await assert.rejects(() => loadPullRequest(client(gh401, 'bad'), REF), (e) => e.code === 'bad_token');

  const ghLimit = { fetch: async () => new Response('{"message":"API rate limit exceeded"}', { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 120) } }) };
  await assert.rejects(() => loadPullRequest(client(ghLimit), REF), (e) => e.status === 429 && /rate limit/i.test(e.message));

  const ghDown = { fetch: async () => { throw new TypeError('fetch failed'); } };
  await assert.rejects(() => loadPullRequest(client(ghDown), REF), (e) => e.code === 'github_unreachable' && e.status === 502);
});

test('rebuilds the diff from per-file patches when GitHub says the diff is too large', async () => {
  const gh = fakeGitHub({ failDiff: { status: 406, body: { message: 'Sorry, the diff exceeded the maximum number of lines (20000)' } } });
  const loaded = await loadPullRequest(client(gh), REF);
  assert.ok(loaded.warnings.some((w) => /rebuilt from per-file patches/.test(w.message)));
  const cfg = loaded.files.find((f) => f.path === 'src/config.js');
  assert.equal(cfg.additions, 1);
  assert.equal(cfg.hunks[0].lines.find((l) => l.type === 'add').text.includes('paymentsApiKey'), true);
  assert.equal(loaded.files.find((f) => f.path === 'src/utils/format.js').status, 'renamed');
});

test('files whose patch GitHub omitted are listed as patchOmitted; file count is capped', async () => {
  const gh = fakeGitHub();
  const original = gh.fetch;
  gh.fetch = async (url, init) => {
    const res = await original(url, init);
    if (String(url).includes('/files')) {
      const files = await res.json();
      files.push({ filename: 'data/huge.json', status: 'modified', additions: 90000, deletions: 3, changes: 90003 });
      return new Response(JSON.stringify(files), { status: 200, headers: res.headers });
    }
    return res;
  };
  const loaded = await loadPullRequest(client(gh), REF);
  const huge = loaded.files.find((f) => f.path === 'data/huge.json');
  assert.equal(huge.patchOmitted, true);
  assert.equal(huge.additions, 90000);

  const capped = await loadPullRequest(client(fakeGitHub()), REF, { maxFiles: 3 });
  assert.equal(capped.files.length, 3);
  assert.ok(capped.warnings.some((w) => /first 3/.test(w.message)));
});

test('diffFromFilePatches produces a parseable diff', () => {
  const text = diffFromFilePatches([
    { filename: 'a.js', status: 'modified', patch: '@@ -1 +1 @@\n-a\n+b' },
    { filename: 'new.js', status: 'added', patch: '@@ -0,0 +1 @@\n+x' },
    { filename: 'n.js', previous_filename: 'o.js', status: 'renamed' },
  ]);
  const files = parseUnifiedDiff(text);
  assert.deepEqual(files.map((f) => [f.path, f.status]), [['a.js', 'modified'], ['new.js', 'added'], ['n.js', 'renamed']]);
});

test('the PR loader caches within its TTL and can be bypassed', async () => {
  const gh = fakeGitHub();
  const load = createPrLoader({ getClient: () => client(gh), ttlMs: 60000 });
  const a = await load(REF);
  const b = await load(REF);
  assert.equal(a, b);
  assert.equal(gh.calls.length, 3);
  await load(REF, { fresh: true });
  assert.equal(gh.calls.length, 6);
});

test('createReview POSTs to the reviews endpoint', async () => {
  const gh = fakeGitHub();
  const res = await client(gh, 't').createReview(REF, { body: 'x', event: 'COMMENT', comments: [] });
  assert.equal(res.id, 991);
  const call = gh.calls[0];
  assert.equal(call.method, 'POST');
  assert.equal(call.path, '/repos/acme/shop/pulls/7/reviews');
  assert.equal(call.body.event, 'COMMENT');
});

test('retries idempotent GETs after a flaky connect or a 503, but never retries a POST', async () => {
  const REF = { owner: 'acme', repo: 'shop', number: 7 };
  const mk = (fetchImpl, over = {}) => createGitHubClient({ token: 't', fetchImpl, retryDelayMs: 0, ...over });
  const connectTimeout = () => Object.assign(new TypeError('fetch failed'), { cause: { code: 'UND_ERR_CONNECT_TIMEOUT' } });

  let n = 0;
  const flaky = mk(async () => {
    n += 1;
    if (n === 1) throw connectTimeout();
    if (n === 2) return new Response('{"message":"Service Unavailable"}', { status: 503 });
    return new Response('{"number":7}', { status: 200 });
  });
  assert.deepEqual(await flaky.getPullRequest(REF), { number: 7 });
  assert.equal(n, 3);

  let tries = 0;
  const dead = mk(async () => { tries += 1; throw connectTimeout(); });
  await assert.rejects(() => dead.getPullRequest(REF), (e) => e.code === 'github_unreachable');
  assert.equal(tries, 3); // 1 + default 2 retries

  let posts = 0;
  const poster = mk(async () => { posts += 1; throw connectTimeout(); });
  await assert.rejects(() => poster.createReview(REF, { body: 'x', event: 'COMMENT' }), (e) => e.code === 'github_unreachable');
  assert.equal(posts, 1);

  let notFound = 0;
  const nf = mk(async () => { notFound += 1; return new Response('{"message":"Not Found"}', { status: 404 }); });
  await assert.rejects(() => nf.getPullRequest(REF), (e) => e.code === 'not_found');
  assert.equal(notFound, 1); // real answers are not retried

  let off = 0;
  const noRetry = mk(async () => { off += 1; throw connectTimeout(); }, { retries: 0 });
  await assert.rejects(() => noRetry.getPullRequest(REF));
  assert.equal(off, 1);
});
