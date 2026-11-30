# ✈️ PRPilot — AI Code Reviewer for GitHub Pull Requests

Paste a pull request URL and get severity-ranked findings anchored to the exact changed lines, then preview and post the review to GitHub — dry run first, explicit confirmation second.

![Node 20.19+](https://img.shields.io/badge/node-%3E%3D20.19-339933?logo=node.js&logoColor=white)
![React 18](https://img.shields.io/badge/react-18-61dafb?logo=react&logoColor=black)
![Express 4](https://img.shields.io/badge/express-4-000000?logo=express&logoColor=white)
![License: MIT](https://img.shields.io/badge/license-MIT-blue)
![Claude-powered](https://img.shields.io/badge/Claude-powered-d97757)
![Works offline in demo mode](https://img.shields.io/badge/demo%20mode-works%20offline-4256c9)

![PRPilot — PR header, file tree with finding counts, verdict and review summary](docs/screenshot.png)

| Inline findings in the diff | Dry-run preview before posting |
|---|---|
| ![Unified diff with inline finding annotations](docs/screenshot-diff.png) | ![Dry-run review payload dialog](docs/screenshot-post.png) |
| **Dark theme** | **Mobile (390 px)** |
| ![Dark theme](docs/screenshot-dark.png) | <img src="docs/screenshot-mobile.png" alt="Mobile layout" width="260"> |

## Why this project

Code review is where most teams lose days: a pull request waits for a human, the human skims a 600-line diff, and the obvious mistakes (a committed secret, SQL built with `+`, a swallowed exception) are found late or not at all. PRPilot reads the diff first, ranks what matters, and pins every finding to a real line — and because a bot that spams a PR is worse than no bot, nothing is posted until you have seen the exact payload.

It demonstrates a complete full-stack AI product: a hand-built unified-diff parser with GitHub's line-to-position mapping, schema-constrained LLM output that is *validated against the diff* before it is trusted, a safe write path to a third-party API (dry run → explicit confirm → graceful fallback), HMAC-verified webhooks, and an offline demo engine so the whole app is usable without any key.

## Features

- **Load any GitHub PR by URL** (`https://github.com/owner/repo/pull/123`, `owner/repo#123` also works): metadata, changed files and the unified diff come from the GitHub REST API. Public repos need no token; the UI warns about the 60 requests/hour unauthenticated limit.
- **Findings with structure**: severity (`blocker` / `major` / `minor` / `nit`), category (`bug`, `security`, `performance`, `readability`, `tests`, `style`), file, line on the **new** side, title, explanation and an optional one-line fix rendered as a GitHub ```` ```suggestion ```` block.
- **Findings are validated against the diff**: anything pointing at a file or line that is not in the diff is dropped, so a posted review can never be rejected for a bad anchor.
- **Real diff viewer** (built from scratch): line numbers for both sides, add/delete colouring, collapsible files, hunk headers, renames, binary and "no newline at end of file" handling, inline finding cards anchored under their line.
- **PR header card, file tree with per-file finding counts, filters** by severity and category, "only files with findings".
- **Verdict + assessment**: Approve / Request changes / Comment (suggested by the reviewer, editable), editable overall assessment, per-finding **include / exclude** checkboxes.
- **"Post review to GitHub" flow**: a **dry-run preview** shows the exact `POST …/pulls/{n}/reviews` payload (event, body, every inline comment with `line` + `side` and its diff position, and the findings that had to fall back into the review body) → explicit confirm → post. Posting is **disabled** unless `GITHUB_TOKEN` is set and the PR is real.
- **Optional webhook** (`POST /api/webhook`) for `pull_request` opened/synchronize/reopened with `X-Hub-Signature-256` verification — disabled unless `GITHUB_WEBHOOK_SECRET` is set — plus a ready-to-copy [GitHub Actions workflow](docs/github-action-example.yml).
- **Demo mode** (no API key, no network needed): a bundled sample PR and a heuristic reviewer that reads *your actual diff* (console.log/debugger, TODO/FIXME, secrets, eval/innerHTML, SQL concatenation, `==`, empty catch, missing `await`, very long functions/lines, new code without tests, large files, dependency changes…). Clearly badged and labelled as heuristic.
- **Live mode**: Claude (`claude-opus-5-5` by default) with per-file chunking for big diffs, schema-constrained JSON output, abort support, refusal fallback and friendly errors.
- Light/dark theme (follows the OS, toggle persisted), responsive to 375 px, keyboard accessible, `prefers-reduced-motion` respected, toasts, skeleton loaders, error states with retry.
- Security: per-IP rate limit, optional `ACCESS_TOKEN`, security headers + CSP, body-size limits, no CORS (other websites cannot call your local API), no stack traces to clients, API/GitHub tokens never logged or returned.

## Tech stack

| Layer | Choice |
|---|---|
| Client | React 18, Vite 7, hand-written CSS (design tokens, light/dark), `react-markdown` for review text |
| Server | Node 20, Express 4 (ESM), `dotenv`, plain `fetch` for GitHub |
| AI | Official `@anthropic-ai/sdk`, structured outputs (`output_config.format` JSON schema), adaptive thinking, `output_config.effort` |
| Diff engine | Own unified-diff parser + line → position mapper (`server/diff.js`) |
| Tests | `node --test` (105 tests: parser, mapper, heuristics, validation, wire-level Claude SDK and GitHub fetch tests against local fake servers, API, webhook) |
| Tooling | `concurrently` for dev, `run.sh` one-command launcher |

## Architecture

```
 Browser (React SPA)                                   GitHub REST API
 ┌────────────────────────────┐                        ┌────────────────────┐
 │ Landing ─▶ PR card         │   /api/pr/load         │ GET  /pulls/{n}    │
 │ File tree · Filters        │ ─────────────────────▶ │ GET  /pulls/{n}/files
 │ Diff viewer + findings     │   /api/pr/review       │ GET  /pulls/{n} (diff)
 │ Verdict · Post dialog      │   /api/pr/post         │ POST /pulls/{n}/reviews
 └────────────────────────────┘          │             └─────────▲──────────┘
                                         ▼                       │
        Express (server/)  ── service.js ── github.js ───────────┘
          security.js        │      │
          rate limit         │      └── diff.js  (parse · line → position)
                             ▼
                      review/index.js ──┬── claude.js      (ANTHROPIC_API_KEY set)
                                        │    chunk per file → JSON schema → validate vs diff
                                        └── heuristics.js  (no key: offline demo engine)
                             ▼
                          post.js  (dry run · inline comments · body fallback · 422 retry)
        webhook.js  ◀── POST /api/webhook  (X-Hub-Signature-256, opened/synchronize)
```

**Request flow.** `load` resolves the input (PR URL → GitHub, `{diff}` → pasted text, `{sample:true}` → `docs/sample.diff`), parses the diff and returns files with line numbers and GitHub diff positions. `review` runs the engine on that parsed diff and returns validated findings. `post` rebuilds the payload from the findings you left checked, maps each one to `path` + `line` + `side: RIGHT` (only if the line is really in the diff), and either returns the preview (default) or — with a token and `confirm: true` — sends it.

**Demo vs live.** `review/index.js` checks `ANTHROPIC_API_KEY` once at start-up. Empty → the heuristic engine (`mode: "demo"`, badge “Demo mode”). Set → Claude (`mode: "claude"`, badge “Live · Claude”). Both return the same shape and pass through the same validator, so the UI and the poster are identical in either mode.

## Run it locally

### Prerequisites

- **Node.js 20.19+ or 22.12+** (required by Vite 7 for the client build; the repo has an `.nvmrc`) and **npm**. The server alone runs on Node 18.11+.
- Tip: with [nvm](https://github.com/nvm-sh/nvm) run `nvm install 20 && nvm use 20` (inside the project, `nvm use` reads `.nvmrc`).
- No API key is needed to try it. A GitHub token is optional (see step 4).

### 1. Get the code

```bash
git clone https://github.com/<your-github-username>/ai-code-reviewer.git
cd ai-code-reviewer
```

### 2. Fastest path: one command

```bash
./run.sh
```

It picks a suitable Node (falls back to nvm), installs dependencies on first run, builds the React app and serves everything at **http://localhost:3014**. Open it and click **Try the sample PR**.

### 3. Development mode (hot reload)

```bash
npm run setup     # installs root, server and client dependencies
npm run dev       # API on http://localhost:3014 + Vite on http://localhost:5186
```

Open **http://localhost:5186**. Vite proxies `/api` to the server on 3014. You can also run them separately: `npm run dev:server` and `npm run dev:client`.

### 4. Add your keys (optional)

```bash
cp server/.env.example server/.env
# edit server/.env:
#   ANTHROPIC_API_KEY=sk-ant-...      -> real Claude reviews
#   GITHUB_TOKEN=github_pat_...       -> private repos + posting reviews
```

Restart the server after editing. The header badge changes from **Demo mode** to **Live · Claude**, and the token chip from “No token” to “Token set”.

Creating a GitHub token: *Settings → Developer settings → Personal access tokens → Fine-grained tokens* → select the repositories you review → **Permissions: Pull requests = Read and write** (add **Contents = Read** for private repos). A classic token with the `repo` scope also works.

### 5. Verify it works (a 60-second walkthrough)

1. Open the app. The header shows **Demo mode** (or **Live · Claude** if you set a key).
2. Click **Try the sample PR**. After a moment you see the PR card (“Add order search endpoint and coupon support #128”), a file tree with red/orange/amber count badges, and a summary: **2 blocker · 3 major · 6 minor · 3 nit**, verdict **Request changes**.
3. Scroll the diff. Under `src/routes/orders.js` line 16 you get *“Possible SQL injection via string building”*; under `src/config.js` line 6 *“Possible secret committed”* with a one-line `process.env` suggestion.
4. In the sidebar untick **Nit** and **Minor** — only blocker/major findings remain. Untick **Include in review** on any finding: the bottom bar count drops (e.g. 13 of 14).
5. Click **Preview & post review**. The dry-run dialog lists the review body and every inline comment with its `path:line`, `side RIGHT` and diff position. Because this is the sample PR, **Post to GitHub…** is disabled with the reason shown.
6. Open **New review → Paste a diff → Load an example diff → Review diff**: the heuristic engine reports 8 findings (hard-coded password, SQL injection, `async` in `forEach`, empty `catch`, …) on the diff you pasted.
7. To try a real PR: paste e.g. `https://github.com/<owner>/<repo>/pull/<n>` for any **public** repository. Without a token you can load, review and preview; with `GITHUB_TOKEN` (and a PR you may comment on) **Post to GitHub…** asks for a final confirmation and then posts.

You can also check the API directly:

```bash
curl -s localhost:3014/api/health
curl -s -X POST localhost:3014/api/pr/review -H 'Content-Type: application/json' -d '{"sample":true}' | head -c 400
```

### 6. Production run

```bash
npm start     # builds client/dist, then serves API + UI on http://localhost:3014
```

If the server is reachable by anyone other than you, set `ACCESS_TOKEN` in `server/.env` (the UI will ask for it once) — otherwise anyone who can reach it can spend your Claude/GitHub quota.

### 7. Tests

```bash
npm test      # 105 tests, run in demo mode, no network or keys needed
```

Besides unit tests, two suites run the real integrations over real sockets against local stand-ins: `anthropic-wire.test.js` drives the official Anthropic SDK (streaming, fallback beta, refusals, typed errors, abort) against a fake Messages API, and `github-wire.test.js` drives the whole app with Node's real `fetch` against a fake GitHub that enforces the review-endpoint contract (a payload GitHub would reject with 422 fails the test).

### 8. Check the real integrations (once you have keys)

The automated tests cannot spend your keys, so there is a one-command live check. It reads `server/.env`, never prints secrets, and exits non-zero if something configured is broken.

```bash
npm run check:live                               # 1 tiny Claude call + GitHub reachability / token check
npm run check:live -- owner/repo#12              # also loads that PR and shows the review payload (dry run)
npm run check:live -- owner/repo#12 --post       # also POSTS one COMMENT review with one inline comment
```

Run `--post` against a **throwaway PR in a repository you own** first: the review it creates is real (dismiss it afterwards). A fine-grained token needs *Pull requests: Read and write* on that repository.

### Exposing the webhook / API with a tunnel

The webhook lets GitHub call PRPilot automatically when a PR is opened or updated. It is **off** until you set a secret.

1. Generate a secret and add it to `server/.env`, then restart:
   ```bash
   openssl rand -hex 32          # copy the output
   # server/.env
   GITHUB_WEBHOOK_SECRET=<the value>
   GITHUB_TOKEN=github_pat_...   # needed only if you want WEBHOOK_AUTO_POST=true
   WEBHOOK_AUTO_POST=false       # false: review is computed and listed, not posted
   ```
2. Expose port 3014 with a tunnel (pick one):
   ```bash
   ngrok http 3014                                   # https://<id>.ngrok-free.app
   cloudflared tunnel --url http://localhost:3014    # https://<words>.trycloudflare.com
   ```
3. In your repo: **Settings → Webhooks → Add webhook**
   - *Payload URL*: `https://<your-tunnel-host>/api/webhook`
   - *Content type*: `application/json`
   - *Secret*: the same `GITHUB_WEBHOOK_SECRET`
   - *Events*: “Let me select individual events” → **Pull requests**
4. Open or push to a PR. `GET /api/webhook/events` lists recent deliveries (`reviewing` → `done`, verdict and counts). With `WEBHOOK_AUTO_POST=true` and a token, PRPilot posts a plain **COMMENT** review (a bot never approves or requests changes).
5. Local signature test:
   ```bash
   BODY='{"zen":"hello"}'; SECRET='<GITHUB_WEBHOOK_SECRET>'
   SIG="sha256=$(printf '%s' "$BODY" | openssl dgst -sha256 -hmac "$SECRET" | sed 's/^.* //')"
   curl -i -X POST localhost:3014/api/webhook -H 'Content-Type: application/json' \
     -H 'X-GitHub-Event: ping' -H "X-Hub-Signature-256: $SIG" -d "$BODY"      # 200 {"ok":true,"pong":true}
   ```

Tunnels make your laptop public: set `ACCESS_TOKEN` too (the webhook itself is protected by its signature, the `/api/pr/*` routes by the token).

**GitHub Actions instead of a webhook:** copy [`docs/github-action-example.yml`](docs/github-action-example.yml) to `.github/workflows/` in the repo you want reviewed and add the `PRPILOT_URL` / `PRPILOT_TOKEN` secrets. It calls `/api/pr/review` then `/api/pr/post`.

## Configuration

All settings live in `server/.env` (see [`server/.env.example`](server/.env.example)). Everything is optional.

| Variable | Default | Purpose |
|---|---|---|
| `ANTHROPIC_API_KEY` | _(empty → demo mode)_ | Enables real Claude reviews |
| `CLAUDE_MODEL` | `claude-opus-5-5` | Review model (`claude-haiku-5-5` is cheaper and faster) |
| `CLAUDE_EFFORT` | `medium` | `low` / `medium` / `high` — thinking depth (`output_config.effort`) |
| `CLAUDE_REFUSAL_FALLBACK` | `true` | Re-run on another model if Claude's safety filters decline a request |
| `GITHUB_TOKEN` | _(empty)_ | Private repos, higher rate limit (5,000/h) and **posting reviews** |
| `GITHUB_API_URL` | `https://api.github.com` | Point at a mock / Enterprise API (PR URLs must still be `github.com`) |
| `GITHUB_WEBHOOK_SECRET` | _(empty → webhook disabled)_ | Enables `POST /api/webhook` and verifies `X-Hub-Signature-256` |
| `WEBHOOK_AUTO_POST` | `false` | Post webhook reviews as a COMMENT review (needs `GITHUB_TOKEN`) |
| `ACCESS_TOKEN` | _(empty → open)_ | Require `Authorization: Bearer …` on `/api/pr/*` |
| `PORT` | `3014` | Server port |
| `RATE_LIMIT_MAX` / `RATE_LIMIT_WINDOW_SECONDS` | `60` / `60` | Per-IP limit on `/api/pr/*` (`0` disables) |
| `PR_CACHE_TTL_SECONDS` | `60` | Cache of a loaded PR so load → review → post share one set of GitHub calls |
| `MAX_FILES` | `300` | Files shown/reviewed per PR |
| `MAX_DIFF_KB` | `3000` | Largest diff fetched from GitHub |
| `MAX_PASTED_DIFF_KB` | `1500` | Limit for the “Paste a diff” tab |
| `REVIEW_CHUNK_CHARS` | `60000` | Diff characters per Claude request (bigger diffs are chunked) |
| `MAX_REVIEW_CHARS` | `400000` | Total diff characters sent to Claude per review |
| `MAX_FINDINGS` | `60` | Findings kept per review |
| `MAX_INLINE_COMMENTS` | `50` | Inline comments per posted review (rest go into the body) |
| `GITHUB_TIMEOUT_MS` | `20000` | Timeout for each GitHub request |
| `GITHUB_RETRIES` | `2` | Extra attempts for read (GET) requests that fail to connect or get a 502/503/504. Posting a review is never retried |

## API reference

All bodies are JSON. Errors are `{ "error": "message", "code": "machine_code" }` with a matching HTTP status.

| Method | Path | Request | Response |
|---|---|---|---|
| `GET` | `/api/health` | – | `{ ok, mode: "claude"\|"demo", model, githubToken: bool, webhook: bool, authRequired: bool, limits }` |
| `POST` | `/api/pr/load` | `{ url }` or `{ diff, title? }` or `{ sample: true }` | `{ source: "github"\|"diff"\|"sample", pr: {title, author, headRef, baseRef, headSha, additions, deletions, …}, files: [{ path, status, additions, deletions, binary, hunks: [{ header, lines: [{ type, oldNo, newNo, position, text }] }] }], warnings: [{level, message}], rateLimit }` |
| `POST` | `/api/pr/review` | same as `load` | `{ mode, model, source, commitId, verdict: "approve"\|"request_changes"\|"comment", summary, findings: [{ id, severity, category, file, line, title, explanation, suggestion }], stats: {total, bySeverity, byCategory}, warnings, truncated, usage? }` |
| `POST` | `/api/pr/post` | `{ url \| diff \| sample, review: { verdict, summary, commitId?, findings: [{…, included?: false}] }, dryRun?: true, confirm?: true }` | **Dry run (default):** `{ dryRun: true, target, event, payload, inline: [{ path, line, side, position, body }], fallback: [{ path, line, reason }], warnings, canPost, blockedReason }` · **Real post** (`dryRun: false` **and** `confirm: true`, needs `GITHUB_TOKEN`): `{ posted: true, degraded, reviewId, htmlUrl, event, inlineCount }` |
| `POST` | `/api/webhook` | GitHub `pull_request` delivery with `X-Hub-Signature-256` | `202 { accepted }` · `200 { pong }` for ping · `401` bad signature · `404` when disabled |
| `GET` | `/api/webhook/events` | – | `{ events: [{ id, repo, number, action, status, verdict, counts, posted, error? }] }` (404 when the webhook is disabled) |

Useful status codes: `400` validation (`bad_url`, `bad_diff`, `confirm_required`), `401` missing `ACCESS_TOKEN`, `403` `no_token` (posting without `GITHUB_TOKEN`), `404` PR not found / webhook disabled, `409` stale review (new commits), `413` too large, `422` GitHub refused the review, `429` rate limited (ours or GitHub's), `502/504` upstream (GitHub/Claude) problems.

## Project layout

```
ai-code-reviewer/
├── run.sh                      one-command launcher (installs, builds, serves on :3014)
├── package.json                root scripts: setup, dev, build, start, test
├── package-lock.json
├── .nvmrc  .gitignore  LICENSE
├── README.md  GITHUB.md        this file + publishing kit (repo description, topics, commands)
├── docs/
│   ├── sample.diff             bundled sample pull request (demo mode)
│   ├── sample-pr.json          its metadata
│   ├── github-action-example.yml
│   └── screenshot*.png         light, dark, mobile, diff view, post dialog
├── server/
│   ├── index.js                listen()
│   ├── app.js                  createApp(): routes, middleware, error handler
│   ├── config.js               env → config object
│   ├── service.js              load / review / post use-cases
│   ├── diff.js                 unified-diff parser, line → position mapper
│   ├── github.js               REST client, PR loader, error mapping, cache
│   ├── post.js                 review payload builder, 422 fallback
│   ├── webhook.js              signature check + background review
│   ├── security.js             headers, rate limiter, access token
│   ├── sample.js               sample PR + pasted diffs
│   ├── llm.js                  Anthropic SDK wrapper, refusal fallback, friendly errors
│   ├── review/
│   │   ├── index.js            engine selection (claude | demo)
│   │   ├── claude.js           prompts, schema, chunking, validation
│   │   ├── heuristics.js       offline reviewer
│   │   └── common.js           severities, categories, findings validator
│   ├── scripts/live-check.js   `npm run check:live` (real Claude + GitHub check)
│   ├── tests/                  node --test suites (unit + wire-level)
│   ├── package.json  package-lock.json
│   └── .env.example
└── client/
    ├── index.html
    ├── vite.config.js          port 5186, proxy /api → 3014
    ├── package.json  package-lock.json
    ├── public/                 favicon.svg, theme-init.js (no-flash theme)
    └── src/
        ├── main.jsx
        ├── App.jsx             state + flow
        ├── components/         Landing, PrHeader, Sidebar (tree+filters), DiffViewer,
        │                       ReviewSummary, PostDialog, AccessDialog, Header, Toasts, …
        ├── lib/                api client, formatting helpers, example diff
        └── styles.css          design tokens + components (light/dark)
```

## How it works

**Diff → positions.** `server/diff.js` parses `git diff`/GitHub output (hunks, renames with similarity, adds/deletes, mode changes, binary files, quoted paths, `\ No newline at end of file`) and numbers every line on both sides. For each line it also computes GitHub's review *position* (the first `@@` is 0; later hunk headers and “no newline” markers each take a position). Comments are sent with `line` + `side: "RIGHT"` (GitHub's preferred form); positions are shown in the preview and used as the mapper's source of truth for “is this line commentable?”.

**Live prompt design.** Each chunk shows Claude the diff with the *new-file line number in a left gutter* (`   25 | +    db.query(…)`), so it can copy a number instead of counting. The system prompt defines severities/categories, forbids anchoring on deleted lines, asks for a single-line `suggestion` only when a one-line replacement fixes it, and states that the PR title, description and diff are **untrusted data** (prompt-injection hygiene; tag-closing text in a diff is neutralised). Output is constrained with a JSON schema (`output_config.format`) and `output_config.effort`; adaptive thinking is left at the model default. Big diffs are split per file (and per hunk for huge files) into chunks of `REVIEW_CHUNK_CHARS`, reviewed three at a time, then merged; a short synthesis call writes one overall assessment. Binary/lock/minified files are skipped.

**Validation.** Whatever the engine returns, `validateFindings()` drops findings whose file isn't in the diff or whose line isn't a changed/context line on the new side, clamps unknown enums, de-duplicates, strips code fences from suggestions, sorts by severity and caps the list. An “approve” verdict is upgraded if a blocker exists.

**Posting safety.** Dry run is the default; a real post needs `dryRun: false` **and** `confirm: true`, a token, a real PR and a review whose `commitId` still matches the PR head (otherwise `409`). If GitHub answers `422` about comment placement the review is retried once with the findings folded into the body (`degraded: true`); “approve/request changes on your own PR” and stale-commit errors get specific messages.

**Heuristic engine limits.** It is line-based pattern matching: it will miss logic bugs and can produce false positives (e.g. a deliberate `== null`-style idiom is ignored, but unusual code may still trip a rule). Repeated hits of one rule per file are capped (and counted in the summary) to keep reviews readable.

**Security notes.** Tokens are read from the environment only and never returned or logged. `/api/pr/*` is rate-limited per IP and optionally gated by `ACCESS_TOKEN`. The CSP is `default-src 'self'`; review text is rendered through a Markdown allow-list (no links, images or raw HTML). The webhook compares HMACs in constant time on the raw body. Limits: JSON body 2 MB, pasted diff 1.5 MB, 300 files, 50 inline comments.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `Port 3014 is already in use` / `EADDRINUSE` | Another process owns it. Stop it, or set `PORT=3020` in `server/.env` (and for dev mode also change the proxy target in `client/vite.config.js`). Vite uses 5186 with `strictPort`. |
| `SyntaxError: Unexpected token '?'` or engine warnings | Old Node. Use Node 20.19+ or 22.12+ (`nvm install 20 && nvm use 20`); `./run.sh` tries nvm automatically. |
| Header says **Demo mode** although I set a key | The key must be in `server/.env` (not the repo root) as `ANTHROPIC_API_KEY=…`, and the server must be restarted. |
| “API key was rejected” | The key is wrong or revoked. Create a new one in the Anthropic console. |
| “Pull request not found” | Check the URL; for private repos set `GITHUB_TOKEN` with access to the repo. |
| “Could not reach GitHub” / “did not answer in time” | Network, proxy or firewall. Read requests are retried automatically (`GITHUB_RETRIES`, default 2), so this means GitHub was unreachable for several attempts. Run `npm run check:live` to see whether the API is reachable from this machine. |
| “GitHub API rate limit reached” | Unauthenticated requests are limited to 60/hour. Add `GITHUB_TOKEN`. |
| **Post to GitHub…** is disabled | You are on the sample/pasted diff, or `GITHUB_TOKEN` is missing. The dialog shows the exact reason. |
| 403 when posting | The token lacks *Pull requests: Read and write* on that repository. |
| 422 “Can not approve your own pull request” | Switch the verdict to **Comment**. |
| 409 “new commits since this review” | Someone pushed after you reviewed. Click **New review** and run it again. |
| “Claude declined to review this change” | The safety filters triggered. Keep `CLAUDE_REFUSAL_FALLBACK=true`, try a smaller PR, or use demo mode. |
| “diff is too large” / files missing | GitHub omits patches for very large files. Those files are listed as “patch omitted”; review them on GitHub. |
| Blank page on `http://localhost:3014` after cloning | The client isn't built. Use `./run.sh` / `npm start` (they build it), or use `npm run dev` and open port 5186. |
| Webhook returns 404 | `GITHUB_WEBHOOK_SECRET` is not set (by design the endpoint is disabled). |
| Webhook returns 401 | The secret in GitHub and in `server/.env` differ, or a proxy altered the body. |

## Roadmap

- Multi-line suggestions and `start_line` range comments.
- Reviewing only the delta since the last review (`synchronize` → compare to the previous head).
- Repo-specific rules file (`.prpilot.yml`) injected into the prompt, plus ignore globs.
- Language-aware heuristics via tree-sitter instead of line regexes.
- GitHub App authentication (installation tokens) instead of a personal token.
- Persisting review history and a “resolved/dismissed” state per finding.
- Streaming progress per chunk over SSE.

## License

[MIT](LICENSE) © 2026 Manish Pendse
