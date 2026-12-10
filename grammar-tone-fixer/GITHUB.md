# Publishing PolishPen on GitHub

Everything you need to put this project on GitHub, in copy-paste form. Replace `<your-github-username>` with your account name.

## Repository settings

| Field | Suggestion |
|---|---|
| **Repository name** | `grammar-tone-fixer` |
| **Visibility** | Public |
| **About / description** (<= 300 chars) | PolishPen: paste text and rewrite it as Formal, Casual or Short (or fix grammar only) with a word-level diff and an explanation of every change. React + Express + Claude, with an offline demo mode that needs no API key. |
| **Website** | Leave empty, or your deployed URL / portfolio link once hosted |
| **Topics** (add all) | `grammar-checker`, `writing-assistant`, `tone-rewriter`, `text-diff`, `react`, `vite`, `nodejs`, `express`, `claude`, `anthropic`, `llm`, `structured-outputs`, `ai-app`, `portfolio-project` |
| **Social preview text** | PolishPen - rewrite any text as formal, casual or short. See exactly what changed and why. (Upload `docs/screenshot.png` under Settings > Social preview.) |

## Pinned repo / portfolio blurb

> **PolishPen** is a full-stack grammar and tone fixer: paste text, choose Formal / Casual / Short, and get a rewrite with a word-level diff and a reason for every edit. Built with React, Express and Claude's structured outputs, plus a rule-based offline engine so it runs without an API key.

## Resume bullets

- Built **PolishPen**, a full-stack AI writing assistant (React 18, Vite, Node/Express, Anthropic SDK) that rewrites text in four modes and explains every edit with a categorised change list.
- Implemented a from-scratch **LCS word-level diff** (with a fallback for large inputs) and schema-constrained **JSON output from Claude**, validated and normalised server-side; added refusal fallback handling and friendly error mapping.
- Designed an **offline rule engine** (about 240 misspellings, grammar, contraction and tone rules) so the product works without an API key, and shipped it with **60+ automated tests**, per-IP rate limiting, input validation, accessible light/dark UI and responsive layout down to 375px.

## Suggested first commit message

```
feat: add PolishPen grammar and tone fixer

React + Vite client with side-by-side word diff, explained changes, stats and local history.
Express API with Claude structured outputs, an offline rule-based demo engine,
validation, rate limiting and tests.
```

## Suggested follow-up commits / issues

1. `feat(api): stream the rewrite token by token` - show text as it is generated and build the diff incrementally.
2. `feat(ui): rewrite only the selected passage` - select text in the original panel and polish just that range.
3. `feat(prompt): custom style guides` - let users save brand voice rules and banned words that are added to the system prompt.

## What's included

- [x] React 18 + Vite 8 client (`client/`) and Express API (`server/`), each with a lockfile
- [x] One-command launcher (`run.sh`), `.nvmrc`, `.gitignore`, MIT `LICENSE`
- [x] `server/.env.example` (fully commented, no secrets)
- [x] README with local run steps, API reference, configuration table and troubleshooting
- [x] Screenshots in `docs/` (light, dark, mobile) and sample texts (`docs/sample-*.txt`)
- [x] Tests: `npm test` (server and client, no network; includes wire-level tests of the Claude request) and `npm run check:live` (real API, needs your key)

## Pre-push checklist

- [ ] `ls server/.env` shows **no such file**, or confirm it is git-ignored: `git check-ignore server/.env` prints the path
- [ ] `git status` does not list `node_modules/`, `client/dist/` or `server/data/`
- [ ] `grep -rn "sk-ant" . --exclude-dir=node_modules --exclude-dir=.git` finds nothing real (the string `sk-ant-test-not-a-real-key` in `server/live.test.js` is a fake test value)
- [ ] `npm test` passes
- [ ] `npm run build` succeeds
- [ ] If a real key was ever pasted into a tracked file, **rotate it** at https://console.anthropic.com/ before pushing
- [ ] Replace `<your-github-username>` in `README.md` (clone URL)

## Option A: publish as its own repository

From inside the project folder:

```bash
cd grammar-tone-fixer
git init -b main
git add .
git status          # double-check: no .env, no node_modules
git commit -m "feat: add PolishPen grammar and tone fixer"

# with the GitHub CLI (creates the repo and pushes):
gh repo create grammar-tone-fixer --public --source=. --remote=origin --push \
  --description "PolishPen: rewrite text as Formal, Casual or Short with a word-level diff and explained changes. React + Express + Claude, with an offline demo mode."

# or without the CLI: create an empty repo named grammar-tone-fixer on github.com, then
git remote add origin https://github.com/<your-github-username>/grammar-tone-fixer.git
git push -u origin main
```

Add the topics afterwards (CLI):

```bash
gh repo edit --add-topic grammar-checker --add-topic writing-assistant --add-topic tone-rewriter \
  --add-topic text-diff --add-topic react --add-topic vite --add-topic nodejs --add-topic express \
  --add-topic claude --add-topic anthropic --add-topic llm --add-topic structured-outputs \
  --add-topic ai-app --add-topic portfolio-project
```

## Option B: add it to an existing monorepo

If your repo already holds several projects (for example a `small_projects/` folder):

```bash
cd /path/to/your-monorepo
git checkout -b feat/grammar-tone-fixer
git add grammar-tone-fixer
git status          # only grammar-tone-fixer/ files should be staged
git commit -m "feat(grammar-tone-fixer): add PolishPen grammar and tone fixer"
git push -u origin feat/grammar-tone-fixer
# then open a pull request, or merge into main:
#   git checkout main && git merge feat/grammar-tone-fixer && git push
```

The project has its own `.gitignore`, so `node_modules/`, `.env` and `client/dist/` stay out of the repo even inside a monorepo. In a monorepo, the root README should link to `grammar-tone-fixer/README.md`, and the screenshot paths in that README stay valid because they are relative.
