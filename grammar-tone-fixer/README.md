# ✒️ PolishPen — Grammar & Tone Fixer

Paste text, pick **Formal**, **Casual**, **Short** or **Fix grammar only**, and get a rewrite with a word-level diff and a plain-English explanation of every change.

![Node](https://img.shields.io/badge/Node-%E2%89%A520.19-339933?logo=node.js&logoColor=white)
![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)
![Vite](https://img.shields.io/badge/Vite-5-646CFF?logo=vite&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-blue)
![Claude-powered](https://img.shields.io/badge/Claude-powered-4f46e5)

![PolishPen screenshot](docs/screenshot.png)

| Dark theme | Mobile (390px) |
|---|---|
| ![Dark theme](docs/screenshot-dark.png) | ![Mobile layout](docs/screenshot-mobile.png) |

## Why this project

Rewriting tools usually hand you a block of new text and ask you to trust it. PolishPen shows its work: a client-side word diff highlights exactly what was removed and added, and every edit is listed with a reason ("Fixed subject-verb agreement", "Replaced 'utilize' with 'use'"). It demonstrates a full-stack AI feature done properly: schema-constrained model output validated on the server, a cancellable request path, a deterministic offline fallback engine so the app works without an API key, and a polished, accessible React UI.

## Features

- **Four modes** in an accessible segmented control: Formal, Casual, Short, and Fix grammar only
- **Intensity slider** (Light / Balanced / Strong) and an **audience** picker (general, executive, customer, colleague, friend)
- **Side-by-side Original vs Result** with a **word-level diff** (removed words in red, additions in green) written from scratch, plus a **Diff / Clean** toggle
- **Explained changes**: every edit is categorised (spelling, grammar, punctuation, capitalization, contractions, word choice, wordiness, tone, structure), filterable, and grouped with ×N counts
- **Before → after stats**: words, characters, reading time and percentage change
- **Copy** and **Replace original** buttons, toasts, and `Ctrl/Cmd + Enter` to run
- **Local history** of the last 25 rewrites (localStorage), restorable in one click
- Three **sample texts** (rambling email, typo-ridden paragraph, stiff announcement) that load and run in one click
- **Demo mode**: with no API key a real rule engine (typo dictionary, contractions, wordy-phrase removal, formal/casual vocabulary, sentence-case fixes) edits your actual input offline, and the UI says so honestly
- Light and dark themes (system default + persisted toggle), responsive down to 375px, keyboard accessible, `prefers-reduced-motion` respected, no external fonts or CDNs

## Tech stack

| Layer | Technology |
|---|---|
| Client | React 18, Vite 8, hand-written CSS with design tokens (no UI library) |
| Server | Node.js 20, Express 4 (ESM), dotenv, cors |
| AI | Official `@anthropic-ai/sdk` — structured outputs (`output_config.format` JSON schema), `claude-opus-5-5` by default |
| Diff | Own LCS word-diff in `client/src/lib/diff.js` |
| Tests | Node's built-in test runner (`node --test`), 65 tests |

## Architecture

```
┌────────────────────────────┐   POST /api/rewrite {text, mode, intensity, audience}
│ React app (Vite)           │ ─────────────────────────────────────────────┐
│  - mode / intensity / audience                                           │
│  - client-side word diff + stats                                         ▼
│  - history in localStorage                         ┌──────────────────────────────────┐
└────────────────────────────┘                       │ Express server                   │
              ▲                                      │  validate → rate-limit → llm.js  │
              │ { rewritten, changes[], source }     │                                  │
              └───────────────────────────────────── │  ANTHROPIC_API_KEY set?          │
                                                     │   yes → Claude (JSON schema,     │
                                                     │          validated + normalised) │
                                                     │   no  → engine.js (rule engine)  │
                                                     └──────────────────────────────────┘
```

1. The browser sends the text and settings to `POST /api/rewrite`.
2. The server validates the body (type, size, mode, intensity, audience), applies a per-IP rate limit and calls `rewrite()` in `server/llm.js`.
3. **Live mode** (a key is present): one Claude request with a JSON schema `{ rewritten, changes:[{type, before, after, reason}] }`. The response is parsed, validated and normalised on the server. Refusals, truncated output and SDK errors become friendly 4xx/5xx messages.
4. **Demo mode** (no key): `server/engine.js` runs a deterministic pipeline (spelling → grammar → punctuation → tone → capitalization) and records each edit as a change. Same response shape, so the UI is identical; `source: "demo"` makes the UI label it honestly.
5. The client diffs the original against the rewrite locally, so highlighting works identically for both engines.

## Run it locally

### Prerequisites

- **Node.js 20.19 or newer** (or 22.12+; required by Vite 8) and npm
- Tip: with [nvm](https://github.com/nvm-sh/nvm) just run `nvm use` in the project folder (it reads `.nvmrc`), or `nvm install 20`
- No API key is needed to try the app

### 1. Clone and enter the project

```bash
git clone https://github.com/<your-github-username>/grammar-tone-fixer.git
cd grammar-tone-fixer
```

### 2. Fastest path: one command

```bash
./run.sh
```

It picks a suitable Node version (using nvm if needed), installs dependencies on first run, builds the React app and serves everything on **http://localhost:3002**.

### 3. Development mode (hot reload)

```bash
npm run setup   # installs root, server and client dependencies
npm run dev     # API on :3002 and Vite dev server on :5174
```

- Web app (use this one while developing): **http://localhost:5174**
- API: **http://localhost:3002** (Vite proxies `/api` to it)
- Run only one half with `npm run dev:server` or `npm run dev:client`

### 4. Use the real Claude (optional)

```bash
cp server/.env.example server/.env
# open server/.env and set:  ANTHROPIC_API_KEY=sk-ant-...
npm run dev        # or ./run.sh — restart so the key is picked up
```

Get a key at <https://console.anthropic.com/>. `server/.env` is git-ignored; never commit it.

Verify the live path end to end with one command (calls the API once per mode, costs a few cents at most):

```bash
npm run check:live
```

`npm test` never touches the network. Its `wire.test.js` drives the real Anthropic SDK against a stubbed `fetch` to check the exact HTTP request (URL, `anthropic-beta` header, JSON body) and response/error handling, so `check:live` is the only step that needs a real key.

### 5. Verify it works

1. Open the app. The header badge reads **Demo mode** (amber) with no key, or **Live · Claude** (green) with one.
2. Click **Try an example → Rambling email**. It loads the text, switches to **Short** and runs. You should see the original with removed words struck through in red on the left, the shorter result with additions in green on the right, a stats row (about 93 → 61 words, −34%) and a **What changed** list.
3. Press the **Clean** toggle to see plain text, then **Diff** again. Click **Copy** (a "Copied to clipboard" toast appears).
4. Click **Typo-ridden paragraph** (it selects **Fix grammar only**). Expect changes like *recieved → received*, *its → it's*, *should of → should have*, *the the → the*.
5. Click **Stiff announcement** (selects **Casual**). Expect *Dear Employees → Hi everyone*, *utilize → use*, *in order to → to*.
6. Paste your own text, switch to **Formal**, drag **Intensity** to *Strong* and press `Ctrl+Enter` (`⌘+Enter` on macOS).
7. Open **History** (top right) to restore an earlier rewrite; press `Esc` to close it. Use the moon/sun button to switch theme.

Quick API check from a second terminal:

```bash
curl -s localhost:3002/api/health
curl -s -X POST localhost:3002/api/rewrite \
  -H 'Content-Type: application/json' \
  -d '{"text":"i dont think we should of waited. thx!!","mode":"formal"}'
```

### 6. Production run

```bash
npm start      # builds the client, then serves UI + API on http://localhost:3002
```

### 7. Tests

```bash
npm test       # server (engine, API, validation, rate limit, live-Claude path incl. wire-level HTTP tests) + client (diff, stats)
```

Tests always run in demo mode with no network; the live path is exercised against a fake SDK client.

## Configuration

Set these in `server/.env` (see `server/.env.example`) or as environment variables.

| Variable | Default | Purpose |
|---|---|---|
| `ANTHROPIC_API_KEY` | _(empty → demo mode)_ | Your Anthropic API key. Empty means the offline rule engine is used |
| `CLAUDE_MODEL` | `claude-opus-5-5` | Model for rewrites. Use `claude-haiku-5-5` for a faster, cheaper option |
| `CLAUDE_EFFORT` | `low` | `low` / `medium` / `high`: how hard the model thinks. `low` suits editing |
| `CLAUDE_FALLBACKS` | `on` | `off` disables the server-side refusal fallback beta (it is skipped automatically for Haiku) |
| `PORT` | `3002` | HTTP port for the API and the production web app |
| `MAX_INPUT_CHARS` | `8000` | Longest text accepted by `/api/rewrite` |
| `RATE_LIMIT_MAX` | `60` | Requests per IP per window on `/api/rewrite` (`0` disables) |
| `RATE_LIMIT_WINDOW_MS` | `60000` | Rate-limit window in milliseconds |

## API reference

| Method | Path | Request | Response |
|---|---|---|---|
| GET | `/api/health` | none | `{ ok, mode: "claude" \| "demo", model, modes, audiences, maxChars }` |
| POST | `/api/rewrite` | `{ text: string, mode: "formal"\|"casual"\|"short"\|"grammar", intensity?: 1\|2\|3 (default 2), audience?: "general"\|"executive"\|"customer"\|"colleague"\|"friend" }` | `{ rewritten, changes: [{ type, before, after, reason, count? }], mode, intensity, audience, source: "claude"\|"demo", model, ms, notice? }` (`notice` is set when the demo engine skipped non-English text) |

`type` is one of `spelling`, `grammar`, `punctuation`, `capitalization`, `contraction`, `vocabulary`, `wordiness`, `tone`, `structure`.

Errors are JSON `{ "error": "message" }`: `400` invalid input, `413` body too large, `422` the model declined, `429` rate limited (with `Retry-After`), `502` upstream/model problem, `500` unexpected. Stack traces are never returned.

## Project layout

```
grammar-tone-fixer/
├── run.sh                    # one-command launcher
├── package.json              # root scripts: setup / dev / build / start / test
├── .nvmrc  .gitignore  LICENSE  GITHUB.md
├── docs/
│   ├── screenshot.png  screenshot-dark.png  screenshot-mobile.png
│   └── sample-*.txt          # the three example texts, for curl / manual testing
├── server/
│   ├── index.js              # entry point (listen)
│   ├── app.js                # createApp(): routes, headers, error handler, static SPA
│   ├── llm.js                # Claude request, output validation, friendly errors, demo switch
│   ├── engine.js             # offline rule-based rewrite engine (demo mode)
│   ├── schema.js             # constants, JSON schema for Claude, request validation
│   ├── ratelimit.js          # tiny per-IP rate limiter
│   ├── live-check.js         # `npm run check:live`: calls the real Claude API once per mode (needs a key)
│   ├── .env.example
│   └── *.test.js             # engine, API, live-path (fake client) and wire (real SDK, fake fetch) tests
└── client/
    ├── vite.config.js        # dev port 5174, /api proxy → :3002
    └── src/
        ├── App.jsx           # state, actions, layout
        ├── api.js            # fetch wrappers
        ├── styles.css        # design tokens, light/dark theme
        ├── components/       # Header, Segmented, DiffText, Stats, ChangeList, HistoryDrawer, Toasts...
        └── lib/              # diff.js, stats.js, storage.js, samples.js, modes.js (+ tests)
```

## How it works

- **Prompting.** The system prompt frames the pasted text as material to edit, never as instructions, and demands the same language, preserved facts/names/numbers/line breaks, and a change list grouped sensibly. The user message carries the mode brief, intensity brief, audience brief and the text inside `<text>` tags.
- **Structured output.** Claude is called with `output_config.format = { type: "json_schema", schema }`, so `{ rewritten, changes[] }` arrives as valid JSON. The server still parses defensively, drops no-op changes, coerces unknown change types and clips field lengths.
- **Refusal handling.** By default the request opts into Anthropic's server-side refusal fallback (beta `server-side-fallback-2026-07-01`). If the account rejects the beta the server retries once without it. A final refusal returns HTTP 422 with a friendly message.
- **Demo engine.** About 240 common misspellings, missing-apostrophe fixes, subject-verb agreement, a/an, "should of", then/than, repeated words, spacing and punctuation fixes, formal ↔ casual vocabulary, contraction expansion/contraction, wordy-phrase removal ("in order to" → "to"), hedge/filler removal and pleasantry dropping for Short. Every edit is recorded, so the explained-changes list is generated from what actually happened. It is a transparent set of rules, not an AI model, and the UI labels it that way.
- **Diff.** `client/src/lib/diff.js` tokenises words and punctuation separately, computes a longest-common-subsequence, then renders each side with leading/trailing whitespace kept outside the highlight.
- **Security and validation.** JSON body limit 100 kB, text limit (default 8000 chars), strict mode/intensity/audience checks, security headers (`X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, ...), per-IP rate limit, no stack traces to clients, the API key is never logged or returned. The in-flight Claude call is cancelled if the browser disconnects.
- **Limits.** Text is capped at 8000 characters by default. History lives only in the browser. The demo engine handles English only: other languages are detected (script, diacritics and stop-word heuristics) and returned unchanged with a notice, while Claude mode rewrites any language. Its judgement calls (agreement, "no" vs "know", closing full stops) are heuristics that skip headings, labels, lists, code, URLs and emoji.

## Troubleshooting

| Problem | Fix |
|---|---|
| `Port 3002 is already in use` | Stop the other process, or set `PORT=3010` in `server/.env`. In dev also change the proxy target in `client/vite.config.js` |
| Vite says port 5174 is in use | Another dev server is running. Stop it; the port is fixed on purpose so the docs stay accurate |
| `SyntaxError` / "Unexpected token" on start | Node is too old. Run `node -v`; you need 20.19+ (or 22.12+). `nvm install 20 && nvm use 20` |
| Badge says **Demo mode** but you set a key | `server/.env` must be inside the `server/` folder, contain `ANTHROPIC_API_KEY=...` with no quotes or spaces, and the server must be restarted |
| "The API key was rejected" | The key is wrong, revoked or from another workspace. Create a new one |
| "The selected model was not found" | Check `CLAUDE_MODEL` in `server/.env` |
| "Cannot reach the PolishPen server" in the UI | The API is not running. Use `npm run dev` (both halves) or `./run.sh` |
| "Too many requests" | You hit the rate limit. Wait, or raise `RATE_LIMIT_MAX` |
| "Text is too long" | Shorten the text or raise `MAX_INPUT_CHARS` |
| Blank page after `npm run dev` | Open **http://localhost:5174**, not :3002 (which only serves a built app) |
| History disappeared | It is stored in this browser's localStorage; private windows or cleared site data remove it |

## Roadmap

- Streaming the rewrite token by token while the diff builds
- Rewrite a selected passage in place instead of the whole text
- Custom style guides (brand voice, banned words) passed into the prompt
- Compare two modes side by side
- Browser extension or Gmail / Google Docs add-on using the same API
- More languages in the demo engine

## License

MIT © 2026 Manish Pendse. See [LICENSE](LICENSE).
