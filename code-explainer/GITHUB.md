# Publishing CodeLens on GitHub

Everything you need to put this project on GitHub and present it well. Replace `<your-github-username>` with your handle.

## Repository settings

**Suggested repository name:** `codelens-code-explainer`

**About / description (under 300 characters):**

> Paste code, get a plain-English explanation: line-linked walkthrough, complexity, bug hints and glossary. React + Express + Claude structured outputs, with an offline demo engine that works without an API key.

**Website field:** your deployed URL if you host it (any Node host works: Render, Fly.io, Railway), otherwise leave it empty or point it at your portfolio page. GitHub Pages alone is not enough because the app has a Node backend.

**Topics (14):**

```text
code-explainer, llm, claude, anthropic, react, vite, express, nodejs, developer-tools, structured-outputs, syntax-highlighting, static-analysis, javascript, ai-assistant
```

**Social preview text** (Settings > Social preview, upload `docs/screenshot.png` cropped to 1280x640, or use this as the image caption):

> CodeLens: understand any code in plain English. Line-linked walkthroughs, complexity, bug hints and a glossary. React + Express + Claude.

## Pinned repo / portfolio blurb

> CodeLens turns any code snippet into a plain-English explanation with a step-by-step walkthrough linked to exact line numbers, complexity estimates, bug hints and a glossary. It uses Claude with a validated JSON schema, and falls back to an offline rule-based engine so the whole app works without an API key.

## Resume bullets

- Built a full-stack code explainer (React 18, Vite, Express, Claude API) that returns line-linked walkthroughs, complexity estimates and bug hints through a JSON schema validated and sanitised server-side.
- Designed an offline rule-based analyser covering 15 languages and formats (brace languages, Python, SQL, Bash, HTML/CSS/JSON, regex) backed by 57 automated tests, so the product stays fully usable with no API key or network.
- Shipped an accessible, responsive UI (light/dark themes, keyboard navigation, `prefers-reduced-motion`, ~82 kB gzipped bundle using highlight.js core with 14 languages) plus hardening: input limits, per-IP rate limiting, CSP and sanitised errors.

## Commit message and follow-ups

**Suggested first commit (Conventional Commits):**

```text
feat: add CodeLens code explainer

React + Vite client and Express API that explain pasted code in plain English
with line-linked walkthroughs, complexity, bug hints and a glossary.
Claude structured outputs in live mode, offline rule-based engine in demo mode.
```

**Three follow-up commits / issues from the roadmap:**

1. `feat(api): stream explanations over server-sent events` - show the summary immediately and fill in steps as they arrive.
2. `feat(ui): follow-up questions panel` - ask "why is this needed?" about a highlighted step and keep the conversation next to the code.
3. `chore(ci): run tests on every push` - add `.github/workflows/ci.yml`:

```yaml
name: CI
on: [push, pull_request]
jobs:
  test:
    runs-on: ubuntu-latest
    strategy:
      matrix:
        node: [20, 22]
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: ${{ matrix.node }}
          cache: npm
      - run: npm run setup
      - run: npm test
      - run: npm run build
```

(When this project lives inside a monorepo, place the workflow at the repo root and add `working-directory: code-explainer` to the steps.)

## What's included

- [x] React 18 + Vite 8 client (`client/`), Express 4 API (`server/`), ESM, Node 20.19+ / 22.12+
- [x] Lockfiles (`package-lock.json` in the root, `client/` and `server/`) for reproducible installs
- [x] `run.sh` one-command launcher, `.nvmrc`, `.gitignore`, MIT `LICENSE`
- [x] `server/.env.example` with every option documented
- [x] `README.md` with local run steps, configuration, API reference and troubleshooting
- [x] Screenshots: `docs/screenshot.png`, `docs/screenshot-dark.png`, `docs/screenshot-mobile.png`
- [x] Paste-able test snippets in `docs/samples/`
- [x] 57 automated tests (`npm test`), runnable offline

## Pre-push checklist

- [ ] `server/.env` does **not** exist in what you are about to commit (`git status` must not list it; it is git-ignored)
- [ ] `grep -rn "sk-ant" . --exclude-dir=node_modules --exclude-dir=.git` prints nothing
- [ ] `npm test` passes
- [ ] `npm run build` succeeds and `./run.sh` shows the app at http://localhost:3004
- [ ] If a key ever leaked (pasted into a chat, committed, shown in a screenshot), **revoke and rotate it** in the Anthropic Console before pushing
- [ ] Replace `<your-github-username>` in `README.md` (clone URL) with your handle
- [ ] Decide whether `node_modules/` and `client/dist/` are absent from the commit (they are git-ignored, so `git add .` skips them)

## Option A: publish as its own repository

From inside the project folder:

```bash
cd code-explainer
git init -b main
git add .
git status            # sanity check: no .env, no node_modules
git commit -m "feat: add CodeLens code explainer"
```

With the GitHub CLI (creates the repo, sets `origin` and pushes in one step):

```bash
gh repo create <your-github-username>/codelens-code-explainer --public --source=. --remote=origin --push \
  --description "Paste code, get a plain-English explanation: line-linked walkthrough, complexity, bug hints and glossary. React + Express + Claude."
gh repo edit --add-topic code-explainer,llm,claude,anthropic,react,vite,express,nodejs,developer-tools,structured-outputs,syntax-highlighting,static-analysis,javascript,ai-assistant
```

Or with plain git (create an empty repository named `codelens-code-explainer` in the GitHub web UI first, without a README or license):

```bash
git remote add origin https://github.com/<your-github-username>/codelens-code-explainer.git
git push -u origin main
```

## Option B: add it to an existing monorepo

Copy the folder into your repository (without `node_modules` and `client/dist`), then commit:

```bash
cd path/to/your-monorepo
cp -R /path/to/code-explainer ./code-explainer
rm -rf code-explainer/node_modules code-explainer/server/node_modules code-explainer/client/node_modules code-explainer/client/dist
git checkout -b feat/code-explainer
git add code-explainer
git status            # sanity check: nothing outside code-explainer/, no .env
git commit -m "feat(code-explainer): add CodeLens code explainer"
git push -u origin feat/code-explainer
gh pr create --fill   # optional: open a pull request
```

The project's own `.gitignore` keeps `node_modules`, `.env`, `client/dist` and `server/data` out of the monorepo as well. Link to it from your root README, for example:
`- [CodeLens](code-explainer/) - paste code, get a plain-English explanation (React, Express, Claude)`.
