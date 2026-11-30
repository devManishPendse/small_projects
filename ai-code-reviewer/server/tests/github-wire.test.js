// Wire-level tests for the GitHub side. The whole app runs with Node's REAL fetch against a local
// HTTP server that stands in for api.github.com (GITHUB_API_URL), so URLs, headers, JSON bodies and
// status handling are exercised exactly as they would be against GitHub. The fake enforces the
// documented contract of POST /repos/{o}/{r}/pulls/{n}/reviews and answers 422 like GitHub does when
// it is violated, so a payload that GitHub would reject fails here first.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../app.js';
import { findFile, mapLineToPosition, parseUnifiedDiff } from '../diff.js';
import { call, fakeGitHub, serve, testConfig, SAMPLE_DIFF } from './helpers.js';

const PR_URL = 'https://github.com/acme/shop/pull/7';
const TOKEN = 'ghp_test_token_123';
const files = parseUnifiedDiff(SAMPLE_DIFF);

/** Same GitHub behaviour as helpers.fakeGitHub, but reachable over a real socket. */
async function githubServer({ onReview } = {}) {
  const inner = fakeGitHub();
  const seen = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', async () => {
      const headers = Object.fromEntries(Object.entries(req.headers));
      seen.push({ method: req.method, url: req.url, headers, body: raw ? JSON.parse(raw) : undefined });
      const isReview = req.method === 'POST' && /\/reviews$/.test(req.url);
      const violation = isReview ? validateReviewRequest(headers, raw ? JSON.parse(raw) : undefined) : null;
      if (violation) {
        res.writeHead(422, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ message: 'Unprocessable Entity', errors: [violation] }));
        return;
      }
      if (isReview && onReview) {
        const forced = onReview(JSON.parse(raw), seen.filter((s) => s.method === 'POST').length);
        if (forced) {
          res.writeHead(forced.status, { 'content-type': 'application/json' });
          res.end(JSON.stringify(forced.body));
          return;
        }
      }
      const upstream = await inner.fetch(`http://api.github.test${req.url}`, { method: req.method, headers: { Accept: headers.accept }, body: raw || undefined });
      res.writeHead(upstream.status, { 'content-type': headers.accept?.includes('diff') ? 'text/plain' : 'application/json', 'x-ratelimit-limit': '5000', 'x-ratelimit-remaining': '4990', 'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 600) });
      res.end(await upstream.text());
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, seen, close: () => new Promise((resolve) => { server.closeAllConnections?.(); server.close(resolve); }) };
}

/** Returns a description of the first rule of the "create a review" endpoint that the request breaks. */
function validateReviewRequest(headers, body) {
  if (headers.authorization !== `Bearer ${TOKEN}`) return 'missing or wrong Authorization header';
  if (!/application\/json/.test(headers['content-type'] ?? '')) return 'Content-Type must be application/json';
  if (!/application\/vnd\.github/.test(headers.accept ?? '')) return 'Accept must be a GitHub media type';
  if (!body || typeof body !== 'object') return 'body must be an object';
  if (!['APPROVE', 'REQUEST_CHANGES', 'COMMENT'].includes(body.event)) return `invalid event ${body.event}`;
  if (typeof body.body !== 'string' || (body.event !== 'APPROVE' && !body.body.trim())) return 'body is required for this event';
  if (body.body.length > 65536) return 'body is too long';
  if (body.commit_id !== undefined && !/^[0-9a-f]{40}$/.test(body.commit_id)) return 'commit_id must be a full SHA';
  if (!Array.isArray(body.comments)) return 'comments must be an array';
  for (const c of body.comments) {
    const keys = Object.keys(c).sort().join(',');
    if (keys !== 'body,line,path,side') return `unexpected comment keys ${keys}`;
    if (!c.body?.trim()) return 'comment body is required';
    if (!['LEFT', 'RIGHT'].includes(c.side)) return `invalid side ${c.side}`;
    if (!Number.isInteger(c.line) || c.line < 1) return 'comment line must be a positive integer';
    const file = findFile(files, c.path);
    if (!file || mapLineToPosition(file, c.line, c.side) === null) return `${c.path}:${c.line} is not part of the diff (pull_request_review_thread.line must be part of the diff)`;
  }
  return null;
}

async function boot(gh, over = {}) {
  const config = testConfig({ githubToken: TOKEN, githubApiUrl: gh.url, githubRetries: 0, ...over });
  const app = createApp({ config }); // no fetchImpl: the app uses the real global fetch
  return serve(app);
}

test('wire: load -> review -> dry run -> post goes through real fetch with the right requests', async () => {
  const gh = await githubServer();
  const s = await boot(gh);
  try {
    const loaded = await call(s.base, '/api/pr/load', { method: 'POST', body: { url: PR_URL } });
    assert.equal(loaded.status, 200);
    assert.equal(loaded.json.pr.headSha, 'a'.repeat(40));
    const get = gh.seen.find((r) => r.method === 'GET');
    assert.equal(get.headers.authorization, `Bearer ${TOKEN}`);
    assert.equal(get.headers['x-github-api-version'], '2022-11-28');
    assert.ok(get.headers['user-agent']);
    assert.ok(gh.seen.some((r) => r.headers.accept === 'application/vnd.github.v3.diff'));

    const review = (await call(s.base, '/api/pr/review', { method: 'POST', body: { url: PR_URL } })).json;
    assert.ok(review.findings.length > 5);

    const dry = await call(s.base, '/api/pr/post', { method: 'POST', body: { url: PR_URL, review } });
    assert.equal(dry.json.canPost, true);
    assert.equal(gh.seen.filter((r) => r.method === 'POST').length, 0, 'a dry run never posts');

    const posted = await call(s.base, '/api/pr/post', { method: 'POST', body: { url: PR_URL, review, dryRun: false, confirm: true } });
    assert.equal(posted.status, 200, posted.text);
    assert.equal(posted.json.posted, true);
    assert.equal(posted.json.degraded, false);
    assert.equal(posted.json.reviewId, 991);
    assert.ok(posted.json.inlineCount > 0);

    const posts = gh.seen.filter((r) => r.method === 'POST');
    assert.equal(posts.length, 1);
    assert.equal(posts[0].url, '/repos/acme/shop/pulls/7/reviews');
    assert.equal(posts[0].body.commit_id, 'a'.repeat(40));
    assert.equal(posts[0].body.comments.length, posted.json.inlineCount);
    assert.ok(posts[0].body.comments.every((c) => c.side === 'RIGHT' && c.path && c.line > 0));
  } finally {
    await s.close();
    await gh.close();
  }
});

test('wire: findings on lines outside the diff never reach GitHub as inline comments', async () => {
  const gh = await githubServer();
  const s = await boot(gh);
  try {
    const review = {
      verdict: 'comment',
      summary: 'Mixed bag.',
      commitId: 'a'.repeat(40),
      findings: [
        { id: 'a', severity: 'major', category: 'bug', file: 'src/routes/orders.js', line: 25, title: 'In diff', explanation: 'x', suggestion: '' },
        { id: 'b', severity: 'minor', category: 'bug', file: 'src/routes/orders.js', line: 8, title: 'Not in diff', explanation: 'y', suggestion: '' },
        { id: 'c', severity: 'minor', category: 'bug', file: 'src/nope.js', line: 3, title: 'Unknown file', explanation: 'z', suggestion: '' },
      ],
    };
    const r = await call(s.base, '/api/pr/post', { method: 'POST', body: { url: PR_URL, review, dryRun: false, confirm: true } });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.degraded, false, 'GitHub accepted the first attempt, nothing had to be folded');
    const sent = gh.seen.find((x) => x.method === 'POST').body;
    assert.equal(sent.comments.length, 1);
    assert.match(sent.body, /Additional findings/);
    assert.match(sent.body, /Not in diff/);
    assert.match(sent.body, /Unknown file/);
  } finally {
    await s.close();
    await gh.close();
  }
});

test('wire: a 422 from GitHub on the inline comments is retried once with everything in the review body', async () => {
  const gh = await githubServer({ onReview: (body, n) => (n === 1 && body.comments.length ? { status: 422, body: { message: 'Unprocessable Entity', errors: ['Pull request review thread line must be part of the diff'] } } : null) });
  const s = await boot(gh);
  try {
    const review = (await call(s.base, '/api/pr/review', { method: 'POST', body: { url: PR_URL } })).json;
    const r = await call(s.base, '/api/pr/post', { method: 'POST', body: { url: PR_URL, review, dryRun: false, confirm: true } });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.degraded, true);
    const posts = gh.seen.filter((x) => x.method === 'POST');
    assert.equal(posts.length, 2);
    assert.equal(posts[1].body.comments.length, 0);
    assert.match(posts[1].body.body, /Inline findings/);
  } finally {
    await s.close();
    await gh.close();
  }
});

test('wire: a review is never re-sent after a network failure (no duplicate reviews)', async () => {
  const gh = await githubServer({ onReview: () => ({ status: 502, body: { message: 'Bad Gateway' } }) });
  const s = await boot(gh, { githubRetries: 3 });
  try {
    const review = (await call(s.base, '/api/pr/review', { method: 'POST', body: { url: PR_URL } })).json;
    const r = await call(s.base, '/api/pr/post', { method: 'POST', body: { url: PR_URL, review, dryRun: false, confirm: true } });
    assert.equal(r.status, 502);
    assert.equal(gh.seen.filter((x) => x.method === 'POST').length, 1);
  } finally {
    await s.close();
    await gh.close();
  }
});

test('wire: GitHub rejections are explained (own PR, bad token, no permission)', async () => {
  const cases = [
    [{ status: 422, body: { message: 'Unprocessable Entity', errors: ['Can not approve your own pull request'] } }, 422, /own pull request/i],
    [{ status: 401, body: { message: 'Bad credentials' } }, 502, /rejected the token/i],
    [{ status: 403, body: { message: 'Resource not accessible by personal access token' } }, 403, /pull-requests:write/],
  ];
  for (const [forced, status, expected] of cases) {
    const gh = await githubServer({ onReview: () => forced });
    const s = await boot(gh);
    try {
      const review = (await call(s.base, '/api/pr/review', { method: 'POST', body: { url: PR_URL } })).json;
      const r = await call(s.base, '/api/pr/post', { method: 'POST', body: { url: PR_URL, review: { ...review, verdict: 'approve' }, dryRun: false, confirm: true } });
      assert.equal(r.status, status, r.text);
      assert.match(r.json.error, expected);
    } finally {
      await s.close();
      await gh.close();
    }
  }
});

test('wire: a flaky first connection to GitHub is retried transparently', async () => {
  const gh = await githubServer();
  let dropped = 0;
  // a proxy-ish front server that kills the first connection like a ConnectTimeout would
  const front = http.createServer((req, res) => {
    if (dropped++ === 0) return req.socket.destroy();
    const up = http.request(`${gh.url}${req.url}`, { method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    req.pipe(up);
  });
  await new Promise((resolve) => front.listen(0, '127.0.0.1', resolve));
  const s = await boot({ url: `http://127.0.0.1:${front.address().port}` }, { githubRetries: 2 });
  try {
    const r = await call(s.base, '/api/pr/load', { method: 'POST', body: { url: PR_URL } });
    assert.equal(r.status, 200, r.text);
    assert.ok(dropped >= 2);
  } finally {
    await s.close();
    front.closeAllConnections?.();
    await new Promise((resolve) => front.close(resolve));
    await gh.close();
  }
});
