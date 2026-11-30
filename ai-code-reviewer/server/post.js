// Builds the payload for POST /repos/{owner}/{repo}/pulls/{number}/reviews and (optionally) sends it.
//
// Inline comments use GitHub's `line` + `side` parameters (side RIGHT = new file). Before a finding
// becomes an inline comment we verify with the diff index that the line really is part of the diff;
// anything else is folded into the review body so GitHub never rejects the whole review.
import { findFile, mapLineToPosition } from './diff.js';
import { CATEGORIES, SEVERITIES, VERDICTS } from './review/common.js';
import { HttpError } from './github.js';

export const EVENTS = { approve: 'APPROVE', request_changes: 'REQUEST_CHANGES', comment: 'COMMENT' };
const BADGE = { blocker: '\u{1F6D1} Blocker', major: '\u{1F7E0} Major', minor: '\u{1F7E1} Minor', nit: '⚪ Nit' };
const MAX_BODY = 60000;

const clip = (v, n) => {
  const s = String(v ?? '');
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
};

/** Validates + normalises the review object sent by the client. Throws HttpError(400). */
export function sanitizeReview(review) {
  if (!review || typeof review !== 'object') throw new HttpError(400, 'Missing "review" object.', 'bad_request');
  if (!VERDICTS.includes(review.verdict)) throw new HttpError(400, `"review.verdict" must be one of: ${VERDICTS.join(', ')}.`, 'bad_request');
  if (review.summary !== undefined && typeof review.summary !== 'string') throw new HttpError(400, '"review.summary" must be a string.', 'bad_request');
  const findings = review.findings ?? [];
  if (!Array.isArray(findings)) throw new HttpError(400, '"review.findings" must be an array.', 'bad_request');
  if (findings.length > 200) throw new HttpError(400, 'Too many findings (max 200).', 'bad_request');

  const clean = [];
  findings.forEach((f, i) => {
    if (!f || typeof f !== 'object') throw new HttpError(400, `Finding #${i + 1} is not an object.`, 'bad_request');
    const line = Number.parseInt(f.line, 10);
    if (typeof f.file !== 'string' || !f.file || !Number.isInteger(line) || line < 1) {
      throw new HttpError(400, `Finding #${i + 1} needs a "file" and a positive integer "line".`, 'bad_request');
    }
    if (f.included === false) return; // unchecked in the UI
    clean.push({
      id: String(f.id ?? `f${i + 1}`).slice(0, 20),
      severity: SEVERITIES.includes(f.severity) ? f.severity : 'minor',
      category: CATEGORIES.includes(f.category) ? f.category : 'readability',
      file: clip(f.file, 500),
      line,
      title: clip(f.title || 'Finding', 200),
      explanation: clip(f.explanation, 3000),
      suggestion: typeof f.suggestion === 'string' && !f.suggestion.includes('```') ? clip(f.suggestion, 3000) : null,
    });
  });
  return { verdict: review.verdict, summary: clip(review.summary ?? '', 20000).trim(), findings: clean };
}

export function commentBody(f, { inline }) {
  const parts = [`**${BADGE[f.severity]}** · \`${f.category}\` — ${f.title}`];
  if (f.explanation) parts.push('', f.explanation);
  if (f.suggestion !== null && f.suggestion !== undefined) {
    if (inline) {
      // an empty suggestion block removes the commented line
      parts.push('', '```suggestion', ...(f.suggestion === '' ? [] : [f.suggestion]), '```');
    } else if (f.suggestion !== '') {
      parts.push('', 'Suggested replacement:', '', '```', f.suggestion, '```');
    } else {
      parts.push('', '_Suggestion: remove this line._');
    }
  }
  return parts.join('\n');
}

function footer({ mode, model }) {
  return `\n\n---\n<sub>Reviewed by PRPilot · ${mode === 'claude' ? `Claude (${model})` : 'demo-mode heuristics'} · findings are suggestions, please use your judgement.</sub>`;
}

/**
 * @returns {{payload: object, inline: object[], fallback: object[], warnings: string[], event: string}}
 */
export function buildReviewPayload({ review, files, commitId, mode = 'demo', model = null, maxInline = 50 }) {
  const clean = sanitizeReview(review);
  const inline = [];
  const fallback = [];

  for (const f of clean.findings) {
    const file = findFile(files, f.file);
    const position = file ? mapLineToPosition(file, f.line, 'RIGHT') : null;
    if (!file) {
      fallback.push({ findingId: f.id, path: f.file, line: f.line, severity: f.severity, reason: 'File is not part of this pull request diff.', body: commentBody(f, { inline: false }), title: f.title });
    } else if (position === null) {
      fallback.push({ findingId: f.id, path: f.file, line: f.line, severity: f.severity, reason: `Line ${f.line} is not in the diff, so GitHub cannot attach an inline comment there.`, body: commentBody(f, { inline: false }), title: f.title });
    } else if (inline.length >= maxInline) {
      fallback.push({ findingId: f.id, path: f.file, line: f.line, severity: f.severity, reason: `More than ${maxInline} inline comments; the rest go into the review body.`, body: commentBody(f, { inline: false }), title: f.title });
    } else {
      inline.push({ findingId: f.id, path: file.path, line: f.line, side: 'RIGHT', position, severity: f.severity, title: f.title, body: commentBody(f, { inline: true }) });
    }
  }

  let body = clean.summary || 'Automated review by PRPilot.';
  if (fallback.length) {
    body += '\n\n### Additional findings\n\nThese could not be attached to a changed line:\n';
    for (const f of fallback) body += `\n<details><summary><code>${f.path}:${f.line}</code> — ${f.title}</summary>\n\n${f.body}\n\n</details>\n`;
  }
  body = clip(body + footer({ mode, model }), MAX_BODY);

  const payload = {
    ...(commitId ? { commit_id: commitId } : {}),
    body,
    event: EVENTS[clean.verdict],
    comments: inline.map(({ path, line, side, body: b }) => ({ path, line, side, body: b })),
  };

  const warnings = [];
  const heavy = clean.findings.filter((f) => f.severity === 'blocker' || f.severity === 'major').length;
  if (clean.verdict === 'approve' && heavy) warnings.push(`You are approving while ${heavy} blocker/major finding${heavy === 1 ? ' is' : 's are'} included in the review.`);
  if (clean.verdict === 'request_changes' && !heavy) warnings.push('You are requesting changes but no blocker or major finding is included.');
  if (!commitId) warnings.push('No commit SHA is known, so GitHub will attach the review to the latest commit.');

  return { payload, inline, fallback, warnings, event: payload.event };
}

/** Sends the review. If GitHub rejects inline comments (422), retries once with everything in the body. */
export async function submitReview(client, ref, built) {
  try {
    const res = await client.createReview(ref, built.payload);
    return toResult(res, false);
  } catch (err) {
    if (err?.code === 'unprocessable') {
      const msg = `${err.githubMessage ?? ''} ${JSON.stringify(err.githubErrors ?? '')} ${err.message}`;
      if (/own pull request/i.test(msg)) {
        throw new HttpError(422, 'GitHub does not let you approve or request changes on your own pull request. Switch the verdict to "Comment" and try again.', 'own_pr');
      }
      if (/commit_id|\bsha\b|commit/i.test(msg) && !/line|position|path/i.test(msg)) {
        throw new HttpError(409, 'The pull request has new commits since this review was generated. Reload the PR and run the review again.', 'stale_commit');
      }
      if (built.payload.comments.length) {
        const folded = [built.payload.body, '', '### Inline findings', ''];
        for (const c of built.inline) folded.push(`<details><summary><code>${c.path}:${c.line}</code> — ${c.title}</summary>\n\n${c.body}\n\n</details>\n`);
        const degraded = { ...built.payload, body: clip(folded.join('\n'), MAX_BODY), comments: [] };
        const res = await client.createReview(ref, degraded);
        return toResult(res, true);
      }
    }
    throw err;
  }
}

function toResult(res, degraded) {
  return { posted: true, degraded, reviewId: res?.id ?? null, htmlUrl: res?.html_url ?? null, state: res?.state ?? null };
}
