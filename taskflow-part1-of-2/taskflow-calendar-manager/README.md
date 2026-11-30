# TaskFlow

A task manager that lives in your Google Calendar. Every task and reminder is a Google Calendar event, so your
plan shows up on your phone and in Google Calendar, while TaskFlow gives you a focused web UI and a chat assistant
that turns plain English ("remind me to call mom tomorrow at 5pm") into calendar events.

Scheduling is limited to **one calendar month from today**. The limit is enforced on the server (REST API and chat
assistant alike) and mirrored in the UI.

| | |
|---|---|
| ![Tasks](docs/screenshots/tasks.png) | ![Chat assistant](docs/screenshots/chat.png) |
| ![Month calendar](docs/screenshots/calendar.png) | ![Year overview](docs/screenshots/year-overview.png) |
| ![New task dialog](docs/screenshots/new-task-dialog.png) | ![Dark theme](docs/screenshots/tasks-dark.png) |

Sign-in screen: [docs/screenshots/login.png](docs/screenshots/login.png).

<p>
  <img src="docs/screenshots/mobile-tasks.png" alt="Mobile task list" width="220">
  <img src="docs/screenshots/mobile-menu.png" alt="Mobile navigation" width="220">
</p>

## Features

- **Google Calendar sync**: tasks are events on your primary calendar; create, edit, complete and delete from TaskFlow
  and the change is in Google Calendar immediately. Google Calendar is the source of truth, TaskFlow stores no tasks.
- **Task list**: grouped by day (Today, Tomorrow, ...), summary cards, status/priority/type filters, search.
- **Calendar**: month view you can browse a whole year (1 month back to 12 months ahead) plus a 12-month **Year overview** heat map; colour-coded by priority, `+N more` popovers, repeating events marked.
- **Create / edit dialog**: title, description, task or reminder, all-day switch, start/end, priority, reminder lead
  time; date pickers are bounded to the allowed window and validated.
- **Chat assistant**: create reminders and tasks, list what is coming up, mark done, reschedule, delete.
  Works offline from any AI service with a built-in rules parser, or with Claude when `ANTHROPIC_API_KEY` is set.
- **1-month rule**: nothing can be scheduled before today or after today + 1 month (see [below](#the-1-month-rule)).
- **Done tasks** are greyed out in Google Calendar; priority maps to event colours; every task gets a popup reminder.
- **Events you did not create in TaskFlow** are listed read-only with an "Open in Google Calendar" link.
- **Local calendar** (no Google account needed): an offline stand-in for Google Calendar with a **year of sample data** (tasks, reminders, repeating meetings, birthdays, holidays). It is saved to `server/data/local-calendar.json`, so what you create survives restarts. See [Local calendar](#local-calendar-no-google-account).
- Light and dark theme, responsive layout down to phone width, keyboard accessible dialogs and toasts.

## Architecture

```
 Browser (React 19 + Vite SPA)
   Tasks view / Calendar view / Task dialog / Chat panel
        |  JSON over HTTP, X-Timezone + X-Requested-With headers, signed httpOnly cookie
        v
 Express 5 API (server/)
   middleware: helmet, timezone, session, CSRF header guard, rate limits
   routes:     /api/auth  /api/tasks  /api/chat  /api/health
        |
        +--> TaskService  (zod validation, 1-month window, Task <-> event mapping)
        |        ^
        |        +-- Chat executor <-- rules provider (chrono-node)   [default]
        |                         <-- Claude provider (tool use)       [ANTHROPIC_API_KEY]
        v
   CalendarGateway  -----------------+-----------------------+
        |                            |                       |
   Google Calendar API v3       in-memory mock           session store
   (OAuth 2.0, calendar.events)  (demo mode)             (server/data/sessions.json,
                                                          Google sessions only)
```

```mermaid
flowchart LR
  UI[React SPA] -->|/api| API[Express API]
  API --> TS[TaskService<br/>1-month rule]
  Chat[Chat: rules or Claude] --> TS
  API --> Chat
  TS --> GW{CalendarGateway}
  GW -->|Google mode| G[Google Calendar]
  GW -->|Demo mode| M[In-memory calendar]
```

Both the REST API and the chat assistant go through the same `TaskService`, so validation and the 1-month rule live
in one place. Details and the full API contract: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

```
client/   React UI (components/, hooks/, lib/, styles/)
server/   src/{routes,middleware,services,calendar,chat}, test/
docs/     ARCHITECTURE.md, screenshots/
```

## Prerequisites

- **Node.js 20.19 or newer** (Node 22 recommended; the repo has an `.nvmrc`: `nvm use`). Older versions fail because
  Vite 8 and the server dependencies need modern Node.
- npm 10+ (ships with Node 22).
- For real Google sync: a Google account and a Google Cloud project (free).

## Quick start (local calendar, no credentials)

```bash
npm install
npm run dev
```

Open <http://localhost:5173> and click **Use local calendar**. With no Google credentials configured the server starts
in local-calendar mode (labelled "Local calendar" in the UI): everything works against an offline calendar seeded with
a year of sample data, and changes are saved to disk. The chat assistant works too.

`npm run dev` starts the API on port 4000 (restarts on file changes) and the Vite dev server on port 5173, which
proxies `/api` to the API.

## Connect Google Calendar

Do this once. It takes about ten minutes.

### 1. Create a Google Cloud project

1. Go to <https://console.cloud.google.com/> and sign in.
2. Click the project picker in the top bar, then **New project**. Name it `TaskFlow` and click **Create**.
3. Make sure the new project is selected in the project picker.

### 2. Enable the Google Calendar API

1. Open **APIs & Services > Library**.
2. Search for **Google Calendar API**, open it and click **Enable**.

### 3. Configure the OAuth consent screen

1. Open **APIs & Services > OAuth consent screen** (newer consoles call this **Google Auth Platform**).
2. Choose user type **External** and click **Create** (or **Get started**).
3. Fill in the app name (`TaskFlow`), your email as support email and as developer contact. Save.
4. On **Scopes** (or **Data Access**) click **Add or remove scopes**, search for `calendar.events`, tick
   `https://www.googleapis.com/auth/calendar.events` ("View and edit events on all your calendars") and save.
   TaskFlow also uses the basic `openid`, `email` and `profile` scopes to show your name and avatar.
5. On **Test users** (or **Audience**) click **Add users** and add the Google account(s) you will sign in with.
   While the app is in "Testing" status only these accounts can sign in.
6. Save. You do not need to publish the app or go through Google verification for personal use.

### 4. Create the OAuth client

1. Open **APIs & Services > Credentials > Create credentials > OAuth client ID**.
2. Application type: **Web application**. Name: `TaskFlow local`.
3. **Authorised redirect URIs**: add exactly `http://localhost:4000/api/auth/google/callback`.
   This is the one that matters; the server performs the code exchange.
4. **Authorised JavaScript origins**: add `http://localhost:5173` (not used by the server-side flow, but harmless and
   handy if you later add browser-side Google features).
5. Click **Create** and copy the **Client ID** and **Client secret**.

### 5. Configure the server

```bash
cp server/.env.example server/.env
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"   # prints a value for SESSION_SECRET
```

Edit `server/.env`:

```ini
GOOGLE_CLIENT_ID=1234567890-abc.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=GOCSPX-...
SESSION_SECRET=<the random value printed above>
# defaults, change only if you use other ports/hosts:
CLIENT_URL=http://localhost:5173
GOOGLE_REDIRECT_URI=http://localhost:4000/api/auth/google/callback
```

`server/.env` is git-ignored. If you run the production build (`npm start`) the UI is served by the API itself, so set
`CLIENT_URL=http://localhost:4000` instead.

Optional: set `ANTHROPIC_API_KEY` to enable the Claude-powered chat (see [Chat assistant](#chat-assistant)) and
`DEFAULT_TIMEZONE` (an IANA id such as `Europe/Berlin`) for clients that send no timezone.

### 6. Run it and sign in

```bash
npm run dev
```

Open <http://localhost:5173> and click **Continue with Google**.

Because your OAuth app is unverified, Google shows a **"Google hasn't verified this app"** warning. This is expected:
verification is only required for apps used by the public. Click **Advanced**, then **Go to TaskFlow (unsafe)** and
grant the calendar permission. It is your own app talking to your own calendar. Tokens are kept on the server and are
never sent to the browser.

Tasks you create now appear in your primary Google Calendar. If you also want the demo login while Google is
configured, set `ALLOW_DEMO=true` (it is the same local calendar login).

## Chat assistant

Open it with the chat button. It accepts plain English and always goes through the same validation as the UI:

| You say | What happens |
|---|---|
| `remind me to call mom tomorrow at 5pm` | creates a 15-minute reminder event with a popup alert |
| `remind me to call John in 2 hours` | relative times work |
| `add task submit report by Friday` | all-day task on that day |
| `create a high priority task to review PR next Monday 10am` | timed task, high priority |
| `what do I have today?` (`tomorrow`, `this week`, `pending`, `high priority`) | lists matching items |
| `mark submit report as done` | completes the task |
| `move call John to Friday 3pm` | reschedules |
| `delete call John` | deletes the event |
| `remind me to stretch` | asks when, then uses your answer |
| `help` | lists examples |

Dates are interpreted in your browser's timezone. The assistant changes one task at a time and asks which one you
mean if a title is ambiguous. A reminder needs a date and a time.

Two providers share the same executor:

- **Rules mode (default)**: a deterministic parser (chrono-node). No API key, no network calls. Header badge: "Smart rules".
- **Claude mode**: set `ANTHROPIC_API_KEY` (and optionally `ANTHROPIC_MODEL`, default `claude-haiku-5-5`) in
  `server/.env` and restart. Claude interprets the request and calls the same task tools. If the API call fails or
  times out (20 s), the server falls back to rules mode for that message. Note that in Claude mode your chat message
  and task titles are sent to Anthropic.

## Local calendar (no Google account)

Without Google credentials TaskFlow runs against a **local calendar**: an offline implementation of the same
calendar interface the Google integration uses, so every feature (create, edit, complete, delete, all-day,
reminders, priority, repeating events, chat) behaves the same way.

- **Sample data**: about 530 items across the browse window: ~210 tasks and reminders (the last 30 days are mostly
  done with a couple overdue; the future is open), plus read-only repeating events (weekly team sync, sprint planning and
  retro every other week, 1:1, gym, monthly rent and business review), birthdays and public holidays that repeat yearly.
  The data is generated deterministically relative to the day it is first created.
- **Saved to disk**: `server/data/local-calendar.json` (git-ignored). Change it with `LOCAL_CALENDAR_FILE`; set the
  variable to an empty value for a memory-only calendar that re-seeds on every login.
- **Start over**: `npm run reset-calendar -w server` re-creates the sample year starting today and discards your changes.
  Do this after a few weeks if you want the sample data to extend a full year ahead again.
- **Corrupt file**: it is moved aside to `local-calendar.json.corrupt-<time>` and a fresh calendar is created.
- It is single-user and shared by every local login; there are no real "Open in Google Calendar" links.

## The 1-month rule

Tasks can only be scheduled in the window **from the start of today until the end of the same calendar day one month
later**, in your timezone (for example 27 Nov to 27 Dec 2026). The rule applies to the start **and** the end of
a task (an all-day task's last day counts), and to creating as well as rescheduling.

- UI: date pickers have min/max, the dialog explains the limit, and the sidebar shows the current window.
- API: anything outside the window is rejected with `422 OUT_OF_RANGE`.
- Chat: you get a friendly refusal ("I can only schedule up to 1 month ahead, so please pick a date between ...")
  and nothing is created.
- The rule governs **scheduling**, not viewing. Listing uses a wider *view window* (1 month back to 12 months
  ahead) so the calendar and year overview can show history and the sample year. Far-future items are visible but
  cannot be created or moved there.
- Editing a task that started before today (for example renaming or ending it later) is still allowed as long as its
  start is unchanged and its end is inside the scheduling window.

Both windows are defined once, in `server/src/limits.js` (`getWindow` for scheduling, `getViewWindow` for browsing).

## API reference

All routes are under `/api`, send/receive JSON, and need the session cookie except those marked "public". Every
request carries `X-Timezone: <IANA id>`; non-GET requests also need `X-Requested-With: taskflow` (CSRF defence).
Errors look like `{ "error": { "code": "...", "message": "..." } }`.

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | public; `{ ok, mode: "google"\|"demo" (demo = local calendar), chat: "claude"\|"rules" }` |
| GET | `/auth/status` | public; session state, user, mode and the allowed date window (`limits`) |
| GET | `/auth/google` | starts Google OAuth (302 to Google) |
| GET | `/auth/google/callback` | OAuth callback; sets the session and redirects to `CLIENT_URL` |
| POST | `/auth/demo` | starts a local-calendar session |
| POST | `/auth/logout` | ends the session |
| GET | `/tasks?from=&to=` | list tasks in the view window (1 month back to 12 months ahead; optional range, clamped) |
| POST | `/tasks` | create a task (`title`, `start`, optional `end`, `allDay`, `priority`, `kind`, `reminderMinutes`, `description`) |
| PATCH | `/tasks/:id` | update fields and/or `status: "open"\|"done"` |
| DELETE | `/tasks/:id` | delete (204) |
| POST | `/chat` | `{ message, history? }` returns `{ reply, actions, tasksChanged, provider }` |

Error codes: `VALIDATION` 400, `UNAUTHENTICATED` 401, `FORBIDDEN` 403, `NOT_FOUND` 404, `OUT_OF_RANGE` 422,
`RATE_LIMITED` 429, `GOOGLE_ERROR` 502, `INTERNAL` 500. Full request/response shapes, the Task type and the internal
interfaces are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Scripts

| Command | What it does |
|---|---|
| `npm install` | install all workspaces |
| `npm run dev` | API (watch mode, port 4000) + Vite dev server (port 5173) |
| `npm run build` | production build of the UI into `client/dist` |
| `npm start` | build, then serve UI + API together on `PORT` (default 4000) |
| `npm run serve` | serve an existing build without rebuilding |
| `npm test` | server test suite (Node's built-in test runner, no network needed) |

## Production

```bash
npm install
npm start          # builds the UI, then serves UI + API on http://localhost:4000
```

For a real deployment:

1. Set `NODE_ENV=production` (Secure cookies, dev CORS off; the server refuses to start with a `SESSION_SECRET`
   shorter than 16 characters or equal to `change-me`).
2. Terminate HTTPS in front of the server (a reverse proxy), and set `TRUST_PROXY=1` (number of proxy hops) so rate
   limiting and secure-cookie detection see the real client.
3. Set `CLIENT_URL` to the public URL (for example `https://tasks.example.com`) and `GOOGLE_REDIRECT_URI` to
   `https://tasks.example.com/api/auth/google/callback`, and add that exact redirect URI (and origin) to your OAuth
   client in Google Cloud.
4. Keep `server/data/` on persistent, private storage: it holds `sessions.json` with Google refresh tokens (file mode
   0600). Without persistence users have to sign in again after a restart.
5. The server handles `SIGINT`/`SIGTERM` gracefully and flushes sessions before exiting.

The session store and the local calendar are single JSON files, so run **one** server instance.

## Testing

```bash
npm test           # 258 tests: task service and 1-month window, chat parsing, OAuth/session handling, API
npm run build      # the UI must build cleanly
```

The tests use the in-memory calendar and stubbed Google/Anthropic clients; they never call the real services. The
client has no automated test suite; it was verified with browser automation against the production build.

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| Google error `redirect_uri_mismatch` | The redirect URI in Google Cloud must equal `GOOGLE_REDIRECT_URI` exactly (scheme, host, port, path, no trailing slash). Default: `http://localhost:4000/api/auth/google/callback`. Changes in the console can take a few minutes to apply. |
| `Error 403: access_denied` / "app has not completed verification" | Your Google account is not a **Test user**. Add it under OAuth consent screen > Test users, then retry. |
| Login screen says sign-in was cancelled | You declined the consent screen. Try again and allow the calendar permission. |
| "TaskFlow needs permission to manage your calendar events" | The calendar checkbox was unticked on the consent screen. Sign in again and tick it. |
| "Google did not grant lasting access" | Google did not issue a refresh token. Remove TaskFlow at <https://myaccount.google.com/permissions> and sign in again. |
| `invalid_grant`, or you are sent back to the login screen after a while | Access was revoked, the refresh token expired (apps in "Testing" status get refresh tokens that expire after **7 days**), or the password changed. Sign in again. Publishing the consent screen to "In production" removes the 7-day limit but shows the unverified-app warning to every user. |
| After sign-in you land on a blank/404 page, or the session is lost | `CLIENT_URL` does not match where you opened the app. Dev: `http://localhost:5173`; `npm start`: `http://localhost:4000`. Use `localhost` consistently (not `127.0.0.1`). |
| "Google sign-in is not configured on this server" | `GOOGLE_CLIENT_ID` or `GOOGLE_CLIENT_SECRET` is empty; both are required, otherwise the server runs in local-calendar mode. Restart after editing `.env`. |
| `SyntaxError`, `Unexpected token`, or Vite refuses to start | Node is too old. Check `node -v` (need >= 20.19); `nvm install 22 && nvm use 22`. |
| `Port 4000 is already in use` | Set another `PORT` in `server/.env` (and update `GOOGLE_REDIRECT_URI` and the Vite proxy via `API_TARGET=http://localhost:<port>`). |
| "That date is outside the allowed window" / `OUT_OF_RANGE` | Working as intended: dates must be within one month from today (in your timezone). |
| "The calendar is full" | The local calendar holds at most 2000 events; delete some or run `npm run reset-calendar -w server`. |
| Server exits with `SESSION_SECRET must be set...` | `NODE_ENV=production` needs a random `SESSION_SECRET` of 16+ characters. |
| Chat always says "Smart rules" | No `ANTHROPIC_API_KEY` is set (or the Claude call failed and fell back). The server log shows `[chat] LLM provider failed`. |

## Security notes

- OAuth uses the authorization-code flow on the server with a random `state` bound to a short-lived httpOnly cookie, and
  the profile is read from the signature-verified ID token. Only the narrow `calendar.events` scope is requested
  (plus `openid email profile`); TaskFlow cannot read your other Google data or manage calendars.
- Google tokens never reach the browser. The browser holds an opaque, signed, httpOnly, `SameSite=Lax` session cookie
  (`Secure` in production). The session is replaced at login (no fixation).
- Persisted sessions (including refresh tokens) are stored **unencrypted** in `server/data/sessions.json`, written with
  mode 0600 and git-ignored. Protect that directory like a credential store. Sessions expire after 14 days.
- Mutating requests need the custom `X-Requested-With` header in addition to `SameSite=Lax` (CSRF defence).
- Helmet security headers and a strict CSP; request bodies capped at 32 kB; rate limits on auth (60 / 15 min per IP) and
  chat (30 / min per session).
- All inputs are validated with zod; Google errors are sanitised before reaching the client.
- Secrets live only in `server/.env` (git-ignored). Never commit it. Rotate the client secret in Google Cloud if it leaks.
- Not included: user accounts beyond Google sign-in, encryption at rest, audit logging, multi-instance session sharing.
