# Publishing ReceiptLens on GitHub

Everything you need to put this project on GitHub and present it well. Replace `<your-github-username>` with your account name.

## Repository settings

**Suggested repository name:** `receipt-scanner`

**About / description (<= 300 characters):**

> ReceiptLens: AI receipt scanner. Upload receipt photos, Claude vision extracts merchant, line items and totals into an editable table with a totals check, then save, chart and export (CSV/JSON). React + Node. Works offline in demo mode.

**Website field:** leave empty, or add your deployed URL / portfolio page (for example `https://<your-github-username>.github.io`). A screenshot-based social preview works well without a live site.

**Topics (14):**

```
receipt-scanner  expense-tracker  claude  anthropic  vision  ocr  structured-outputs
react  vite  nodejs  express  full-stack  fintech  ai-app
```

**Social preview text** (Settings > General > Social preview; upload `docs/screenshot.png`, resize to 1280x640 if you like):

> ReceiptLens: snap a receipt, check it side by side, export your expenses. React + Node + Claude vision.

## Portfolio copy

**Pinned repo / portfolio blurb (2 sentences):**

> ReceiptLens is a full-stack receipt scanner: drop in photos, Claude vision extracts line items and totals into a schema-validated, editable table with a one-click totals fix, and a dashboard charts and exports your spending. It ships with an offline demo mode and six sample receipts so anyone can run the whole product without an API key.

**Resume bullets:**

- Built a full-stack AI expense tracker (React 18, Node/Express, Claude vision with JSON-schema structured outputs) that turns receipt photos into validated, editable expense records with a live totals check and CSV/JSON export.
- Designed a trust-but-verify extraction pipeline: client-side canvas downscaling to 1600 px, server-side magic-byte validation, schema-constrained model output, and server and client recomputation of every total, surfacing mismatches instead of silently correcting them.
- Delivered a production-style product with 39 automated tests, a dependency-light Node backend (rate limiting, CSP and security headers, atomic JSON persistence), an offline demo mode, and an accessible, responsive light/dark UI.

## Commits and issues

**Suggested first commit message (Conventional Commits):**

```
feat: add ReceiptLens, an AI receipt scanner with expense dashboard

React + Vite client and Express server. Claude vision extracts receipts into a
JSON schema, totals are re-validated server-side, and expenses are stored, charted
and exported as CSV/JSON. Offline demo mode with six sample receipts.
```

**Three follow-up commits / issues for the roadmap:**

1. `feat(scan): highlight source regions on the photo` - return bounding boxes with each field and draw them on the image viewer when a field is focused.
2. `feat(expenses): duplicate detection` - perceptual-hash uploaded images and warn on "possible duplicate" (same merchant, date and total).
3. `feat(budgets): monthly category budgets` - budget per category with progress bars on the dashboard and an over-budget indicator.

## What's included (checklist)

- [x] React 18 + Vite 6 client (`client/`) with light/dark themes, responsive layout, accessible components
- [x] Node 20 + Express 4 server (`server/`) with validation, rate limiting, security headers, JSON-file persistence
- [x] Claude vision + structured outputs integration (`server/llm.js`) with friendly error mapping
- [x] Offline demo mode with six fixture receipts (`server/demo.js`) and matching sample images (`docs/samples/`)
- [x] 39 automated tests (`npm test`)
- [x] `run.sh` one-command launcher, `.nvmrc`, `.gitignore`, MIT `LICENSE`
- [x] `server/.env.example` (fully commented), lockfiles for root, server and client
- [x] `README.md` with local run steps, config table, API reference, troubleshooting
- [x] Screenshots: `docs/screenshot.png`, `screenshot-expenses.png`, `screenshot-dark.png`, `screenshot-mobile.png`

## Pre-push checklist

- [ ] `git status` shows **no** `server/.env` and no `server/data/` (both are in `.gitignore`)
- [ ] `grep -rnE "sk-ant-[A-Za-z0-9_-]{20,}" . --exclude-dir=node_modules` finds nothing (no real-looking API key anywhere)
- [ ] `npm test` passes
- [ ] `npm run build` succeeds
- [ ] `./run.sh` starts and http://localhost:3015 shows the app (badge: Demo mode)
- [ ] Screenshots in `docs/` are current
- [ ] README mentions your real GitHub username in the clone URL
- [ ] If a real API key was ever committed or pasted anywhere public: **revoke and rotate it** at console.anthropic.com, then rewrite history (for example with `git filter-repo`); deleting the file in a later commit is not enough

## Option A: publish as its own repository

Using the GitHub CLI (`gh auth login` first):

```bash
cd receipt-scanner
git init -b main
git add .
git status            # double-check: no .env, no node_modules, no server/data
git commit -m "feat: add ReceiptLens, an AI receipt scanner with expense dashboard"
gh repo create <your-github-username>/receipt-scanner --public --source=. --push \
  --description "ReceiptLens: AI receipt scanner. Claude vision extracts receipts into an editable table with a totals check; save, chart and export. React + Node. Works offline in demo mode."
gh repo edit --add-topic receipt-scanner --add-topic expense-tracker --add-topic claude --add-topic anthropic \
  --add-topic vision --add-topic ocr --add-topic structured-outputs --add-topic react --add-topic vite \
  --add-topic nodejs --add-topic express --add-topic full-stack --add-topic fintech --add-topic ai-app
```

Without the GitHub CLI: create an empty repository named `receipt-scanner` on github.com (no README, no .gitignore, no license), then:

```bash
cd receipt-scanner
git init -b main
git add .
git commit -m "feat: add ReceiptLens, an AI receipt scanner with expense dashboard"
git remote add origin https://github.com/<your-github-username>/receipt-scanner.git
git push -u origin main
```

## Option B: add it to an existing monorepo

From the root of your existing repository (for example a `small_projects` / `ai-projects` repo):

```bash
# copy the project in (without installed dependencies or build output)
rsync -a --exclude node_modules --exclude client/dist --exclude server/data --exclude server/.env \
  /path/to/receipt-scanner/ ./receipt-scanner/

git checkout -b feat/receipt-scanner
git add receipt-scanner
git status            # confirm only receipt-scanner/ files are staged
git commit -m "feat(receipt-scanner): add ReceiptLens AI receipt scanner"
git push -u origin feat/receipt-scanner
gh pr create --fill   # optional: open a pull request
```

The project is self-contained: run everything from inside its folder (`cd receipt-scanner && ./run.sh`). If your monorepo has a top-level README index, add a line such as:

```markdown
- [receipt-scanner](receipt-scanner/): ReceiptLens, AI receipt scanner (React + Node + Claude vision)
```

If you use the monorepo's `.gitignore` instead of the project's, make sure it ignores `node_modules/`, `.env`, `client/dist/` and `server/data/`.
