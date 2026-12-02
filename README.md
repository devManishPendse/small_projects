# ⚒️ QuizForge — AI Quiz Generator

**Type a topic (or paste your notes) and get a validated multiple-choice quiz with answers and explanations — then take it, review it, print it, or export it.**

![Node](https://img.shields.io/badge/Node-%E2%89%A520.19-339933?logo=node.js&logoColor=white)
![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)
![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)
![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)
![Claude-powered](https://img.shields.io/badge/Claude-powered-D97706)

![QuizForge results screen with score ring and per-question review](docs/screenshot.png)

| Dark theme (quiz mode, instant feedback) | Mobile (390 px) |
|---|---|
| ![Dark theme](docs/screenshot-dark.png) | ![Mobile](docs/screenshot-mobile.png) |

## Why this project

Writing good multiple-choice questions is slow: every question needs one clearly correct answer, three plausible distractors and an explanation. QuizForge automates that with Claude's structured output, and — more importantly for a real product — it does **not trust the model blindly**: the server validates every question (exactly 4 distinct options, one valid correct answer, no duplicates), repairs or regenerates once if something is wrong, and shuffles the options so the answer position is never predictable. It also runs fully offline in a **demo mode** (curated question bank + a fill-in-the-blank engine that works on your own text), so anyone can clone it and see it work without an API key.

## Features

- **Topic or your own notes**: enter a topic, paste up to 20,000 characters of source text, or both. With source text, questions are based only on that text.
- **Difficulty** (Easy / Medium / Hard) and **3–20 questions** (slider).
- **Validated output**: every quiz is checked server-side — 4 options, no duplicate options, one correct answer, non-empty explanation — then options are shuffled. Invalid Claude output triggers one automatic repair/regeneration pass.
- **Quiz-taking mode**: one question at a time, progress bar, optional per-question timer (15 / 30 / 60 s), keyboard shortcuts (`1`–`4` or `A`–`D` to answer, `Enter`/`→` next, `←` back).
- **Feedback toggle**: instant feedback after every answer (with explanation) or review everything at the end (answers can be changed and revisited).
- **Results screen**: animated score ring, correct / incorrect / unanswered / time, per-question review with your answer, the correct answer and the explanation, filter to missed questions only.
- **Retry wrong ones only**: re-take just the questions you missed, as many times as you like.
- **Answer key view** for teachers: all questions with the correct option highlighted, optional explanations.
- **Export**: download **JSON** or **Markdown**, copy Markdown to the clipboard, or **print** a student copy (no answers) / a teacher answer key via dedicated print CSS.
- **Recent quizzes** (last 8) kept in your browser's `localStorage`, with your best score. Nothing is shared or uploaded anywhere else.
- **Demo mode** (no API key): 6 curated topics × 15 questions with fuzzy topic matching, plus a cloze-question generator for any pasted text.
- Light/dark theme (follows your OS, with a persisted toggle), responsive down to 375 px, keyboard accessible, `prefers-reduced-motion` respected.

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 18, Vite 8, hand-written CSS (design tokens, light/dark) — no UI library, no CDN requests |
| Backend | Node.js 20, Express 4 (ESM), `cors`, `dotenv` |
| AI | `@anthropic-ai/sdk` — Claude (`claude-opus-5-5` by default) with JSON-schema structured output |
| Tests | Node's built-in test runner (`node --test`) — 50 tests |
| Tooling | `concurrently` for one-command dev, `run.sh` launcher |

## Architecture

```
 Browser (React SPA)                         Node / Express                         Claude API
 ┌────────────────────┐   POST /api/quizzes  ┌──────────────────────────┐
 │ Generator form     │ ───────────────────▶ │ validate request (400)   │
 │ Quiz runner        │                      │ rate limit (429)         │
 │ Results / Key      │                      │          │               │
 │ Export / Print     │                      │   ANTHROPIC_API_KEY set? │
 │ localStorage:      │                      │      │            │      │
 │  recent quizzes    │                      │     yes           no     │
 └────────────────────┘                      │      │            │      │
          ▲                                  │ llm.js ──────▶ demo/     │  messages.create
          │   201 { quiz }                   │ (JSON schema)  engine.js │ ◀──────────────▶  (structured output)
          └───────────────────────────────── │      │         bank +    │
                                             │ validate.js    cloze     │
                                             │ repair once ◀───┘        │
                                             │ shuffle options          │
                                             └──────────────────────────┘
```

**Request flow.** The browser POSTs `{topic, difficulty, count, sourceText}`. The server validates the body, then picks a backend: if `ANTHROPIC_API_KEY` (or `ANTHROPIC_AUTH_TOKEN`) is set it asks Claude for JSON matching a schema; otherwise it uses the offline demo engine. Both backends feed the same `validate.js` pipeline (drop invalid questions, de-duplicate, shuffle options), so the client always receives the same quiz shape. In live mode, if fewer valid questions than requested come back, the server makes **one** repair call that lists the problems and asks only for the missing questions. `/api/health` reports `mode: "claude" | "demo"`, which drives the **Live · Claude** / **Demo mode** badge in the header. The key is only read on the server and never returned or logged.

## Run it locally

### 0. Prerequisites

- **Node.js 20.19+ or 22.12+** (required by Vite 8; the repo has an `.nvmrc` for Node 20) and **npm** (bundled with Node).
- Tip: with [nvm](https://github.com/nvm-sh/nvm) installed, run `nvm install 20 && nvm use 20` (inside the project folder, plain `nvm use` reads `.nvmrc`).
- An Anthropic API key is **optional** — without one the app runs in demo mode.

### 1. Get the code

```bash
git clone https://github.com/<your-github-username>/quiz-generator.git
cd quiz-generator
```

(If you downloaded the folder instead, just `cd` into it.)

### 2. Fastest path: `./run.sh`

```bash
./run.sh
```

This picks a suitable Node version (using nvm if your default is too old), installs dependencies on the first run, builds the React app and starts everything on **http://localhost:3006**. Open that URL.

### 3. Development mode (hot reload)

```bash
npm run setup     # installs root, server and client dependencies (first time only)
npm run dev       # starts the API on :3006 and the Vite dev server on :5178
```

- Web app (hot reload): **http://localhost:5178** — this is the URL to use while developing; Vite proxies `/api` to the server.
- API only: http://localhost:3006/api/health
- Run the halves separately with `npm run dev:server` and `npm run dev:client`.

### 4. Add your Anthropic API key (optional, for any topic)

```bash
cp server/.env.example server/.env
# open server/.env in an editor and set:  ANTHROPIC_API_KEY=sk-ant-...
```

Restart the server (`Ctrl+C`, then `./run.sh` or `npm run dev` again). The header badge changes from **Demo mode** to **Live · Claude**. `.env` is git-ignored — never commit it.

### 5. Verify it works (60-second walkthrough)

1. Open the app. The header badge shows **Demo mode** (no key) or **Live · Claude** (key found).
2. Click the **Solar System** example chip → a quiz is generated instantly and the **Your quiz is ready** screen appears with difficulty/count pills and a "What's inside" preview.
3. Leave **Feedback: After each answer** and click **Start quiz**. Press **`2`** (or `B`) to answer: the right option turns green, a wrong pick turns red, and the explanation appears. Press **`Enter`** for the next question. Finish all questions.
4. On the **results** screen you see the score ring, stats and a per-question review. Click **Retry N missed** to re-take only the questions you got wrong (or switch the review filter to **Missed**).
5. Click **Answer key** → every correct option is highlighted. Open **Export** → *Download Markdown*, *Download JSON*, *Copy as Markdown*, *Print student copy*, *Print answer key*.
6. Click the logo to go home, then click **Load sample notes** (the Apollo-program text, also in `docs/sample-notes.txt`), choose **Hard** and **Generate quiz**. In demo mode you get fill-in-the-blank questions built from that text (e.g. *"Apollo 11 launched on 16 July ____ aboard a Saturn V rocket…"*) with distractors taken from other years/names in the text.
7. Back on the home page, **Recent quizzes** lists the quizzes you just made (saved in your browser). Try the timer (**15s** on the quiz-ready screen) and the **At the end** feedback mode too.
8. Try a topic outside the demo bank (e.g. `Medieval cooking`) without a key: you get a helpful message listing the 6 demo topics instead of fake questions.

You can also hit the API directly:

```bash
curl -s http://localhost:3006/api/health
curl -s -X POST http://localhost:3006/api/quizzes \
  -H 'Content-Type: application/json' \
  -d '{"topic":"Python","difficulty":"hard","count":3}'
```

### 6. Production run

```bash
npm start      # builds the client, then serves UI + API from http://localhost:3006
```

`./run.sh` does the same plus first-run installation. Set `PORT` in `server/.env` to change the port.

### 7. Tests

```bash
npm test       # 50 server tests (API, validation, demo engine, live-path repair logic, exports, and a wire-level test of the Claude request/response handling against a local stub) - no key needed
```

## Configuration

All settings are environment variables read by the server (put them in `server/.env`; see `server/.env.example`).

| Variable | Default | Purpose |
|---|---|---|
| `ANTHROPIC_API_KEY` | _(empty → demo mode)_ | Your Anthropic API key. `ANTHROPIC_AUTH_TOKEN` is also accepted by the SDK. |
| `CLAUDE_MODEL` | `claude-opus-5-5` | Model used for live quizzes (e.g. `claude-haiku-5-5` for a cheaper/faster option). |
| `CLAUDE_EFFORT` | `medium` | `low` / `medium` / `high` — passed as `output_config.effort`. |
| `CLAUDE_REFUSAL_FALLBACK` | `on` | With `claude-opus-5-5`, ask the API to re-run on a fallback model if a safety classifier declines. Set `off` behind proxies that reject the beta parameter. |
| `PORT` | `3006` | Port for the API and the built web app. |
| `MAX_SOURCE_CHARS` | `20000` | Maximum pasted source-text length accepted by the API. |
| `RATE_LIMIT_MAX` | `30` | Max `POST /api/quizzes` requests per IP per window (`0` disables the limiter). |
| `RATE_LIMIT_WINDOW_MS` | `60000` | Rate-limit window length in milliseconds. |

## API reference

| Method | Path | Request | Response |
|---|---|---|---|
| `GET` | `/api/health` | – | `200 { ok: true, mode: "claude" \| "demo", model: string \| null }` |
| `GET` | `/api/topics` | – | `200 { topics: [{ id, name, description, questions }], limits: { minCount, maxCount, maxSourceChars, minSourceChars } }` (the demo-bank topics) |
| `GET` | `/api/topics/match?q=` | – | `200 { matched: true, topic }` or `200 { matched: false, message, suggestions }` (demo bank only; lets the UI check a topic before generating, so an unknown topic is a normal answer, not a failed request) |
| `POST` | `/api/quizzes` | JSON `{ topic?: string, sourceText?: string, difficulty?: "easy"\|"medium"\|"hard" (default medium), count?: 3–20 (default 10), seed?: integer }` — `topic` or `sourceText` required | `201` quiz: `{ id, title, topic, difficulty, source: "claude"\|"demo-bank"\|"demo-cloze", model, createdAt, notes: string[], questions: [{ id, question, options: [4 strings], answerIndex: 0–3, explanation, difficulty }] }` |

Errors are JSON `{ error: string, code: string }`: `400 invalid_request` / `invalid_json`, `413 too_large`, `422 unknown_topic` (demo mode, adds `suggestions`; the web UI avoids it by calling `/api/topics/match` first) / `text_too_short` / `refused`, `429 rate_limited` (with `Retry-After`), `502 invalid_model_output` / `generation_failed`, `503` when the Claude API is unreachable. `seed` makes demo output reproducible (and different seeds give different question picks).

## Project layout

```
quiz-generator/
├── run.sh                    # one-command launcher (Node check, install, build, serve)
├── package.json              # root scripts: setup, dev, dev:server, dev:client, build, start, test
├── package-lock.json
├── .nvmrc  .gitignore  LICENSE  GITHUB.md  README.md
├── docs/                     # screenshot.png, screenshot-dark.png, screenshot-mobile.png, sample-notes.txt
├── server/
│   ├── package.json  package-lock.json  .env.example
│   ├── index.js              # starts the HTTP server
│   ├── app.js                # createApp(): routes, validation, error handler, static hosting
│   ├── generate.js           # live path: call -> validate -> repair once; demo path
│   ├── llm.js                # Claude client, JSON schema, prompts, friendlyError()
│   ├── validate.js           # question validation, option shuffling, request parsing
│   ├── security.js           # security headers + in-memory per-IP rate limiter
│   ├── errors.js             # QuizError (safe-to-show errors)
│   ├── demo/                 # offline engine: bank.js (6 topics), engine.js (fuzzy match + cloze), text.js
│   └── test/                 # node --test suites: api, demo, generate, validate, export, wire (Claude request shape against a local stub)
└── client/
    ├── package.json  package-lock.json  index.html  vite.config.js
    └── src/
        ├── main.jsx  App.jsx # view state machine: home -> ready -> quiz -> results / answer key
        ├── api.js            # fetch wrappers
        ├── styles.css        # design tokens, light/dark, components, print rules
        ├── lib/              # storage (localStorage), exporters (JSON/Markdown/print), samples, format
        └── components/       # Header, Generator, Overview, QuizRunner, Results, AnswerKey, ExportMenu,
                              # PrintSheet, ScoreRing, Modal, Toasts, Rich, Icon, Logo
```

## How it works

- **Structured output, then verification.** Claude is called with `output_config.format` = a JSON schema (`{title, questions:[{question, options[4], answerIndex, explanation, difficulty}]}`), so the reply is parseable JSON. A schema can't express every rule, so `validate.js` re-checks each question: exactly 4 options, trimmed and pairwise distinct (case-insensitive), integer `answerIndex` 0–3, non-empty question, duplicate questions removed, `"A) "`-style prefixes stripped. If fewer valid questions than requested remain, **one** repair call asks only for the missing number, includes the problems found and the questions already accepted, and the results are merged. If nothing valid comes back the API returns `502`.
- **Shuffled options.** After validation the server shuffles the options of every question (seeded RNG for reproducible demo output) and re-points `answerIndex`, so the correct answer isn't biased towards a position.
- **Prompting.** The system prompt requires one correct option, plausible distractors, no "all/none of the above", no letter prefixes, short explanations, difficulty-appropriate cognitive level and the language of the topic. Source text is wrapped in `<source_text>` tags and declared untrusted data to resist prompt injection. Adaptive thinking is left at the model default; `CLAUDE_EFFORT` tunes cost/quality.
- **Verification status.** The Claude request (model, `output_config.effort` / `json_schema` format, server-side fallback beta, refusal and error mapping) is exercised against a local HTTP stub by the real SDK in `server/test/wire.test.js`. A real key has not been used by the author's automated checks, so confirm your first live quiz after adding `ANTHROPIC_API_KEY`.
- **Errors and safety.** `friendlyError()` maps SDK errors (auth, rate limit, connection, refusal) to short messages; stack traces and the API key are never sent to clients. Requests abort upstream when the browser disconnects.
- **Demo engine.** *Bank mode*: topic text is tokenised and fuzzy-matched (typo tolerant, phrase aware) against 6 topics (JavaScript, Python, World Geography, Solar System, HTTP & Web, Basic Finance); questions are picked by distance from the requested difficulty and ordered easy → hard. *Cloze mode* (any text ≥ 60 characters): the text is split into sentences, key terms (numbers, proper nouns, frequent content words) are scored, the best sentences are blanked, and distractors come from other terms in the same text — same type (years stay years), similar length and word shape; months, weekdays, seasons, planets and continents get distractors from the same closed set (a month is never offered next to "Earth"). Each sentence yields at most one question. Output is labelled "Demo" in the UI; for unknown topics without text it refuses honestly instead of inventing questions.
- **Security and limits.** JSON body limit 200 KB, topic ≤ 200 chars, source ≤ 20,000 chars (`MAX_SOURCE_CHARS`), count 3–20, security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, …), CORS, and a per-IP in-memory rate limiter (default 30 requests/minute). The limiter is per-process: put a real gateway in front for multi-instance deployments.
- **Privacy.** Quizzes are stored only in the browser (`localStorage`); there is no database and no sharing feature.

## Troubleshooting

| Problem | Fix |
|---|---|
| `Port 3006 is already in use` | Another process uses the port. Stop it, or pick another: `PORT=3010 ./run.sh` (production) or `PORT=3010 npm run dev` (dev mode; the Vite proxy follows `PORT`). Vite's own port 5178 is `strictPort`, so free it if it is taken. |
| `Node.js 20.19+ or 22.12+ is required` / syntax errors on start | Your default Node is too old for Vite 8. `nvm install 20 && nvm use 20`, then retry. |
| Badge says **Demo mode** but I set a key | The key must be in `server/.env` (not the project root), with no quotes/spaces, and the server must be restarted. Check `curl localhost:3006/api/health`. |
| "The Anthropic API key was rejected" | The key is invalid, revoked or for another workspace. Create a new key in the Anthropic Console. |
| "The configured model was not found" | Check `CLAUDE_MODEL` spelling, or try `claude-haiku-5-5`. |
| Behind a corporate proxy, live requests fail with a 400 mentioning "fallback" or "beta" | Set `CLAUDE_REFUSAL_FALLBACK=off` in `server/.env`. |
| Demo mode says it only knows 6 topics | By design — pick one, paste source text, or add an API key. |
| "Pasted text is too short" | Demo cloze mode needs at least 60 characters and a few full sentences with names, numbers or key terms. |
| `429 Too many requests` | You hit the rate limiter. Wait for `Retry-After`, or raise/disable `RATE_LIMIT_MAX`. |
| Blank page in dev mode | Use http://localhost:5178 (not 3006) while `npm run dev` is running; make sure the API is up. |
| `CLAUDE_EFFORT` / `CLAUDE_MODEL` in `server/.env` seem ignored | A variable already exported in your shell wins over `server/.env` (dotenv never overrides). Run `env | grep CLAUDE_` and `unset` it, or export the value you want. |
| Printing gives a blank page | Printing works from the quiz-ready, results and answer-key screens (not the home screen). Use **Export → Print student copy / Print answer key**; `Ctrl/Cmd+P` prints the student copy. |

## Roadmap / ideas

- Persist quizzes server-side with shareable links and teacher/student roles.
- More question types (true/false, multi-select, short answer graded by Claude).
- Import PDF/URL as source text; per-question difficulty calibration.
- Spaced-repetition mode that resurfaces missed questions.
- Export to Moodle XML / Kahoot / Google Forms.
- Streaming generation so questions appear as they are written.

## License

[MIT](LICENSE) © 2026 Manish Pendse
