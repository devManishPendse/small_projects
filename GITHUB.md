# Publishing DocTalk on GitHub

Everything you need to put this project on GitHub. Replace `<your-github-username>` with your handle.

## Repository settings

| Field | Suggestion |
|---|---|
| **Repository name** | `chat-with-pdf` |
| **About / description** (<= 300 chars) | `Chat with your PDF: upload a document, ask questions, get streaming answers with numbered citations that open the exact passage and jump to the page. React + Node + Claude Citations, with a hand-written BM25 retriever and an offline demo mode.` |
| **Website** | Leave empty, or the URL of a hosted demo (for example a Render or Fly.io deployment) once you have one |
| **Topics** (14) | `chat-with-pdf` `rag` `retrieval-augmented-generation` `bm25` `citations` `claude` `anthropic` `llm` `react` `vite` `nodejs` `express` `pdf` `sse` |
| **Social preview text** | `DocTalk: chat with your PDF. Answers you can verify, with page-level citations.` (upload `docs/screenshot.png` as the social preview image in Settings > General) |
| **Visibility** | Public |
| **License** | MIT (already in `LICENSE`) |

### Pinned repo / portfolio blurb (2 sentences)

> **DocTalk** is a full-stack "chat with your PDF" app whose answers carry numbered citations that open the exact supporting passage and jump the embedded PDF to the right page. It pairs a hand-written page-aware chunker and BM25 retriever with Claude's Citations feature (and an offline demo mode), streamed to a React split-view UI over Server-Sent Events.

### Resume bullets

- Built **DocTalk**, a full-stack RAG application (React 18, Node/Express, Claude API) that answers questions about uploaded PDFs with verifiable page-level citations streamed over SSE.
- Implemented the retrieval pipeline from scratch: per-page text extraction with `pdfjs-dist`, page-aware chunking (about 800 characters, 15% overlap) and a BM25 ranker with stemming and section-heading context, with no vector database or retrieval framework.
- Integrated Claude's native Citations feature (`char_location` mapped back to `{page, quote}`), added an offline extractive demo mode, and covered the system with 30+ automated tests, including the live-API path via a fake SDK client.

## First commit

**Suggested first commit message** (Conventional Commits):

```
feat: add DocTalk, a chat-with-your-PDF app with page-level citations

React + Vite split-view UI, Express API with PDF upload and text extraction,
page-aware chunking, BM25 retrieval, Claude Citations streaming over SSE,
offline demo mode, sample PDF and tests.
```

**Three follow-up commits / issues for the roadmap**

1. `feat(pdf): OCR fallback for scanned PDFs` (detect "no extractable text" and offer Tesseract or a vision model)
2. `feat(retrieval): hybrid BM25 + embeddings with reranking` (benchmark against the BM25-only baseline on a small question set)
3. `feat(viewer): highlight the cited passage on the rendered PDF page` (use the pdf.js text layer instead of the browser viewer)

## What's included (checklist)

- [x] React 18 + Vite 6 client (`client/`) and Express 4 API (`server/`), each with a `package.json` and lockfile
- [x] Root `package.json` with `setup`, `dev`, `dev:server`, `dev:client`, `build`, `start`, `test`
- [x] `run.sh` one-command launcher (Node 18.11+ check, nvm fallback, install, build, serve)
- [x] `README.md` with local-run steps, configuration, API reference, architecture and troubleshooting
- [x] `docs/sample.pdf` (+ generator script `server/scripts/make-sample-pdf.mjs`) and three screenshots
- [x] `server/.env.example` (fully commented), `.nvmrc`, `.gitignore`, MIT `LICENSE`
- [x] Automated tests (`npm test`): chunker, BM25, extraction, demo engine, REST API, SSE, live path with a fake client
- [x] Demo mode (no API key needed) and live Claude mode with Citations

## Pre-push checklist

- [ ] `server/.env` does **not** exist in the folder you are about to commit (it is git-ignored, but check with `git status`)
- [ ] `server/data/` (uploaded PDFs) and `node_modules/` are not staged: `git status --short` should list only source files
- [ ] `npm test` passes
- [ ] `npm run build` succeeds
- [ ] `git diff --cached | grep -i "sk-ant"` prints nothing
- [ ] If a key was ever pasted into a tracked file or a commit, **revoke and rotate it** in the Anthropic Console before pushing (deleting the file is not enough; it stays in git history)
- [ ] The three screenshots in `docs/` look right and `README.md` image links resolve

## Option A: publish as its own repository

Run from inside the `chat-with-pdf` folder.

With the GitHub CLI (`gh`):

```bash
git init -b main
git add .
git status --short            # sanity check: no .env, no node_modules, no server/data
git commit -m "feat: add DocTalk, a chat-with-your-PDF app with page-level citations"
gh repo create <your-github-username>/chat-with-pdf --public --source=. --remote=origin --push \
  --description "Chat with your PDF: streaming answers with numbered, page-level citations. React + Node + Claude Citations, hand-written BM25 retrieval, offline demo mode."
gh repo edit --add-topic chat-with-pdf,rag,retrieval-augmented-generation,bm25,citations,claude,anthropic,llm,react,vite,nodejs,express,pdf,sse
```

Without the GitHub CLI (create an empty repo named `chat-with-pdf` on github.com first, with no README or license):

```bash
git init -b main
git add .
git commit -m "feat: add DocTalk, a chat-with-your-PDF app with page-level citations"
git remote add origin https://github.com/<your-github-username>/chat-with-pdf.git
git push -u origin main
```

## Option B: add it to an existing monorepo

From the root of your existing repository (for example one that holds several `small_projects`):

```bash
cp -r /path/to/chat-with-pdf ./chat-with-pdf
rm -rf chat-with-pdf/node_modules chat-with-pdf/client/node_modules chat-with-pdf/server/node_modules chat-with-pdf/client/dist chat-with-pdf/server/data
git checkout -b feat/chat-with-pdf
git add chat-with-pdf
git status --short            # only files under chat-with-pdf/ should be listed
git commit -m "feat(chat-with-pdf): add DocTalk, a chat-with-your-PDF app with page-level citations"
git push -u origin feat/chat-with-pdf
```

Then open a pull request, or merge into `main` if you work solo. The project's own `.gitignore` keeps `node_modules`, `.env`, build output and uploaded documents out of the repository. If your monorepo README lists projects, add a line such as:

```markdown
- [DocTalk](chat-with-pdf/): chat with your PDF, with page-level citations (React + Node + Claude)
```

After publishing, set the About text, topics and social preview image from the table above (Settings > General).
