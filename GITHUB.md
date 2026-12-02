# Publishing QuizForge on GitHub

Everything you need to put this project on GitHub and present it well. Replace `<your-github-username>` with your handle.

## Repository basics

| Field | Suggestion |
|---|---|
| **Repository name** | `quiz-generator` (alternative: `quizforge`) |
| **About / description** (≤ 300 chars) | `QuizForge: AI quiz generator. Enter a topic or paste notes and get validated multiple-choice quizzes with answers and explanations. Quiz mode with timer and keyboard shortcuts, score ring, retry-wrong-only, teacher answer key, JSON/Markdown export and print. React + Node + Claude, offline demo mode.` |
| **Website** | Leave empty (or your deployed URL / portfolio page). The app is self-hosted: `./run.sh` |
| **Topics** (14) | `quiz-generator`, `ai`, `claude`, `anthropic`, `llm`, `react`, `vite`, `nodejs`, `express`, `education`, `multiple-choice`, `structured-output`, `fullstack`, `portfolio-project` |
| **Social preview text** | `QuizForge - turn any topic or notes into a validated multiple-choice quiz. React + Node + Claude. Works offline in demo mode.` (Upload `docs/screenshot.png` as the social preview image under *Settings → General → Social preview*.) |
| **License** | MIT (already in `LICENSE`) |

## Pinned repo / portfolio blurb

> **QuizForge** is a full-stack AI quiz generator: type a topic or paste notes and get a validated multiple-choice quiz you can take, review, print or export. It uses Claude's structured output with server-side validation and a one-shot repair pass, plus an offline demo engine so it runs without an API key.

## Resume bullets

- Built **QuizForge**, a full-stack quiz generator (React 18, Vite, Node/Express, Claude API) that turns a topic or pasted text into 3–20 multiple-choice questions with explanations, an interactive quiz mode, teacher answer key, and JSON/Markdown/print export.
- Designed a **validate → repair → shuffle pipeline** around LLM structured output (exactly 4 distinct options, single correct answer, one automatic regeneration pass), covered by **50 automated tests** including the live-path repair logic and a wire-level test of the real Anthropic SDK against a local stub server.
- Implemented an **offline demo engine** (fuzzy topic matching over a 90-question curated bank, plus a cloze-question generator that builds distractors from the user's own text) so the product is fully usable without credentials; shipped with a per-IP rate limiter, input limits, security headers and an accessible, responsive light/dark UI.

## Suggested first commit

```
feat: add QuizForge AI quiz generator

React + Vite client and Express server that generate validated multiple-choice
quizzes from a topic or pasted text using Claude structured output, with an
offline demo mode, quiz-taking UI, results review, answer key and export/print.
```

## Suggested follow-up commits / issues

1. `feat(server): persist quizzes and add shareable read-only links` — add a small SQLite store and `GET /api/quizzes/:id`, with a copy-link button on the quiz-ready screen.
2. `feat(client): support true/false and multi-select question types` — extend the JSON schema, validator and runner; keep the 4-option MCQ as the default.
3. `feat(export): add Moodle XML and Kahoot spreadsheet export` — new exporters next to `client/src/lib/exporters.js`, with unit tests in `server/test/export.test.js`.

## What's included (checklist)

- [x] React 18 + Vite 8 client (`client/`) and Express 4 server (`server/`)
- [x] Live Claude path (structured JSON output, validation, one repair pass, friendly errors, abort support)
- [x] Offline demo mode (6-topic curated bank + cloze generator) with a visible **Demo mode / Live · Claude** badge
- [x] Interactive quiz mode: timer, keyboard shortcuts, instant or end-of-quiz feedback
- [x] Results with score ring, per-question review and retry-wrong-only
- [x] Teacher answer key, JSON / Markdown export, print stylesheet (student copy + key)
- [x] 50 automated tests (`npm test`), lockfiles committed
- [x] `run.sh` one-command launcher, `.nvmrc`, `.gitignore`, MIT `LICENSE`
- [x] `README.md` with local-run steps, config table, API reference, troubleshooting
- [x] Screenshots in `docs/` (light, dark, mobile) and `docs/sample-notes.txt`

## Pre-push checklist

- [ ] `server/.env` does **not** exist in the folder you are about to commit (only `server/.env.example`). Check with `git status` after `git add .` — `.env` must not be listed.
- [ ] `npm test` passes (`npm run setup` first if you have not installed dependencies).
- [ ] `npm run build` succeeds, and `./run.sh` shows the app at http://localhost:3006.
- [ ] No API keys in code, screenshots or shell history you plan to share. If a key ever leaked (even in a commit you later deleted), **rotate it** in the Anthropic Console.
- [ ] `node_modules/`, `client/dist/` and `server/data/` are ignored (they are in `.gitignore`).
- [ ] README links to `docs/screenshot.png` render on GitHub after the first push.
- [ ] Replace `<your-github-username>` in `README.md` (clone URL) with your handle.

## Option A — publish as its own repository

From inside the `quiz-generator` folder:

```bash
cd quiz-generator
git init -b main
git add .
git status                     # sanity check: no .env, no node_modules
git commit -m "feat: add QuizForge AI quiz generator" -m "React + Vite client and Express server that generate validated multiple-choice quizzes from a topic or pasted text using Claude structured output, with an offline demo mode, quiz-taking UI, results review, answer key and export/print."

# With the GitHub CLI (creates the repo and pushes):
gh repo create <your-github-username>/quiz-generator --public --source=. --remote=origin --push \
  --description "AI quiz generator: topic or notes in, validated multiple-choice quizzes out. React + Node + Claude, with an offline demo mode."

# Add topics (optional, with gh):
gh repo edit <your-github-username>/quiz-generator \
  --add-topic quiz-generator --add-topic ai --add-topic claude --add-topic anthropic --add-topic llm \
  --add-topic react --add-topic vite --add-topic nodejs --add-topic express --add-topic education \
  --add-topic multiple-choice --add-topic structured-output --add-topic fullstack --add-topic portfolio-project
```

Without the GitHub CLI: create an empty repository named `quiz-generator` on github.com (no README/license/.gitignore), then:

```bash
git remote add origin https://github.com/<your-github-username>/quiz-generator.git
git push -u origin main
```

## Option B — add it to an existing monorepo / projects repo

Copy the folder into your existing repository (without `node_modules` and build output) and commit it there:

```bash
# from the parent directory that contains both repos
rsync -a --exclude node_modules --exclude client/dist --exclude server/data --exclude server/.env \
  quiz-generator/ my-existing-repo/quiz-generator/

cd my-existing-repo
git checkout -b feat/add-quiz-generator
git add quiz-generator
git status                     # sanity check: no .env, no node_modules
git commit -m "feat(quiz-generator): add QuizForge AI quiz generator"
git push -u origin feat/add-quiz-generator
```

Notes for a monorepo: the project's own `.gitignore` and `LICENSE` live inside the subfolder and keep working; update the clone/`cd` lines in `quiz-generator/README.md` to `cd <repo>/quiz-generator`, and add a one-line entry (name, description, link) to the monorepo's top-level README.
