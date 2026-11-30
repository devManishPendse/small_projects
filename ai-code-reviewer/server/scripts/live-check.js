#!/usr/bin/env node
// Live connectivity check for the two integrations that the automated tests can only simulate.
//
//   npm run check:live                                  # Claude call + GitHub reachability/token check
//   npm run check:live -- owner/repo#12                 # + load that PR and show the review payload (dry run)
//   npm run check:live -- owner/repo#12 --post          # + REALLY post one COMMENT review (use a throwaway PR!)
//
// Reads server/.env like the server does. Never prints keys. Exit code 1 if a configured check fails.
import 'dotenv/config';
import { loadConfig, hasApiKey } from '../config.js';
import { createClaudeCaller, parseJsonMessage, friendlyError } from '../llm.js';
import { createGitHubClient, loadPullRequest, parsePrUrl, HttpError } from '../github.js';
import { buildReviewPayload, submitReview } from '../post.js';

const args = process.argv.slice(2);
const target = args.find((a) => !a.startsWith('--'));
const doPost = args.includes('--post');
const config = loadConfig();
let failed = false;
const ok = (m) => console.log(`  [ok]   ${m}`);
const skip = (m) => console.log(`  [skip] ${m}`);
const fail = (m) => { failed = true; console.log(`  [FAIL] ${m}`); };

console.log('\nClaude');
if (!hasApiKey(config)) {
  skip('no ANTHROPIC_API_KEY in server/.env (the app runs in demo mode)');
} else {
  try {
    const call = createClaudeCaller(config);
    const schema = { type: 'object', additionalProperties: false, properties: { pong: { type: 'boolean' } }, required: ['pong'] };
    const message = await call({
      model: config.model,
      max_tokens: 2000,
      output_config: { effort: 'low', format: { type: 'json_schema', schema } },
      messages: [{ role: 'user', content: 'Return {"pong": true}.' }],
    });
    const out = parseJsonMessage(message);
    const fallback = (message.content ?? []).some((b) => b.type === 'fallback');
    ok(`${config.model} answered (stop_reason=${message.stop_reason}, ${message.usage?.input_tokens} in / ${message.usage?.output_tokens} out tokens, fallback used: ${fallback}), structured output ${out?.pong === true ? 'valid' : 'UNEXPECTED'}`);
    if (out?.pong !== true) fail('structured output did not match the schema');
  } catch (err) {
    fail(friendlyError(err));
  }
}

console.log('\nGitHub');
const gh = createGitHubClient({ token: config.githubToken, apiUrl: config.githubApiUrl, timeoutMs: config.githubTimeoutMs, retries: config.githubRetries });
try {
  const res = await fetch(`${config.githubApiUrl}/rate_limit`, { headers: { 'User-Agent': 'prpilot-code-reviewer', ...(config.githubToken ? { Authorization: `Bearer ${config.githubToken}` } : {}) }, signal: AbortSignal.timeout(config.githubTimeoutMs) });
  const body = await res.json();
  if (res.status === 401) fail('GitHub rejected GITHUB_TOKEN (401 Bad credentials)');
  else ok(`api reachable, ${config.githubToken ? 'token accepted' : 'no token (public repos only)'}, core quota ${body?.resources?.core?.remaining}/${body?.resources?.core?.limit}`);
} catch {
  fail('could not reach the GitHub API (network, proxy or firewall)');
}

if (target) {
  const ref = parsePrUrl(target);
  console.log(`\nPull request ${target}`);
  if (!ref) {
    fail('not a PR reference. Use owner/repo#123 or a pull request URL.');
  } else {
    try {
      const loaded = await loadPullRequest(gh, ref, { maxFiles: config.maxFiles, maxDiffBytes: config.maxDiffBytes });
      ok(`loaded "${loaded.pr.title}" (${loaded.files.length} files, head ${loaded.pr.headSha.slice(0, 7)}, state ${loaded.pr.state})`);
      const firstAdd = loaded.files.flatMap((f) => f.hunks.flatMap((h) => h.lines.filter((l) => l.type === 'add').map((l) => ({ file: f.path, line: l.newNo })))).at(0);
      if (!firstAdd) {
        skip('the PR has no added line to attach a test comment to');
      } else {
        const review = { verdict: 'comment', summary: 'PRPilot connectivity test. Please ignore (and dismiss) this review.', findings: [{ id: 't1', severity: 'nit', category: 'style', title: 'PRPilot connectivity test', explanation: 'This inline comment only checks that posting works.', suggestion: null, ...firstAdd }] };
        const built = buildReviewPayload({ review, files: loaded.files, commitId: loaded.pr.headSha, mode: hasApiKey(config) ? 'claude' : 'demo', model: config.model });
        ok(`dry run: payload has ${built.inline.length} inline comment(s), event ${built.event}`);
        if (!doPost) skip('not posting (add --post to send this review to the PR for real)');
        else if (!config.githubToken) fail('--post needs GITHUB_TOKEN with pull-requests:write');
        else {
          try {
            const r = await submitReview(gh, ref, built);
            ok(`posted${r.degraded ? ' (inline comments were folded into the body)' : ''}: ${r.htmlUrl ?? r.reviewId}`);
          } catch (err) {
            fail(err instanceof HttpError ? err.message : 'posting failed');
          }
        }
      }
    } catch (err) {
      fail(err instanceof HttpError ? err.message : 'loading the PR failed');
    }
  }
}

console.log(failed ? '\nSome checks failed.\n' : '\nAll configured checks passed.\n');
process.exit(failed ? 1 : 0);
