import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../config.js';
import { parseUnifiedDiff } from '../diff.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const SAMPLE_DIFF = fs.readFileSync(path.join(here, '../../docs/sample.diff'), 'utf8');

/** An isolated config: demo mode (no key), no token, no rate limit, unless overridden. */
export const testConfig = (over = {}) => ({ ...loadConfig({ NODE_ENV: 'test' }), prCacheTtlMs: 0, ...over });

export async function serve(app) {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, close: () => new Promise((resolve) => server.close(resolve)) };
}

export async function call(base, route, { method = 'GET', body, headers = {}, raw } = {}) {
  const res = await fetch(base + route, {
    method,
    headers: { ...(body !== undefined && !raw ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not json */
  }
  return { status: res.status, headers: res.headers, json, text };
}

/** Builds a fake GitHub REST API (as a fetch function) serving the sample diff as PR acme/shop#7. */
export function fakeGitHub({ diff = SAMPLE_DIFF, prOverrides = {}, reviewResponses = [], rateRemaining = '4990', failDiff = null } = {}) {
  const calls = [];
  const parsed = parseUnifiedDiff(diff);
  const apiFiles = parsed.map((f) => ({
    filename: f.path,
    previous_filename: f.status === 'renamed' ? f.oldPath : undefined,
    status: { deleted: 'removed' }[f.status] ?? f.status,
    additions: f.additions,
    deletions: f.deletions,
    changes: f.additions + f.deletions,
    blob_url: `https://github.com/acme/shop/blob/abc/${f.path}`,
    patch: f.binary ? undefined : f.hunks.map((h) => [h.header, ...h.lines.map((l) => ({ add: '+', del: '-', context: ' ' })[l.type] + l.text)].join('\n')).join('\n'),
  }));
  const pr = {
    number: 7,
    title: 'Add search',
    body: 'Adds search.',
    state: 'open',
    merged: false,
    draft: false,
    user: { login: 'dev1' },
    base: { ref: 'main' },
    head: { ref: 'feat/search', sha: 'a'.repeat(40) },
    additions: 10,
    deletions: 2,
    changed_files: parsed.length,
    commits: 2,
    html_url: 'https://github.com/acme/shop/pull/7',
    labels: [{ name: 'feature' }],
    ...prOverrides,
  };

  const reply = (status, body, extra = {}) =>
    new Response(typeof body === 'string' ? body : JSON.stringify(body), {
      status,
      headers: { 'x-ratelimit-limit': '5000', 'x-ratelimit-remaining': rateRemaining, 'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 600), ...extra },
    });

  async function fetchImpl(url, init = {}) {
    const u = new URL(url);
    const accept = init.headers?.Accept ?? '';
    calls.push({ method: init.method ?? 'GET', path: u.pathname + u.search, accept, auth: init.headers?.Authorization, body: init.body ? JSON.parse(init.body) : undefined });
    const m = u.pathname.match(/^\/repos\/([^/]+)\/([^/]+)\/pulls\/(\d+)(\/files|\/reviews)?$/);
    if (!m || m[1] !== 'acme' || m[2] !== 'shop' || m[3] !== '7') return reply(404, { message: 'Not Found' });
    if (m[4] === '/files') {
      const page = Number(u.searchParams.get('page') || 1);
      return reply(200, apiFiles.slice((page - 1) * 100, page * 100));
    }
    if (m[4] === '/reviews' && init.method === 'POST') {
      const next = reviewResponses.shift();
      if (next) return reply(next.status, next.body);
      return reply(200, { id: 991, state: 'COMMENTED', html_url: 'https://github.com/acme/shop/pull/7#pullrequestreview-991' });
    }
    if (accept.includes('diff')) {
      if (failDiff) return reply(failDiff.status, failDiff.body);
      return reply(200, diff);
    }
    return reply(200, pr);
  }
  return { fetch: fetchImpl, calls, pr, apiFiles };
}
