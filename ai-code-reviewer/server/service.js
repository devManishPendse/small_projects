// Application service: the three use-cases behind the HTTP routes (load, review, post).
// Kept separate from Express so the webhook can reuse it.
import { createGitHubClient, createPrLoader, HttpError, parsePrUrl } from './github.js';
import { loadPastedDiff, loadSample } from './sample.js';
import { buildReviewPayload, submitReview } from './post.js';

export function createService({ config, fetchImpl, reviewer }) {
  const getClient = () =>
    createGitHubClient({ token: config.githubToken, apiUrl: config.githubApiUrl, fetchImpl, timeoutMs: config.githubTimeoutMs, retries: config.githubRetries });

  const loader = createPrLoader({
    getClient,
    ttlMs: config.prCacheTtlMs,
    limits: { maxFiles: config.maxFiles, maxDiffBytes: config.maxDiffBytes },
  });

  /** Resolves { sample } | { diff } | { url } to a loaded PR ({ source, pr, files, warnings }). */
  async function resolve(body, { fresh = false } = {}) {
    if (!body || typeof body !== 'object') throw new HttpError(400, 'Send a JSON body.', 'bad_request');
    if (body.sample === true) return loadSample();
    if (typeof body.diff === 'string') return loadPastedDiff(body.diff, { maxBytes: config.maxPastedDiffBytes, title: body.title });
    if (body.url !== undefined) {
      if (typeof body.url !== 'string') throw new HttpError(400, '"url" must be a string.', 'bad_request');
      const ref = parsePrUrl(body.url);
      if (!ref) {
        throw new HttpError(400, 'That is not a GitHub pull request URL. Expected something like https://github.com/owner/repo/pull/123.', 'bad_url');
      }
      return loader(ref, { fresh: fresh || body.fresh === true });
    }
    throw new HttpError(400, 'Provide a GitHub PR URL ("url"), a pasted "diff", or {"sample": true}.', 'bad_request');
  }

  const load = (body) => resolve(body, { fresh: true });

  async function review(body, { signal } = {}) {
    const loaded = await resolve(body);
    const result = await reviewer.review(loaded, { signal });
    return { ...result, warnings: [...result.warnings] };
  }

  /** dryRun !== false -> preview only. A real post needs a token, a real PR and confirm: true. */
  async function post(body) {
    if (!body || typeof body !== 'object') throw new HttpError(400, 'Send a JSON body.', 'bad_request');
    const dryRun = body.dryRun !== false;
    const loaded = await resolve(body);
    const reviewInput = body.review;
    if (reviewInput?.commitId !== undefined && !/^[0-9a-f]{7,64}$/i.test(String(reviewInput.commitId))) {
      throw new HttpError(400, '"review.commitId" must be a commit SHA.', 'bad_request');
    }
    const commitId = loaded.source === 'github' ? loaded.pr.headSha || reviewInput?.commitId || null : reviewInput?.commitId || loaded.pr.headSha || null;

    const built = buildReviewPayload({
      review: reviewInput,
      files: loaded.files,
      commitId,
      mode: reviewer.mode,
      model: reviewer.model,
      maxInline: config.maxInlineComments,
    });

    const stale = Boolean(reviewInput?.commitId && loaded.pr.headSha && reviewInput.commitId !== loaded.pr.headSha && loaded.source === 'github');
    if (stale) built.warnings.push('The pull request has new commits since this review was generated. Reload and re-run the review before posting.');

    const target = loaded.source === 'github' ? { owner: loaded.pr.owner, repo: loaded.pr.repo, number: loaded.pr.number, url: loaded.pr.htmlUrl } : null;
    let blockedReason = null;
    if (loaded.source !== 'github') blockedReason = loaded.source === 'sample' ? 'The sample PR is not a real pull request, so it cannot be posted.' : 'Posting needs a real GitHub pull request URL.';
    else if (!config.githubToken) blockedReason = 'Posting requires GITHUB_TOKEN (with pull-requests:write) in server/.env.';

    if (dryRun) {
      return { dryRun: true, target, payload: built.payload, inline: built.inline, fallback: built.fallback, warnings: built.warnings, event: built.event, canPost: !blockedReason && !stale, blockedReason: blockedReason ?? (stale ? 'Stale review: the PR has new commits.' : null) };
    }

    if (blockedReason) throw new HttpError(blockedReason.startsWith('Posting requires GITHUB_TOKEN') ? 403 : 400, blockedReason, blockedReason.includes('GITHUB_TOKEN') ? 'no_token' : 'not_postable');
    if (body.confirm !== true) throw new HttpError(400, 'Posting must be confirmed explicitly: send "confirm": true after reviewing the dry run.', 'confirm_required');
    if (stale) throw new HttpError(409, 'The pull request has new commits since this review was generated. Reload the PR and run the review again.', 'stale_commit');

    const result = await submitReview(getClient(), loaded.pr, built);
    return { dryRun: false, target, event: built.event, inlineCount: result.degraded ? 0 : built.inline.length, fallbackCount: built.fallback.length, warnings: built.warnings, ...result };
  }

  return { load, review, post, getClient, resolve };
}
