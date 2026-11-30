# Publishing PRPilot on GitHub

Everything you need to put this project on GitHub and present it well. Replace `<your-github-username>` with your account name.

## Repository settings

| Field | Suggestion |
|---|---|
| **Repository name** | `ai-code-reviewer` (kebab-case; the product name PRPilot lives in the README title) |
| **Visibility** | Public |
| **About / description** (≤ 300 chars) | `PRPilot: an AI code reviewer for GitHub pull requests. Severity-ranked findings anchored to diff lines, a from-scratch diff viewer, dry-run-first review posting, HMAC-verified webhook. React + Express + Claude, with an offline demo mode.` |
| **Website** | Leave empty, or your deployed demo URL / portfolio page. (The app needs a Node server, so GitHub Pages cannot host it.) |
| **Topics** (14) | `code-review`, `pull-request`, `github-api`, `ai`, `llm`, `claude`, `anthropic`, `react`, `vite`, `nodejs`, `express`, `webhook`, `diff-viewer`, `developer-tools` |
| **Social preview text** | `PRPilot — AI code review for GitHub PRs. Findings pinned to the exact line, previewed before they are posted.` |
| **Social preview image** | Upload `docs/screenshot.png` (Settings → General → Social preview; 1280×640 recommended, so crop it if you like). |
| **Features** | Enable Issues; disable Wiki/Projects if unused. |

## Pinned repo / portfolio blurb

> PRPilot is a full-stack AI code reviewer: paste a GitHub PR URL and it returns severity-ranked findings anchored to the exact changed lines, shown in a custom-built diff viewer. Reviews are validated against the diff and posted to GitHub only after a dry-run preview and explicit confirmation (React, Express, Claude, with an offline demo mode).

## Resume bullets

- Built **PRPilot**, a full-stack AI pull-request reviewer (React 18, Node/Express, Claude via the official SDK) that turns a GitHub PR URL into severity-ranked, line-anchored findings and posts them as a GitHub review.
- Wrote a unified-diff parser and GitHub position mapper from scratch (hunks, renames, binary files, no-newline markers) and used it to **validate every LLM finding against the real diff**, so posted inline comments can never be rejected for a bad anchor; covered by **105 automated tests**.
- Designed a safe write path to a third-party API — dry-run preview, explicit confirmation, graceful fallback from inline comments to review-body comments — plus an HMAC-verified webhook, per-IP rate limiting and a zero-dependency offline demo engine (15+ heuristic rules) so the product works without keys.

## Suggested first commit

```
feat: add PRPilot, an AI code reviewer for GitHub pull requests

React + Express app that loads a PR via the GitHub REST API, reviews the diff
with Claude (or an offline heuristic engine in demo mode), validates findings
against the diff and posts reviews after a dry-run preview.
```

## Suggested follow-up commits / issues

1. `feat(review): multi-line suggestions and start_line range comments` — extend the finding schema with `endLine` and send `start_line` + `start_side` to GitHub.
2. `feat(webhook): review only the delta on synchronize` — compare the new head with the last reviewed SHA and skip files that did not change.
3. `feat(config): per-repo .prpilot.yml with custom rules and ignore globs` — inject team conventions into the prompt and exclude generated paths.

## What's included

- [x] React 18 + Vite client with a hand-built diff viewer, file tree, filters and post-review dialog
- [x] Express API: `/api/pr/load`, `/api/pr/review`, `/api/pr/post`, `/api/health`, `/api/webhook`
- [x] Claude integration (structured outputs, chunking, refusal fallback) and an offline demo engine
- [x] Unified-diff parser and line → position mapper with unit tests
- [x] 105 tests (`npm test`), demo mode, no network required
- [x] `run.sh` one-command launcher, `.nvmrc`, lockfiles
- [x] `docs/sample.diff` + `docs/sample-pr.json` (bundled sample PR)
- [x] `docs/github-action-example.yml` (workflow that calls the service)
- [x] Screenshots (light, dark, mobile, diff view, post dialog)
- [x] MIT license, `.gitignore`, fully commented `server/.env.example`

## Pre-push checklist

- [ ] `git status` shows **no `.env`** (only `server/.env.example`); `server/.env` is git-ignored.
- [ ] `git ls-files | grep -i env` lists nothing but `.env.example`.
- [ ] `npm test` passes (105 tests) and `npm run build` succeeds.
- [ ] Optionally scan for secrets: `git grep -nE "sk-ant-[A-Za-z0-9_-]{20,}|github_pat_[A-Za-z0-9_]{20,}"` returns nothing (the detector patterns in `server/review/heuristics.js` are short on purpose).
- [ ] If you ever pasted a real key into a tracked file, **rotate it** (Anthropic console / GitHub token settings) — deleting the file is not enough once it is in history.
- [ ] `node_modules/` and `client/dist/` are not committed (they are git-ignored).
- [ ] README placeholder `<your-github-username>` in the clone URL is replaced after you create the repo.

## Option A — publish as its own repository

```bash
cd ai-code-reviewer

git init -b main
git add .
git commit -m "feat: add PRPilot, an AI code reviewer for GitHub pull requests"

# with the GitHub CLI (https://cli.github.com), logged in via `gh auth login`
gh repo create <your-github-username>/ai-code-reviewer --public --source=. --remote=origin --push \
  --description "PRPilot: an AI code reviewer for GitHub pull requests. Severity-ranked findings anchored to diff lines, dry-run-first review posting, HMAC-verified webhook. React + Express + Claude, with an offline demo mode."

# add topics
gh repo edit <your-github-username>/ai-code-reviewer \
  --add-topic code-review --add-topic pull-request --add-topic github-api --add-topic ai --add-topic llm \
  --add-topic claude --add-topic anthropic --add-topic react --add-topic vite --add-topic nodejs \
  --add-topic express --add-topic webhook --add-topic diff-viewer --add-topic developer-tools
```

Without the GitHub CLI — create an empty repository named `ai-code-reviewer` on github.com (no README/licence/.gitignore), then:

```bash
cd ai-code-reviewer
git init -b main
git add .
git commit -m "feat: add PRPilot, an AI code reviewer for GitHub pull requests"
git remote add origin https://github.com/<your-github-username>/ai-code-reviewer.git
git push -u origin main
```

(SSH variant: `git remote add origin git@github.com:<your-github-username>/ai-code-reviewer.git`.)

## Option B — add it to an existing monorepo

From the root of your existing repository (for example `small_projects/`), with the project folder already inside it:

```bash
cd <path-to-your-monorepo>
git checkout -b feat/add-ai-code-reviewer

git add ai-code-reviewer
git status                      # confirm: no .env, no node_modules, no client/dist
git commit -m "feat(ai-code-reviewer): add PRPilot, an AI code reviewer for GitHub pull requests"

git push -u origin feat/add-ai-code-reviewer
gh pr create --fill             # or open the pull request in the browser
```

Notes for a monorepo:

- The project's own `.gitignore` is used for everything inside `ai-code-reviewer/`.
- If you use GitHub Actions in the monorepo, the example workflow goes to the **monorepo root** at `.github/workflows/`; adjust nothing else — it only calls the PRPilot service by URL.
- Link the project from the monorepo's top-level README, e.g. `- [PRPilot](ai-code-reviewer) — AI code reviewer for GitHub pull requests`.
