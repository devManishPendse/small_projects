// Picks the review engine (Claude when a key is configured, otherwise the offline heuristics)
// and returns one uniform result shape.
import { hasApiKey } from '../config.js';
import { createClaudeCaller, friendlyError, ReviewError } from '../llm.js';
import { HttpError } from '../github.js';
import { buildStats } from './common.js';
import { heuristicReview } from './heuristics.js';
import { reviewWithClaude } from './claude.js';

export function createReviewer(config, { client } = {}) {
  const live = hasApiKey(config) || Boolean(client);
  const call = live ? createClaudeCaller(config, client) : null;

  return {
    mode: live ? 'claude' : 'demo',
    model: live ? config.model : null,

    /** @param {{pr: object, files: object[], source: string}} loaded */
    async review(loaded, { signal } = {}) {
      const { pr, files, source } = loaded;
      const base = {
        mode: live ? 'claude' : 'demo',
        model: live ? config.model : null,
        source,
        commitId: pr?.headSha || null,
        generatedAt: new Date().toISOString(),
      };

      if (!files.some((f) => f.hunks.length)) {
        throw new HttpError(422, 'This diff contains no text changes to review.', 'nothing_to_review');
      }

      if (!live) {
        const r = heuristicReview({ pr, files });
        return { ...base, verdict: r.verdict, summary: r.summary, findings: r.findings, stats: buildStats(r.findings), warnings: [], truncated: false };
      }

      try {
        const r = await reviewWithClaude({ pr, files, config, call, signal });
        return { ...base, verdict: r.verdict, summary: r.summary, findings: r.findings, stats: buildStats(r.findings), warnings: r.warnings, truncated: r.truncated, usage: r.usage };
      } catch (err) {
        if (signal?.aborted) throw err;
        if (!(err instanceof HttpError) && !(err instanceof ReviewError)) console.error('[review] Claude call failed:', err?.status ?? '', err?.name ?? 'Error');
        throw err instanceof HttpError ? err : new ReviewError(friendlyError(err), 'claude_error', err?.status === 429 ? 429 : 502);
      }
    },
  };
}
