# TaskFlow — Project Update

**Date:** 2026-11-29
**Status:** Feature-complete for the scope in the README. Verified locally in local-calendar mode. Google sync not yet verified against a live account.

TaskFlow is a task manager backed by Google Calendar: every task or reminder is a calendar event, and a chat
assistant turns plain English ("remind me to call mom tomorrow at 5pm") into events. Scheduling is limited to one
calendar month ahead, enforced on the server and mirrored in the UI.

## What is built

| Area | Status | Notes |
|---|---|---|
| Task list | Done | Grouped by day, summary cards, status/priority/type filters, search |
| Calendar | Done | Month view (1 month back to 12 ahead) and a 12-month year-overview heat map |
| Create / edit dialog | Done | Task or reminder, all-day, priority, reminder lead time, date pickers bounded to the allowed window |
| Chat assistant | Done | Create, list, complete, reschedule and delete. Rules parser (chrono-node) by default, Claude tool use when `ANTHROPIC_API_KEY` is set |
| 1-month rule | Done | Enforced in REST and chat, mirrored in the UI |
| Local calendar (demo mode) | Done | Offline calendar with a year of sample data, persisted to `server/data/local-calendar.json` |
| Google Calendar sync | Implemented, not tested live | OAuth 2.0 gateway with mocked-HTTP tests only (no credentials in this environment) |
| Security | Done | helmet, CSRF header guard, rate limits, signed httpOnly session cookie, zod validation |
| UI | Done | Light/dark theme, responsive to phone width, keyboard-accessible dialogs and toasts |
| Docs | Done | `README.md`, `docs/ARCHITECTURE.md`, 9 screenshots in `docs/screenshots/` |

**Stack:** React 19 + Vite (client), Express 5 + Node 22 (server), npm workspaces monorepo.
**Size:** roughly 3,100 lines of server code, 3,100 lines of client code and 3,000 lines of tests.

## Verification (2026-11-29)

- **Automated tests:** 258 server tests across 46 suites, 258 passed, 0 failed (`node --test`, Node 22.23.5).
- **Local run:** `npm run dev` started cleanly. API on <http://localhost:4000> and Vite client on <http://localhost:5173> both responded.
  - `GET /api/health` returned `{"ok":true,"mode":"demo","chat":"rules"}`.
  - Local-calendar login, task listing and the seeded sample year worked.
  - Chat created a reminder from "remind me to call mom tomorrow at 5pm".
  - Chat refused a date outside the window with a helpful message.
  - REST `POST /api/tasks` for a date outside the window returned `422 OUT_OF_RANGE`.
- The smoke-test task was deleted afterwards.

## Known gaps / next steps

1. **Live Google verification.** Create OAuth credentials (see README, "Connect Google Calendar") and test sign-in, create, edit and delete against a real calendar.
2. **Client tests.** Only the server has automated tests. The UI has none.
3. **Claude chat path.** Only the rules provider was exercised in this run. Test with an `ANTHROPIC_API_KEY`.
4. **Single instance only.** Sessions and the local calendar are single JSON files, so run one server.
5. **Node version.** Requires Node >= 20.19 (`.nvmrc` = 22). Older Node fails with a misleading `npm ERR! Test failed`.

## How to run

```bash
nvm use            # Node 22, from .nvmrc
npm install
npm run dev        # API :4000 + client :5173
```

Open <http://localhost:5173> and click **Use local calendar**. No credentials are needed.

```bash
npm test           # server test suite
npm start          # production build, then serve UI + API on :4000
```

## Before uploading to GitHub

- `.gitignore` already excludes `node_modules/`, `client/dist/`, `.env` and the runtime files `server/data/*.json` (calendar and sessions).
- No secrets are in the tree (`server/.env` does not exist, only `server/.env.example`).
- This folder sits inside a git repo whose history is the separate `cartoon-ai-chatbot` project. To publish TaskFlow on its own, run `git init` in this folder, or copy it elsewhere first. Otherwise the commit goes into that repo.
