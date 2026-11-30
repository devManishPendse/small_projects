// POST /api/webhook - GitHub "pull_request" webhook (opened / synchronize / reopened / ready_for_review).
// Disabled unless GITHUB_WEBHOOK_SECRET is set. The X-Hub-Signature-256 HMAC is verified against the
// raw request body before anything else happens.
import crypto from 'node:crypto';
import { safeEqual } from './security.js';
import { buildReviewPayload, submitReview } from './post.js';
import { HttpError } from './github.js';

export function signBody(secret, rawBody) {
  return `sha256=${crypto.createHmac('sha256', secret).update(rawBody).digest('hex')}`;
}

export function verifySignature(secret, rawBody, header) {
  if (!secret || !header || !rawBody) return false;
  return safeEqual(signBody(secret, rawBody), header);
}

const ACTIONS = new Set(['opened', 'synchronize', 'reopened', 'ready_for_review']);

export function createWebhook({ config, service, reviewer }) {
  const events = []; // newest first, in memory only
  const inflight = new Set();
  const pending = new Set();

  const record = (e) => {
    events.unshift(e);
    if (events.length > 20) events.pop();
    return e;
  };

  async function process(event, ref, htmlUrl) {
    try {
      const loaded = await service.resolve({ url: htmlUrl }, { fresh: true });
      const result = await reviewer.review(loaded);
      event.verdict = result.verdict;
      event.counts = result.stats.bySeverity;
      event.mode = result.mode;
      if (config.webhookAutoPost && config.githubToken) {
        // a bot never approves or blocks on its own: always a plain COMMENT review
        const built = buildReviewPayload({
          review: { verdict: 'comment', summary: result.summary, findings: result.findings },
          files: loaded.files,
          commitId: loaded.pr.headSha,
          mode: result.mode,
          model: result.model,
          maxInline: config.maxInlineComments,
        });
        const posted = await submitReview(service.getClient(), loaded.pr, built);
        event.posted = true;
        event.reviewUrl = posted.htmlUrl;
      }
      event.status = 'done';
    } catch (err) {
      event.status = 'error';
      event.error = err instanceof HttpError ? err.message : 'Review failed.';
    } finally {
      inflight.delete(`${ref.owner}/${ref.repo}#${ref.number}`);
    }
  }

  async function handler(req, res) {
    if (!config.webhookSecret) {
      return res.status(404).json({ error: 'Webhook is disabled. Set GITHUB_WEBHOOK_SECRET in server/.env to enable it.', code: 'webhook_disabled' });
    }
    if (!verifySignature(config.webhookSecret, req.rawBody, req.get('x-hub-signature-256'))) {
      return res.status(401).json({ error: 'Invalid signature.', code: 'bad_signature' });
    }

    const name = req.get('x-github-event');
    if (name === 'ping') return res.json({ ok: true, pong: true });
    if (name !== 'pull_request') return res.json({ ok: true, ignored: true, reason: `Event "${name}" is not handled.` });

    const body = req.body ?? {};
    const pr = body.pull_request;
    const repo = body.repository;
    if (!pr?.number || !repo?.name || !repo?.owner?.login) {
      return res.status(400).json({ error: 'Malformed pull_request payload.', code: 'bad_payload' });
    }
    if (!ACTIONS.has(body.action)) return res.json({ ok: true, ignored: true, reason: `Action "${body.action}" is not handled.` });
    if (pr.draft && body.action !== 'ready_for_review') return res.json({ ok: true, ignored: true, reason: 'Draft pull request.' });

    const ref = { owner: repo.owner.login, repo: repo.name, number: pr.number };
    const key = `${ref.owner}/${ref.repo}#${ref.number}`;
    if (inflight.has(key)) return res.status(202).json({ ok: true, accepted: false, reason: 'A review of this pull request is already running.' });
    inflight.add(key);

    const event = record({
      id: req.get('x-github-delivery') ?? crypto.randomUUID(),
      receivedAt: new Date().toISOString(),
      repo: `${ref.owner}/${ref.repo}`,
      number: ref.number,
      action: body.action,
      status: 'reviewing',
      posted: false,
    });
    const job = process(event, ref, `https://github.com/${ref.owner}/${ref.repo}/pull/${ref.number}`);
    pending.add(job);
    job.finally(() => pending.delete(job));
    return res.status(202).json({ ok: true, accepted: true, id: event.id });
  }

  return {
    handler,
    listEvents: (_req, res) => {
      if (!config.webhookSecret) return res.status(404).json({ error: 'Webhook is disabled.', code: 'webhook_disabled' });
      res.json({ events });
    },
    idle: () => Promise.allSettled([...pending]),
  };
}
