# 📄 DocTalk: Chat with your PDF

**Upload a PDF, ask questions in plain English, and get streaming answers with numbered citations that open the exact supporting passage and jump to the page.**

![Node](https://img.shields.io/badge/node-%3E%3D18.11-339933?logo=node.js&logoColor=white)
![React](https://img.shields.io/badge/react-18-61DAFB?logo=react&logoColor=black)
![Vite](https://img.shields.io/badge/vite-6-646CFF?logo=vite&logoColor=white)
![License](https://img.shields.io/badge/license-MIT-e11d48)
![Claude-powered](https://img.shields.io/badge/Claude--powered-citations-e11d48)

![DocTalk screenshot: PDF on the left, chat with citations on the right](docs/screenshot.png)

| Dark theme (extracted-text view with the cited passage highlighted) | Mobile (390 px) |
|---|---|
| ![Dark theme](docs/screenshot-dark.png) | ![Mobile](docs/screenshot-mobile.png) |

## Why this project

"Chat with a document" demos usually stop at a text box that returns an answer you have to trust. DocTalk is built around **verifiability**: every claim carries a numbered citation that maps to `{page, quote}`, the quote is shown with the question's keywords highlighted, and one click jumps the embedded PDF to that page. It demonstrates a complete retrieval-augmented generation (RAG) pipeline written by hand (page-aware chunking, BM25 retrieval, citation mapping), streaming over Server-Sent Events, Claude's native **Citations** feature, and a polished split-view React UI, and it runs fully offline in a demo mode so anyone can try it without an API key.

## Features

- **Drag-and-drop PDF upload** (20 MB limit, validated by type and by `%PDF-` magic bytes) with upload and extraction progress
- **Server-side text extraction per page** with `pdfjs-dist` (pure JavaScript, no native build step)
- **Clear errors**: scanned or image-only PDFs ("No extractable text found"), password-protected and corrupted files, wrong file type, files over 20 MB
- **Page-aware chunking** (about 800 characters with about 120 characters of overlap; chunks never cross a page, so every citation has exactly one page)
- **BM25 retrieval written from scratch** (stemming, stop words, section-heading context) returning the top-k passages for each question
- **Streaming answers** over SSE with a Stop button, a "Searching the document..." state and a live cursor
- **Numbered citations `[1] [2]`** inside the answer and as "Sources" chips; each opens a popover with the exact passage, the keywords highlighted, "Go to page N" and "Copy quote"
- **Split view**: the original PDF (`<iframe>` with `#page=N`, so citations jump to the page) or an **Extracted text** view that highlights the cited passage
- **Multiple documents** with a library sidebar and switcher, per-document chat history (saved in your browser), delete with confirmation
- **Suggested questions** generated from the document (Claude in live mode, headings and key terms in demo mode)
- **"I couldn't find that in the document"** instead of guessing, in both modes
- **Try the sample PDF** button (a fictional 6-page Remote Work Policy, regenerable with one script)
- Light and dark themes (follows your OS, with a toggle), responsive down to 375 px, keyboard accessible, `prefers-reduced-motion` respected
- **Demo mode** (no API key): a deterministic extractive engine that quotes the best-matching sentences with real citations, clearly labelled in the UI

## Tech stack

| Layer | Technology |
|---|---|
| Client | React 18, Vite 6, hand-written CSS (design tokens, light/dark), no UI library |
| Server | Node.js 20 (18.11+ supported), Express 4 (ESM), `multer` 2 for uploads, `cors`, `dotenv` |
| PDF | `pdfjs-dist` 4 (legacy build, text extraction in Node) |
| Retrieval | Page-aware chunker + BM25 index, both implemented in this repo |
| AI | `@anthropic-ai/sdk` with streaming and the **Citations** feature (plain-text document blocks), structured JSON output for suggested questions |
| Tests | `node --test` (units, API, SSE streaming, and the live-Claude path through a fake SDK client) |
| Sample data | `pdfkit` (dev dependency) generates `docs/sample.pdf` |

## Architecture

```
Browser (React)                         Express API                          Claude (live mode)
┌─────────────────────┐   multipart    ┌──────────────────────────┐
│ Sidebar  Viewer Chat│ ─────────────▶ │ POST /api/documents      │
│                     │                │  multer → pdfjs → chunks │
│                     │                │  → server/data/<id>/     │
│                     │   JSON + SSE   │ POST /api/documents/:id/ask
│  citation popover ◀─┼─────────────── │  BM25 top-k passages ──────┐
│  PDF #page=N jump   │  sources,      │  ┌─────────────────────┐   │ messages.stream()
└─────────────────────┘  token,        │  │ llm.js              │ ◀─┘  + document blocks
                         citation,     │  │  key set → Claude ──┼───────────────▶ citations_delta
                         done          │  │  no key  → demo.js  │   (extractive, offline)
                                       │  └─────────────────────┘
                                       └──────────────────────────┘
```

**Request flow.** (1) An upload goes through `multer` (memory storage, 20 MB cap), `pdfjs-dist` extracts the text of every page, the chunker splits each page into overlapping chunks, and the store writes `original.pdf` plus `doc.json` (pages, chunks, metadata) to `server/data/documents/<id>/`. (2) A question is posted to `/api/documents/:id/ask`. The server retrieves the top-k chunks with BM25 (follow-up questions such as "and for contractors?" borrow terms from the previous answered question), opens an SSE stream and sends a `sources` event. (3) `llm.js` streams the answer as `token` events, emits a `citation` event the moment each citation is known, and finishes with `done` (full answer plus the citation list). (4) The client renders `[n]` markers as chips; clicking one opens the popover and moves the viewer to `#page=N`.

**Demo vs live.** There is a single switch: `ANTHROPIC_API_KEY`. With a key, each retrieved chunk becomes a plain-text `document` block with `citations: {enabled: true}`, Claude writes the answer, and every `citations_delta` (a `char_location` that points at a block, hence a page, plus the exact `cited_text`) becomes a numbered citation. Without a key, `demo.js` ranks the sentences of the retrieved chunks against the question and quotes the best ones, so retrieval, citation chips, the popover and the page jumps all behave the same way. The header badge shows **Live · Claude** or **Demo mode**, and demo answers are labelled as extracted.

## Run it locally

### Prerequisites

- **Node.js 18.11 or newer** (Node 20 recommended; the repo has an `.nvmrc`) and **npm**
- Tip: with [nvm](https://github.com/nvm-sh/nvm), run `nvm install 20 && nvm use 20`; inside this folder `nvm use` reads `.nvmrc`
- An Anthropic API key is **optional** (step 4); everything works in demo mode without one

### 1. Clone and enter the project

```bash
git clone https://github.com/<your-github-username>/chat-with-pdf.git
cd chat-with-pdf
```

### 2. Fastest path: one command

```bash
./run.sh
```

It picks a suitable Node (using nvm if your default is too old), installs dependencies on the first run, builds the React app and serves everything at **http://localhost:3007**. Open that URL.

### 3. Development mode (hot reload)

```bash
npm run setup   # installs root, server and client dependencies
npm run dev     # starts the API and the Vite dev server together
```

- Web app (hot reload): **http://localhost:5179**
- API: **http://localhost:3007** (Vite proxies `/api` to it)

You can also run the halves separately with `npm run dev:server` and `npm run dev:client`.

### 4. Add your Anthropic API key (optional, for written answers)

```bash
cp server/.env.example server/.env
# open server/.env and set:  ANTHROPIC_API_KEY=sk-ant-...
```

Restart the server (`./run.sh` or `npm run dev`). The header badge changes from **Demo mode** to **Live · Claude**. Optional settings (model, effort, port, limits) are documented inside `.env.example` and in the table below. The `.env` file is git-ignored.

### 5. Verify it works (60-second walkthrough)

1. Open the app. The header shows the **Demo mode** badge (or **Live · Claude** with a key).
2. Click **Try the sample PDF**. The sample Remote Work Policy opens on the left and **suggested questions** appear on the right.
3. Ask: `How much is the home office stipend and the monthly internet allowance?` You should get two bullet points quoting **$600** and **$45**, each followed by a numbered citation chip, and "Sources" chips reading **Page 3**.
4. Click the **1** chip. A popover shows the exact passage with the matching words highlighted. Click **Go to page 3** (or just click the chip: the PDF viewer already jumped there).
5. Switch the left panel to **Text**. The cited passage is highlighted in the extracted text of page 3.
6. Ask: `What should I do if a device is lost or stolen?` The answer cites **Page 4** (report it within 2 hours).
7. Ask: `What is the capital of France?` DocTalk replies **"I couldn't find that in the document."** and shows no sources.
8. Ask: `Summarize this document` to get a one-line-per-section overview with citations across several pages.
9. Drag any text-based PDF onto the window to upload it, and use the sidebar to switch between documents. Try the delete button (it asks for confirmation).
10. Upload a scanned/image-only PDF to see the "No extractable text found" error.

### 6. Production run

```bash
npm start   # builds the client, then serves UI + API from http://localhost:3007
```

Use `PORT=8080 npm start` (or set `PORT` in `server/.env`) to change the port.

### 7. Tests

```bash
npm test    # 38 tests: chunker, BM25, extraction, demo engine, REST API, SSE streaming, live-Claude path (fake client + wire-level mock of the Messages API)
```

The tests run in demo mode, boot the real Express app on an ephemeral port with a temporary data folder, and ingest `docs/sample.pdf`.

## Configuration

Set these in `server/.env` (copy `server/.env.example`) or as environment variables.

| Variable | Default | Purpose |
|---|---|---|
| `ANTHROPIC_API_KEY` | _(empty: demo mode)_ | Your Anthropic API key. Empty means offline demo mode. |
| `CLAUDE_MODEL` | `claude-opus-5-5` | Model that writes answers and suggested questions (e.g. `claude-haiku-5-5` for a cheaper, faster option) |
| `CLAUDE_EFFORT` | `low` | `low`, `medium` or `high`: how much the model thinks before answering. Sent as `output_config.effort`. |
| `CLAUDE_FALLBACKS` | _(on)_ | Server-side refusal fallback (beta `server-side-fallback-2026-07-01`, `fallbacks: "default"`): if a safety classifier declines a request, the API re-runs it on Anthropic's recommended fallback model within the same stream. Sent automatically for the models that support it (Opus 5/5.5, Fable 5.x, Sonnet 5.5) and never for others (for example Haiku, where it would be rejected). Set `off` to disable. |
| `PORT` | `3007` | Port of the API and (in production) the web app |
| `DATA_DIR` | `server/data` | Where uploaded PDFs and extracted text are stored |
| `RETRIEVAL_TOP_K` | `6` | Passages retrieved per question |
| `MAX_PAGES` | `400` | Reject PDFs with more pages than this |
| `RATE_LIMIT_MAX` | `60` | Requests per window per IP for upload, sample and ask endpoints (`0` disables) |
| `RATE_LIMIT_WINDOW_MS` | `60000` | Rate-limit window length |

## API reference

| Method | Path | Request | Response |
|---|---|---|---|
| GET | `/api/health` | none | `{ ok, mode: "claude" \| "demo", model }` |
| GET | `/api/documents` | none | Array of `{ id, name, size, pageCount, charCount, chunkCount, createdAt, ... }` (newest first) |
| POST | `/api/documents` | `multipart/form-data`, field `file` (PDF, max 20 MB) | `201` document summary (`200` with `duplicate: true` if the identical file exists). Errors: `400` no file, `413` too large / too many pages, `415` not a PDF, `422` no extractable text / encrypted / corrupted |
| POST | `/api/documents/sample` | none | Loads `docs/sample.pdf`; same response as an upload |
| GET | `/api/documents/:id` | none | Summary plus `pages: [{ page, text }]` (used by the text view) |
| GET | `/api/documents/:id/file` | none | The original PDF (`application/pdf`, inline) |
| GET | `/api/documents/:id/suggestions` | none | `{ mode, questions: string[] }` (cached per document and mode) |
| DELETE | `/api/documents/:id` | none | `204` (removes the PDF and the extracted JSON) |
| POST | `/api/documents/:id/ask` | JSON `{ question (max 1000 chars), history?: [{ role, content }] }` | SSE stream, see below |

**SSE events** from `/ask`:

| Event | Data |
|---|---|
| `sources` | `{ overview, sources: [{ id, page, text, score }] }` the retrieved passages |
| `token` | `{ text }` a piece of the answer (Markdown) |
| `citation` | `{ n, page, quote, chunkId, terms }` a numbered citation, sent when first known |
| `done` | `{ answer, citations, found, mode }` final answer; `found` is `false` for "couldn't find that" |
| `error` | `{ message }` a friendly error (no `done` follows) |

Errors are JSON `{ error, code? }` with no stack traces.

## Project layout

```
chat-with-pdf/
├── run.sh                       # one-command launcher (Node check, install, build, serve)
├── package.json                 # root scripts: setup, dev, dev:server, dev:client, build, start, test
├── package-lock.json            # (server/ and client/ have their own package.json + lockfile)
├── .nvmrc  .gitignore  LICENSE
├── README.md  GITHUB.md         # docs, and everything needed to publish on GitHub
├── docs/
│   ├── sample.pdf               # fictional 6-page Remote Work Policy
│   └── screenshot*.png          # light, dark, mobile
├── server/
│   ├── package.json             # server dependencies and scripts (start, dev, test, make-sample)
│   ├── index.js                 # starts the HTTP server
│   ├── env.js                   # loads server/.env
│   ├── app.js                   # createApp(): routes, uploads, SSE, error handler
│   ├── pdf.js                   # pdfjs-dist text extraction + PDF validation
│   ├── chunker.js               # page-aware chunking (~800 chars, ~120 overlap)
│   ├── bm25.js                  # BM25 index
│   ├── text.js                  # tokenizer, stemmer, sentence splitter
│   ├── retrieval.js             # question → top-k passages (follow-ups, overview questions)
│   ├── llm.js                   # Claude streaming + Citations, suggestions, friendly errors
│   ├── demo.js                  # offline extractive engine + heuristic suggestions
│   ├── store.js                 # document store (server/data/documents/<id>/)
│   ├── middleware.js            # security headers + per-IP rate limiter
│   ├── scripts/make-sample-pdf.mjs
│   ├── test/                    # units, api, live (fake SDK client)
│   ├── testkit.js               # test helpers
│   └── .env.example
└── client/
    ├── index.html               # Vite entry (theme applied before first paint)
    ├── package.json             # client dependencies and scripts (dev, build, preview)
    ├── vite.config.js           # dev port 5179, proxy /api → 3007
    └── src/
        ├── main.jsx             # React entry
        ├── App.jsx              # state: documents, chats, streaming, upload, viewer
        ├── util.js              # localStorage wrapper, formatting helpers
        ├── api.js               # REST helpers, upload progress, SSE reader
        ├── highlight.js         # quote and keyword highlighting
        ├── styles.css           # design tokens, light/dark, responsive layout
        └── components/          # Sidebar, Viewer, Chat, Markdown, CitationPopover, Welcome, Overlays, Icons
```

## How it works

- **Extraction.** `pdfjs-dist` reads each page's text items; items on one baseline become a line, and larger gaps or font-size changes (headings) become paragraph breaks. Bare page-number footers are dropped. If the whole document has fewer than 20 characters of text it is rejected as scanned or image-only.
- **Chunking.** Paragraphs, bullet items and headings are split into sentences and packed into chunks of about 800 characters; the tail of each chunk (about 120 characters) is repeated at the start of the next. Chunks never cross a page boundary and remember the section heading in force, so retrieval still "knows" it is in "Working from abroad" in a later chunk.
- **Retrieval.** BM25 (k1 = 1.4, b = 0.75) over stemmed, stop-word-filtered terms. Short elliptical follow-ups reuse terms from the previous question only if it was answered. "Summarize"-style questions bypass BM25 and sample passages across the pages.
- **Live answers.** Each retrieved chunk is sent as a plain-text `document` block (`title: "Page N"`, `citations: {enabled: true}`) followed by the question. The system prompt allows only the supplied excerpts, requires the exact reply "I couldn't find that in the document." when they do not answer the question, and tells the model that citation markers are added automatically. `citations_delta` events (`char_location`) are mapped back to `{page, quote}`, de-duplicated, numbered in order of first use, and a `[n]` marker is streamed after the text block they belong to.
- **Demo answers.** Candidate sentences from the top chunks are scored by the IDF-weighted share of question terms they cover (with a bonus for numbers when the question asks "how much/many/when", pronoun-led sentences pull in the previous sentence, and a greedy cover picks complementary sentences for multi-part questions). If the best sentence covers under 40% of the question's weight, the answer is "couldn't find that".
- **Security and validation.** Upload type, size, magic bytes and page count are checked; document ids must be 12 hex characters (no path traversal); JSON bodies are capped at 100 kB; questions at 1000 characters; security headers are set; AI endpoints are rate limited per IP; errors never include stack traces; the API key is read only from the environment and never logged or returned.
- **Limits.** Only text-based PDFs are supported (no OCR). Retrieval sends at most `RETRIEVAL_TOP_K` passages, so very broad questions about huge documents may miss material. Chat history lives in your browser's `localStorage`; documents live on the server's disk.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `Port 3007 is already in use` | Another process uses the port. Stop it, or run with `PORT=3010 ./run.sh` (and use that URL). In dev mode also update the proxy target in `client/vite.config.js`. |
| `SyntaxError` / `Unexpected token` or "Node.js 18.11+ is required" | Your Node is too old. Run `nvm install 20 && nvm use 20`, or install Node 20 from nodejs.org. `./run.sh` tries nvm automatically. |
| Badge says **Demo mode** but you set a key | The key must be in `server/.env` (not the project root) as `ANTHROPIC_API_KEY=...` with no quotes or spaces; restart the server. |
| "The Anthropic API key was rejected" | The key is invalid or revoked. Create a new one and update `server/.env`. |
| "The configured model was not found" | Check `CLAUDE_MODEL` in `server/.env` (default `claude-opus-5-5`). |
| "No extractable text found" | The PDF is a scan or image-only. Run OCR first (for example with `ocrmypdf`) and upload again. |
| "File too large" | The limit is 20 MB. Compress the PDF or split it. |
| PDF pane is blank or shows a download prompt | Some browsers cannot display PDFs inline. Use the **Text** view, or the "open in new tab" button. |
| Upload works but the page says it cannot reach the server | The API is not running. Start it with `npm run dev` or `./run.sh`. |
| `Too many requests` | The per-IP limiter tripped. Raise `RATE_LIMIT_MAX` or set it to `0` for local use. |
| Fresh start | Stop the server and delete `server/data/` (it only contains uploaded PDFs and extracted text). |

## Roadmap

- OCR fallback for scanned PDFs (Tesseract or a vision-capable model)
- Hybrid retrieval: BM25 plus embeddings, with a reranker
- Highlight the cited passage directly on the rendered PDF page (pdf.js text layer)
- Cross-document questions and per-user accounts with a real database
- Conversation export (Markdown) and shareable read-only links
- Prompt caching for long chats

## License

[MIT](LICENSE) © 2026 Manish Pendse
