// Minimal GitHub REST client (plain fetch, injectable for tests) + pull-request loader.
import { parseUnifiedDiff } from './diff.js';

export class HttpError extends Error {
  constructor(status, message, code = 'error', extra = {}) {
    super(message);
    this.status = status; // HTTP status we answer our own client with
    this.code = code;
    Object.assign(this, extra);
  }
}

/**
 * Accepts https://github.com/owner/repo/pull/123 (optionally with /files, ?query, #hash),
 * github.com/owner/repo/pull/123 and the shorthand owner/repo#123.
 * Returns { owner, repo, number } or null.
 */
export function parsePrUrl(input) {
  const raw = String(input ?? '').trim();
  if (!raw || raw.length > 300) return null;
  const name = '[A-Za-z0-9_.-]+';

  let m = raw.match(new RegExp(`^(?:https?://)?(?:www\\.)?github\\.com/(${name})/(${name})/pull/(\\d{1,9})(?:[/?#].*)?$`, 'i'));
  if (!m) m = raw.match(new RegExp(`^(${name})/(${name})#(\\d{1,9})$`));
  if (!m) return null;
  const number = Number(m[3]);
  if (!(number > 0)) return null;
  if (m[1] === '.' || m[1] === '..' || m[2] === '.' || m[2] === '..') return null;
  return { owner: m[1], repo: m[2], number };
}

export const prKey = ({ owner, repo, number }) => `${owner}/${repo}#${number}`;

const trimTo = (s, n) => (typeof s === 'string' && s.length > n ? `${s.slice(0, n)}…` : s ?? '');

function resetText(resetHeader) {
  const epoch = Number(resetHeader);
  if (!Number.isFinite(epoch) || epoch <= 0) return 'later';
  const mins = Math.max(1, Math.ceil((epoch * 1000 - Date.now()) / 60000));
  return `in about ${mins} minute${mins === 1 ? '' : 's'}`;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const RETRY_STATUS = new Set([502, 503, 504]);

/**
 * `retries` / `retryDelayMs` only apply to idempotent GET requests: Node's fetch occasionally fails the
 * TCP connect to api.github.com (ConnectTimeoutError, flaky IPv6/NAT paths) although the very next
 * attempt succeeds, and GitHub itself sometimes answers 502/503/504. A POST (posting a review) is never
 * retried, because a retry after an unseen success would publish the review twice.
 */
export function createGitHubClient({
  token = '',
  apiUrl = 'https://api.github.com',
  fetchImpl = globalThis.fetch,
  timeoutMs = 20000,
  retries = 2,
  retryDelayMs = 400,
} = {}) {
  const state = { rateLimit: null };

  async function request(method, path, { body, accept = 'application/vnd.github+json' } = {}) {
    const headers = {
      Accept: accept,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'prpilot-code-reviewer',
    };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    const maxAttempts = method === 'GET' ? Math.max(0, retries) + 1 : 1;
    const startedAt = Date.now();
    let res;
    for (let attempt = 1; ; attempt++) {
      const canRetry = attempt < maxAttempts && Date.now() - startedAt < timeoutMs;
      try {
        res = await fetchImpl(`${apiUrl}${path}`, {
          method,
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (err) {
        if (canRetry) {
          await sleep(retryDelayMs * attempt);
          continue;
        }
        if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
          throw new HttpError(504, 'GitHub did not answer in time. Try again in a moment.', 'github_timeout');
        }
        throw new HttpError(502, 'Could not reach GitHub. Check your internet connection (or use the sample PR / paste a diff).', 'github_unreachable');
      }
      if (canRetry && RETRY_STATUS.has(res.status)) {
        await res.body?.cancel?.().catch(() => {});
        await sleep(retryDelayMs * attempt);
        continue;
      }
      break;
    }

    const remaining = res.headers?.get?.('x-ratelimit-remaining');
    if (remaining != null) {
      state.rateLimit = {
        limit: Number(res.headers.get('x-ratelimit-limit')) || null,
        remaining: Number(remaining),
        reset: Number(res.headers.get('x-ratelimit-reset')) || null,
      };
    }

    if (!res.ok) throw await toError(res, state.rateLimit);
    return res;
  }

  const json = async (method, path, opts) => (await request(method, path, opts)).json();

  return {
    get rateLimit() {
      return state.rateLimit;
    },
    hasToken: Boolean(token),
    getPullRequest: ({ owner, repo, number }) => json('GET', `/repos/${owner}/${repo}/pulls/${number}`),
    async listPullFiles({ owner, repo, number }, maxFiles = 300) {
      const out = [];
      for (let page = 1; out.length < maxFiles && page <= 30; page++) {
        const batch = await json('GET', `/repos/${owner}/${repo}/pulls/${number}/files?per_page=100&page=${page}`);
        out.push(...batch);
        if (batch.length < 100) break;
      }
      return out;
    },
    async getPullDiff({ owner, repo, number }) {
      const res = await request('GET', `/repos/${owner}/${repo}/pulls/${number}`, { accept: 'application/vnd.github.v3.diff' });
      return res.text();
    },
    createReview: ({ owner, repo, number }, payload) => json('POST', `/repos/${owner}/${repo}/pulls/${number}/reviews`, { body: payload }),
  };
}

async function toError(res, rateLimit) {
  let message = '';
  let details;
  try {
    const data = await res.json();
    message = data?.message ?? '';
    details = data?.errors;
  } catch {
    /* body was not JSON */
  }
  const status = res.status;
  const lowered = message.toLowerCase();

  if (status === 401) {
    return new HttpError(502, 'GitHub rejected the token (401 Bad credentials). Check GITHUB_TOKEN in server/.env.', 'bad_token');
  }
  if ((status === 403 || status === 429) && (rateLimit?.remaining === 0 || lowered.includes('rate limit'))) {
    return new HttpError(
      429,
      `GitHub API rate limit reached (resets ${resetText(rateLimit?.reset)}). Add a GITHUB_TOKEN to raise the limit from 60 to 5,000 requests/hour.`,
      'rate_limited',
    );
  }
  if (status === 403) {
    return new HttpError(
      403,
      `GitHub refused the request (403): ${message || 'forbidden'}. The token may lack access to this repository or the pull-requests:write permission.`,
      'forbidden',
    );
  }
  if (status === 404) {
    return new HttpError(
      404,
      'Pull request not found. Check the URL - and if the repository is private, set GITHUB_TOKEN with access to it.',
      'not_found',
    );
  }
  if (status === 406 || (status === 422 && /diff|too large|exceed/i.test(message))) {
    return new HttpError(502, 'GitHub could not produce the full diff (it is too large).', 'diff_too_large');
  }
  if (status === 422) {
    const detail = Array.isArray(details) && details.length ? ` ${JSON.stringify(details).slice(0, 300)}` : '';
    return new HttpError(422, `GitHub rejected the request (422): ${message || 'unprocessable'}.${detail}`, 'unprocessable', { githubMessage: message, githubErrors: details });
  }
  return new HttpError(502, `GitHub returned an unexpected error (${status})${message ? `: ${message}` : ''}.`, 'github_error');
}

// ---------------------------------------------------------------------------------------------
// Loading a pull request: metadata + file list + unified diff
// ---------------------------------------------------------------------------------------------

/** Rebuilds a unified diff from the `patch` field of GitHub's changed-files list. */
export function diffFromFilePatches(files) {
  const parts = [];
  for (const f of files) {
    const oldName = f.previous_filename || f.filename;
    const lines = [`diff --git a/${oldName} b/${f.filename}`];
    if (f.status === 'added') lines.push('new file mode 100644');
    if (f.status === 'removed') lines.push('deleted file mode 100644');
    if (f.status === 'renamed') {
      lines.push('similarity index 90%', `rename from ${oldName}`, `rename to ${f.filename}`);
    }
    if (f.patch) {
      lines.push(f.status === 'added' ? '--- /dev/null' : `--- a/${oldName}`);
      lines.push(f.status === 'removed' ? '+++ /dev/null' : `+++ b/${f.filename}`);
      lines.push(f.patch);
    }
    parts.push(lines.join('\n'));
  }
  return `${parts.join('\n')}\n`;
}

function cutDiff(text, maxBytes) {
  if (Buffer.byteLength(text) <= maxBytes) return { text, truncated: false };
  const head = text.slice(0, maxBytes);
  const idx = head.lastIndexOf('\ndiff --git ');
  return { text: `${idx > 0 ? head.slice(0, idx) : head}\n`, truncated: true };
}

export function summarizePr(pr, ref) {
  return {
    owner: ref.owner,
    repo: ref.repo,
    number: ref.number,
    title: trimTo(pr.title, 300),
    body: trimTo(pr.body ?? '', 4000),
    state: pr.merged ? 'merged' : pr.state,
    draft: Boolean(pr.draft),
    author: { login: pr.user?.login ?? 'unknown' },
    baseRef: pr.base?.ref ?? '',
    headRef: pr.head?.ref ?? '',
    headSha: pr.head?.sha ?? '',
    additions: pr.additions ?? 0,
    deletions: pr.deletions ?? 0,
    changedFiles: pr.changed_files ?? 0,
    commits: pr.commits ?? 0,
    htmlUrl: pr.html_url ?? `https://github.com/${ref.owner}/${ref.repo}/pull/${ref.number}`,
    createdAt: pr.created_at ?? null,
    labels: (pr.labels ?? []).map((l) => l.name).filter(Boolean).slice(0, 8),
  };
}

export function rateLimitWarnings(client) {
  const warnings = [];
  const rl = client.rateLimit;
  if (!client.hasToken) {
    const left = rl ? ` (${rl.remaining} of ${rl.limit} left this hour)` : '';
    warnings.push({
      level: rl && rl.remaining < 10 ? 'warn' : 'info',
      message: `No GITHUB_TOKEN set: public repositories only, limited to 60 GitHub API requests per hour${left}. Add a token to server/.env for private repos and higher limits.`,
    });
  } else if (rl && rl.remaining < 100) {
    warnings.push({ level: 'warn', message: `GitHub API quota is running low (${rl.remaining} requests left, resets ${resetText(rl.reset)}).` });
  }
  return warnings;
}

export async function loadPullRequest(client, ref, { maxFiles = 300, maxDiffBytes = 3 * 1024 * 1024 } = {}) {
  const prRaw = await client.getPullRequest(ref);
  const warnings = [];

  const [apiFiles, diffResult] = await Promise.all([
    client.listPullFiles(ref, maxFiles + 1),
    client.getPullDiff(ref).then(
      (text) => ({ text }),
      (err) => {
        if (err?.code === 'diff_too_large') return { text: null };
        throw err;
      },
    ),
  ]);

  let diffText = diffResult.text;
  if (diffText == null) {
    diffText = diffFromFilePatches(apiFiles);
    warnings.push({ level: 'warn', message: 'GitHub could not return the full diff, so it was rebuilt from per-file patches. Very large files may be missing.' });
  }
  const cut = cutDiff(diffText, maxDiffBytes);
  if (cut.truncated) warnings.push({ level: 'warn', message: `The diff is larger than ${Math.round(maxDiffBytes / 1024)} KB; later files were left out.` });

  let files = parseUnifiedDiff(cut.text);

  // enrich with the REST file list (blob links) and add files whose patch GitHub omitted
  const byName = new Map(apiFiles.map((f) => [f.filename, f]));
  for (const f of files) {
    const meta = byName.get(f.path);
    if (meta?.blob_url) f.blobUrl = meta.blob_url;
  }
  const known = new Set(files.map((f) => f.path));
  for (const meta of apiFiles) {
    if (known.has(meta.filename)) continue;
    files.push({
      oldPath: meta.previous_filename ?? meta.filename,
      newPath: meta.status === 'removed' ? null : meta.filename,
      path: meta.filename,
      status: { removed: 'deleted' }[meta.status] ?? (['added', 'renamed', 'copied'].includes(meta.status) ? meta.status : 'modified'),
      binary: false,
      similarity: null,
      additions: meta.additions ?? 0,
      deletions: meta.deletions ?? 0,
      hunks: [],
      warnings: [],
      patchOmitted: true,
      blobUrl: meta.blob_url,
    });
  }

  if (files.length > maxFiles) {
    warnings.push({ level: 'warn', message: `This PR changes ${files.length} files. Only the first ${maxFiles} are shown and reviewed.` });
    files = files.slice(0, maxFiles);
  }

  warnings.push(...rateLimitWarnings(client));
  return {
    source: 'github',
    pr: summarizePr(prRaw, ref),
    files,
    warnings,
    rateLimit: client.rateLimit,
  };
}

/** Small TTL cache so "load" followed by "review" and "post" do not hit GitHub three times. */
export function createPrLoader({ getClient, ttlMs = 60000, limits }) {
  const cache = new Map();
  return async function load(ref, { fresh = false } = {}) {
    const key = prKey(ref);
    const hit = cache.get(key);
    if (!fresh && hit && Date.now() - hit.at < ttlMs) return hit.value;
    const value = await loadPullRequest(getClient(), ref, limits);
    if (ttlMs > 0) {
      cache.set(key, { at: Date.now(), value });
      if (cache.size > 50) cache.delete(cache.keys().next().value);
    }
    return value;
  };
}
