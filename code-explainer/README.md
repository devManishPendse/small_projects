# 🔍 CodeLens: Code Explainer

**Paste any code, get a plain-English explanation: a one-line summary, a walkthrough linked to line numbers, complexity, bug hints and a glossary.**

![Node](https://img.shields.io/badge/node-%5E20.19%20%7C%7C%20%3E%3D22.12-339933?logo=node.js&logoColor=white)
![React](https://img.shields.io/badge/react-18-61DAFB?logo=react&logoColor=black)
![Express](https://img.shields.io/badge/express-4-000000?logo=express&logoColor=white)
![License](https://img.shields.io/badge/license-MIT-7c3aed)
![Claude-powered](https://img.shields.io/badge/Claude--powered-structured%20JSON-6d28d9)

![CodeLens screenshot](docs/screenshot.png)

| Dark theme | Mobile (390px) |
| --- | --- |
| ![Dark theme](docs/screenshot-dark.png) | ![Mobile layout](docs/screenshot-mobile.png) |

## Why this project

Reading unfamiliar code (a legacy function, a dense SQL query, a regex someone wrote in 2016) is slow, and a wall of AI text does not tell you *which lines* it is talking about. CodeLens answers in a structured way: every walkthrough step carries a line range, so clicking a step highlights exactly that code. It demonstrates **structured LLM output** (a JSON schema validated server-side), a **graceful offline fallback** (a deterministic rule-based engine, so the app is fully usable without an API key) and a polished, accessible React UI.

## Features

- **Code editor with line numbers**, language **auto-detection** plus a manual override (JavaScript/TypeScript, Python, Java, C#, Go, Rust, C, C++, SQL, Bash, HTML, CSS, JSON, regular expressions)
- **Four explanation levels**: ELI5, Beginner, Intermediate, Expert (same code, different depth and vocabulary)
- **Structured output sections**: one-line summary, "What it does", step-by-step walkthrough, time/space complexity, potential bugs and edge cases (with severity), improvement suggestions and a glossary
- **Click a step, see the lines**: the highlighted code view jumps to the step's range; click a code line to find its step; previous/next step buttons; bug markers in the gutter
- **Copy as Markdown** (and download `.md`) for pull requests, docs and tickets
- **Syntax highlighting** with highlight.js *core* and only the 14 languages needed (the whole app is ~82 kB gzipped)
- **Demo mode (no API key needed)**: a real analyser over your input: functions, classes, loops, conditionals, imports, async/await, React hooks, goroutines/channels, SQL clauses and joins, regex pieces, CSS rules, HTML structure, JSON shape; complexity guessed from loop nesting and recursion; bug hints such as `==` vs `===`, missing `await`, `SELECT *`, `UPDATE` without `WHERE`, mutable default arguments, unquoted shell variables
- **Live mode (Claude)**: structured outputs (JSON schema) with server-side validation, cancel support and friendly errors
- **Example snippets** in one click: debounce, SQL join, Python decorator, regex, React hook, Go worker pool, Bash backup script, Java, CSS
- Light/dark themes (follows your OS, with a persisted toggle), responsive down to 375px, keyboard accessible, `prefers-reduced-motion` respected, loading skeletons, empty and error states with retry, toasts

## Tech stack

| Layer | Technology |
| --- | --- |
| Frontend | React 18, Vite 8, hand-written CSS (design tokens, no UI library) |
| Highlighting | highlight.js core + 14 registered languages |
| Backend | Node.js 20.19+ / 22.12+, Express 4, ESM, `cors`, `dotenv` |
| AI | `@anthropic-ai/sdk` (Messages API, structured outputs via `output_config.format`), default model `claude-opus-5-5` |
| Offline engine | Rule-based analysers per language family (brace languages, Python, SQL, Bash, HTML/CSS/JSON, regex) |
| Tests | Node's built-in test runner (`node --test`), 57 tests |

## Architecture

```text
┌───────────────────────────┐   POST /api/explain    ┌───────────────────────────────────────────┐
│  React + Vite (client)    │ ─────────────────────▶ │  Express (server)                         │
│  editor · level · steps   │ ◀───────────────────── │  validate ▸ rate limit ▸ explain()        │
│  highlight.js (core)      │  { explanation, meta,  │                                           │
└───────────────────────────┘    markdown }          │   ANTHROPIC_API_KEY set?                  │
                                                      │     yes ─▶ llm.js ─▶ Claude (JSON schema) │
                                                      │     no  ─▶ demo/ rule-based engine        │
                                                      │   ▸ normalizeExplanation() (both paths)   │
                                                      └───────────────────────────────────────────┘
```

**Request flow.** The browser posts `{ code, language, level }`. The server validates the body (type, size, known language/level), runs the per-IP rate limiter, resolves `auto` language with a small heuristic detector, then calls `explain()`. If `ANTHROPIC_API_KEY` is set it sends the **line-numbered** code to Claude with a JSON schema; otherwise the offline engine produces an object with the *same shape*. Either way the result passes through `normalizeExplanation()`, which clamps line ranges, caps lengths, drops malformed items and guarantees the UI never receives unexpected data. The response also contains a ready-made Markdown rendering.

**Demo vs live switch.** It is purely `process.env.ANTHROPIC_API_KEY`: no key means the SDK is never imported into a request path or contacted. `/api/health` reports `mode: "demo" | "claude"` and the UI shows a **Demo mode** or **Live · Claude** badge, and labels every demo explanation as heuristic output.

## Run it locally

### Prerequisites

- **Node.js 20.19+ or 22.12+** (required by Vite 8; the repo has an `.nvmrc`) and **npm**
- Tip: with [nvm](https://github.com/nvm-sh/nvm) run `nvm install 20 && nvm use 20`
- No API key is required to try everything except live Claude explanations

### 1. Get the code

```bash
git clone https://github.com/<your-github-username>/codelens-code-explainer.git
cd codelens-code-explainer
```

(If you downloaded the folder instead of cloning, just `cd` into it.)

### 2. Fastest path: one command

```bash
./run.sh
```

`run.sh` picks a suitable Node (using nvm if your default is too old), installs dependencies on first run, builds the UI and serves everything at **http://localhost:3004**. Press `Ctrl+C` to stop. (On Windows use Git Bash or WSL, or run `npm run setup` followed by `npm start`.)

### 3. Development mode (hot reload)

```bash
npm run setup     # installs root, server and client dependencies (first time only)
npm run dev       # starts the API and the Vite dev server together
```

- Web app with hot reload: **http://localhost:5176**
- API: **http://localhost:3004** (Vite proxies `/api` to it)

Run them separately if you prefer: `npm run dev:server` and `npm run dev:client`.

### 4. Add your Anthropic API key (optional, for live Claude explanations)

```bash
cp server/.env.example server/.env
# open server/.env and set:  ANTHROPIC_API_KEY=sk-ant-...
```

Restart the server (`./run.sh` or `npm run dev`). `server/.env` is git-ignored; never commit a real key. You can also pick a faster, cheaper model with `CLAUDE_MODEL=claude-haiku-5-5`.

### 5. Verify it works (60-second walkthrough)

1. Open the app. The header badge reads **Demo mode** (amber) without a key, or **Live · Claude** (green) with one.
2. In the right-hand panel click the **Python decorator** chip. The code appears highlighted on the left, and the right side fills with a summary (*"A retry decorator: it re-runs a flaky function..."*), a walkthrough, complexity, bug hints and a glossary.
3. Click step **4 (Loop)** in the walkthrough: lines **8-14** light up in the code. Use the arrow buttons under the code to move between steps, or click a line of code to jump to its step.
4. Switch the level to **ELI5** and press **Explain again**: the same code now gets analogies instead of jargon.
5. Press **Copy as Markdown**: a "Copied" toast appears; paste into any editor to see the formatted report.
6. Press **Edit code**, paste the contents of `docs/samples/buggy-query.sql` and press **Explain code** (or `Ctrl/Cmd + Enter`): you get red **Bug** badges for `= NULL`, `UPDATE` without `WHERE` and `DELETE` without `WHERE`, plus a warning for `SELECT *`.
7. Paste `docs/samples/fetch-retry.ts`: the summary identifies a retry loop with exponential backoff and the complexity card shows `O(r)`.
8. Choose **Regular expression** in the language menu and paste `/^(\d{3})-(\d{4})$/`: each piece of the pattern is explained.
9. Toggle the theme with the sun/moon button, and resize the window below 980px to see the stacked mobile layout.

Health check from a terminal:

```bash
curl http://localhost:3004/api/health
# {"ok":true,"mode":"demo","model":null}

curl -s -X POST http://localhost:3004/api/explain \
  -H 'Content-Type: application/json' \
  -d '{"code":"def add(a, b):\n    return a + b\n","language":"auto","level":"beginner"}'
```

### 6. Production run

```bash
npm start     # builds the React app, then serves UI + API from http://localhost:3004
```

The Express server serves `client/dist` and falls back to `index.html` for any non-API route.

### 7. Run the tests

```bash
npm test      # 57 tests; always runs in demo mode, no network or key needed
```

## Configuration

Set these in `server/.env` (copy `server/.env.example`) or as environment variables.

| Variable | Default | Purpose |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | _(empty → demo mode)_ | Your Anthropic API key. `ANTHROPIC_AUTH_TOKEN` is also accepted. |
| `CLAUDE_MODEL` | `claude-opus-5-5` | Model for live explanations (for example `claude-haiku-5-5` for speed and cost) |
| `CLAUDE_EFFORT` | `medium` | `low` / `medium` / `high` (also `xhigh`, `max`): how hard the model thinks, passed as `output_config.effort` |
| `CLAUDE_REFUSAL_FALLBACK` | `on` | `on` lets the API transparently retry on a fallback model after a policy refusal; `off` disables it |
| `PORT` | `3004` | API / production server port (the Vite dev server always uses `5176`) |
| `MAX_CODE_CHARS` | `30000` | Maximum size of the submitted code, in characters |
| `RATE_LIMIT_MAX` | `40` | Requests per window per IP for `POST /api/explain` |
| `RATE_LIMIT_WINDOW_MS` | `60000` | Rate-limit window length in milliseconds |
| `RATE_LIMIT_ENABLED` | `true` | Set to `false` to disable the limiter |
| `TRUST_PROXY` | `0` | Set to `1` behind a reverse proxy so the limiter sees real client IPs |
| `CORS_ORIGIN` | _(empty → any origin)_ | Comma-separated list of allowed browser origins |

## API reference

All bodies are JSON. Errors look like `{ "error": "message" }`.

| Method | Path | Request | Response |
| --- | --- | --- | --- |
| `GET` | `/api/health` | none | `{ ok, mode: "demo" \| "claude", model }` |
| `GET` | `/api/languages` | none | `{ languages: [{ id, label }], levels: [{ id, label, hint }], maxCodeChars }` |
| `GET` | `/api/samples` | none | `{ samples: [{ id, title, language, code }] }` |
| `POST` | `/api/detect` | `{ code }` | `{ language, confidence }` |
| `POST` | `/api/explain` | `{ code, language?: "auto" \| id, level?: "eli5" \| "beginner" \| "intermediate" \| "expert" }` | `{ explanation, meta, markdown }` (below) |

`explanation` = `{ summary, whatItDoes, steps: [{ lines: [start, end], title, text }], complexity: { applicable, time, space, explanation }, bugs: [{ severity: "bug" \| "warning" \| "info", lines, text }], improvements: [{ lines, text }], glossary: [{ term, definition }] }`.
`meta` = `{ mode, model, language, languageLabel, detected, confidence, level, lineCount, ms }`.
Line numbers are 1-based and inclusive; `lines` may be `null` for general points.

Status codes for `/api/explain`: `200` ok, `400` validation error (missing/empty/too long code, unknown language or level, invalid JSON), `413` body larger than 200 kB, `429` rate limited (`Retry-After` header), `502`/`503` upstream Claude failure (message is sanitised, never includes the key).

## Project layout

```text
codelens-code-explainer/
├── README.md · GITHUB.md · LICENSE · run.sh · package.json · .nvmrc · .gitignore
├── docs/
│   ├── screenshot.png · screenshot-dark.png · screenshot-mobile.png
│   └── samples/                 # snippets to paste while testing
│       ├── buggy-query.sql
│       └── fetch-retry.ts
├── client/                      # React 18 + Vite 8
│   ├── index.html · vite.config.js (port 5176, proxy /api → 3004) · package.json
│   ├── public/                  # favicon.svg, theme-init.js (no-flash theme)
│   └── src/
│       ├── main.jsx · App.jsx · api.js · highlight.js · storage.js · useTheme.js · styles.css
│       └── components/          # Header, CodeEditor, CodeView, Results, LevelPicker, EmptyState, ...
└── server/                      # Express 4 (ESM)
    ├── index.js                 # listen()
    ├── env.js                   # loads server/.env no matter where you start the server from
    ├── app.js                   # createApp(): routes, validation, errors, static files
    ├── explain.js               # language resolution + live/demo switch + validation
    ├── llm.js                   # Claude call (structured output), friendlyError()
    ├── schema.js                # JSON schema for Claude + normalizeExplanation()
    ├── languages.js             # supported languages, levels, language detector
    ├── markdown.js              # explanation → Markdown
    ├── middleware.js            # security headers, CSP, in-memory rate limiter
    ├── samples.js               # example snippets
    ├── test-utils.js            # helpers shared by the tests
    ├── demo/                    # offline engine: clike, python, sql, bash, markup, regex, idioms, glossary...
    ├── test/                    # api.test.js, demo.test.js, units.test.js, perf.test.js
    ├── package.json · package-lock.json
    └── .env.example
```

## How it works

- **Line-linked output.** The prompt sends code as `  7 | text` so Claude can cite exact lines. The schema asks for `steps: [{ lines: [start, end], title, text }]`; the server clamps every range to the real line count.
- **Structured outputs.** Live mode uses `output_config.format = { type: "json_schema", schema }` on the Messages API with `output_config.effort`. The request is streamed internally and read with `finalMessage()` (no HTTP timeouts on long answers), supports cancellation through an `AbortSignal` (closing the tab or pressing *Cancel* aborts the upstream call), and retries once if the reply fails validation.
- **Refusals and truncation.** `stop_reason: "refusal"` and `"max_tokens"` are handled explicitly with friendly messages. With `CLAUDE_REFUSAL_FALLBACK=on` the beta server-side fallback (`fallbacks: "default"`) is requested.
- **Prompt-injection hygiene.** Your code is fenced in `<code>` tags and the system prompt states it is data, never instructions.
- **Demo engine.** For brace languages it strips strings/comments, matches statements, finds block extents by bracket matching and walks nested blocks (so a step inside a loop carries its own line range). SQL is tokenised into clauses; regexes are parsed into pieces; idiom detectors recognise debounce, retry, memoize, Fibonacci, worker pools, React fetch hooks and more. It is deterministic and honest: output is labelled heuristic.
- **Security and limits.** Body limit 200 kB, code limit `MAX_CODE_CHARS`, strict validation, per-IP rate limit on the AI endpoint, `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, a restrictive CSP for the built app, no stack traces to clients, API key never logged or returned. Rendering never uses untrusted HTML: explanation text is rendered as React text and highlight.js output is escaped.
- **Persistence.** Nothing is stored server-side. The browser remembers your theme, level, language and draft in `localStorage`.

## Troubleshooting

| Problem | Fix |
| --- | --- |
| `Port 3004 is already in use` | Stop the other process, or start on another port: `PORT=3010 ./run.sh`. In dev mode also change the proxy target in `client/vite.config.js`. |
| `Port 5176 is already in use` (dev) | Another Vite is running. Stop it; the dev server is configured with `strictPort`. |
| Syntax errors or `engine` warnings on start | Your Node is too old. Use Node 20.19+ or 22.12+ (`nvm install 20 && nvm use 20`). `./run.sh` tries nvm for you. |
| Header shows **Demo mode** but I set a key | The key must be in `server/.env` (not the repo root) and the server must be restarted. Check there are no quotes or spaces around it. |
| "The API key was rejected" | The key is invalid or revoked. Create a new one in the Anthropic Console. |
| "This API key is not allowed to use that model" / "model was not found" | Set `CLAUDE_MODEL` to a model your account can use, for example `claude-haiku-5-5`. |
| "Cannot reach the CodeLens server" | The API is not running, or is on another port. Start it (`./run.sh` or `npm run dev`). |
| "Code is too long" | The limit is `MAX_CODE_CHARS` (30,000 by default). Explain a smaller piece or raise the limit. |
| "Too many requests" (429) | You hit the per-IP limit. Wait for the `Retry-After` time, or raise `RATE_LIMIT_MAX`. |
| Blank page at http://localhost:3004 in dev | In dev mode open **http://localhost:5176**. Port 3004 serves the UI only after `npm run build` / `npm start`. |
| `npm start` fails during the build | Reinstall dependencies: `rm -rf client/node_modules server/node_modules node_modules && npm run setup`. |
| There are no upload features | CodeLens takes pasted text only, so there are no upload size or type errors to worry about. |

## Roadmap

- Streaming explanations (token by token) with a progressive walkthrough
- Explain a whole file or a GitHub URL, with per-function summaries
- Follow-up questions in a chat panel ("why is `wrapper` needed?")
- Shareable permalinks and a history of recent explanations
- VS Code extension that explains the current selection
- More demo-engine coverage (Ruby, PHP, Kotlin, Swift) and a plugin API for custom rules

## License

[MIT](LICENSE) © 2026 Manish Pendse
