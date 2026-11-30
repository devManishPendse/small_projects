// The bundled sample PR (docs/sample.diff + docs/sample-pr.json) and pasted-diff loading.
// Both work completely offline.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseUnifiedDiff, diffStats } from './diff.js';
import { HttpError } from './github.js';

const docs = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../docs');

let cached;

export function loadSample() {
  if (!cached) {
    const diff = fs.readFileSync(path.join(docs, 'sample.diff'), 'utf8');
    const meta = JSON.parse(fs.readFileSync(path.join(docs, 'sample-pr.json'), 'utf8'));
    const files = parseUnifiedDiff(diff);
    const stats = diffStats(files);
    cached = {
      source: 'sample',
      pr: { ...meta, additions: stats.additions, deletions: stats.deletions, changedFiles: stats.files },
      files,
      warnings: [{ level: 'info', message: 'This is the bundled sample pull request (a fictional "orders-api" change). It works offline; posting is disabled for it, but you can still preview the review payload.' }],
      rateLimit: null,
    };
  }
  // keep the sample looking fresh: "opened 3 hours ago"
  return { ...cached, pr: { ...cached.pr, createdAt: new Date(Date.now() - 3 * 3600 * 1000).toISOString() } };
}

export function loadPastedDiff(diff, { maxBytes, title } = {}) {
  if (typeof diff !== 'string' || !diff.trim()) throw new HttpError(400, 'The pasted diff is empty.', 'bad_request');
  if (maxBytes && Buffer.byteLength(diff) > maxBytes) {
    throw new HttpError(413, `The pasted diff is too large (limit ${Math.round(maxBytes / 1024)} KB).`, 'too_large');
  }
  const files = parseUnifiedDiff(diff);
  if (!files.length) {
    throw new HttpError(400, 'That does not look like a unified diff. Paste the output of `git diff` or a GitHub ".diff" file.', 'bad_diff');
  }
  const stats = diffStats(files);
  return {
    source: 'diff',
    pr: {
      owner: null,
      repo: null,
      number: null,
      title: String(title || 'Pasted diff').slice(0, 200),
      body: '',
      state: 'open',
      draft: false,
      author: { login: 'you' },
      baseRef: 'base',
      headRef: 'pasted-diff',
      headSha: '',
      additions: stats.additions,
      deletions: stats.deletions,
      changedFiles: stats.files,
      commits: 0,
      htmlUrl: null,
      createdAt: null,
      labels: [],
    },
    files,
    warnings: [{ level: 'info', message: 'Reviewing a pasted diff. You can preview the review, but posting needs a real pull request URL.' }],
    rateLimit: null,
  };
}
