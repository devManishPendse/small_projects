# TaskFlow — Architecture & API Contract

Monorepo (npm workspaces, **Node >= 20.19, Node 22 recommended**). This document is the API/interface contract and
has been updated to match the shipped implementation; sections that differ from the original design say so.

```
taskflow-calendar-manager/
├── client/                 React 19 + Vite 8 SPA (plain CSS w/ design tokens, lucide-react icons, luxon)
├── server/                 Express 5 (ESM) API  — NOTE Express 5: no "*" route strings, use "/{*splat}" or app.use fallback
│   ├── src/index.js        entrypoint: loads env, builds app, listens on PORT (default 4000), serves client/dist in prod
│   ├── src/app.js          createApp({ env, now }) -> express app (exported for tests, no listen)
│   ├── src/config.js       env parsing (see "Environment")
│   ├── src/errors.js       AppError + ErrorCodes                     [DONE - do not change API]
│   ├── src/limits.js       1-month window (getWindow/describeWindow/assertWithinWindow/clampRange) [DONE]
│   ├── src/middleware/     session, requireAuth, csrf, cors (dev only), rateLimit, errorHandler, timezone
│   ├── src/routes/         auth.js, tasks.js, chat.js, health.js
│   ├── src/calendar/       googleGateway.js, googleAuth.js (OAuth helpers), mockGateway.js, mockSeed.js (+ index.js factory)
│   ├── src/services/       taskService.js, taskMapper.js, taskSchemas.js, schedule.js
│   │                       (Task <-> Google event mapping, zod validation, window enforcement)
│   ├── src/chat/           index.js (handleChat), rules.js + intents/matcher/dates (chrono-node), llm.js (Anthropic
│   │                       tool use), executor.js (shared by both providers), format.js, text.js
│   └── test/               node:test suites (`npm test`)
└── docs/                   this file + screenshots/
```

## Product rules
* A **task** is a Google Calendar event on the user's **primary** calendar. Google Calendar is the source of
  truth — the app stores nothing about tasks itself.
* Events created by TaskFlow carry `extendedProperties.private = { taskflow: "1", kind, status, priority }`
  (`managed: true`). Other events in the window are listed too but are `managed: false` (kind `"event"`, read-only:
  PATCH/DELETE -> 403 FORBIDDEN, UI shows "Open in Google Calendar").
* **Max 1 month ahead**: every create/update date (start AND end) must lie inside
  `[start of today, end of (today + 1 calendar month)]` in the user's timezone -> otherwise `422 OUT_OF_RANGE`.
  Listing is always clamped to the window. Enforced in `taskService` (so REST *and* chat bot are both covered),
  mirrored in UI date pickers (min/max from `limits`) and explained in chat replies.
* The window is computed by `limits.js` only. Edits that leave a task's start untouched (rename, complete, extend the
  end) skip the start check, so a task that started before today can still be edited; the last covered instant is
  always checked. Chat date phrases are resolved in the user's timezone (e.g. "15 Dec" is this year unless that day is
  already past), and a day-of-month that does not exist rolls forward so the window check refuses it out loud.
* Done tasks: `status: "done"` stored in extendedProperties and event `colorId: "8"` (graphite). Reopen -> remove colour.
* Priority: `low|medium|high` (extendedProperties.priority); colorId high=`11`, medium=`5`, low=`10`.
* Reminders: every managed event gets popup reminder(s) via `reminders: { useDefault:false, overrides:[{method:"popup", minutes}] }`.
  `reminderMinutes` default 30 for tasks, 10 for reminders (0..40320 allowed).
* `kind: "reminder"` = short event (default 15 min) meant for "remind me to…" requests; `kind:"task"` = normal task
  (default 1h timed, or all-day when `allDay: true`).

## Environment (server/.env, see server/.env.example)
```
NODE_ENV=development                        # "production": Secure cookies, no dev CORS, refuses a weak SESSION_SECRET
PORT=4000
CLIENT_URL=http://localhost:5173            # where OAuth callback redirects; also CORS origin in dev
GOOGLE_CLIENT_ID= / GOOGLE_CLIENT_SECRET=   # blank => LOCAL CALENDAR mode (wire value mode:"demo"): offline calendar with a year of
                                            # sample data, saved to server/data/local-calendar.json (LOCAL_CALENDAR_FILE; empty = memory only)
GOOGLE_REDIRECT_URI=http://localhost:4000/api/auth/google/callback
SESSION_SECRET=change-me                    # signs cookie; production requires >= 16 chars and not "change-me"
ALLOW_DEMO=false                            # allow demo login even when Google creds are set
ANTHROPIC_API_KEY=                          # optional: enables LLM chat; blank => rules-based chat (chrono-node)
ANTHROPIC_MODEL=claude-haiku-5-5
DEFAULT_TIMEZONE=                           # fallback if client sends none
SESSION_FILE=                               # default server/data/sessions.json; set to an empty value = in-memory only
TRUST_PROXY=                                # reverse-proxy hops (e.g. 1) so rate limiting / HTTPS detection see the client
```
`mode` = `"google"` if GOOGLE_CLIENT_ID+SECRET are set, else `"demo"` (the local calendar). `ANTHROPIC_MODEL` is optional (default `claude-haiku-5-5`).
The built client (`client/dist`) is served by the API whenever it exists (`npm start`); in dev Vite serves it.

## Cross-cutting HTTP rules
* JSON only. Client sends `X-Timezone: <IANA>` on **every** request and `X-Requested-With: taskflow` on every
  non-GET (server rejects non-GET without it: 403 FORBIDDEN — CSRF defence on top of SameSite=Lax cookie).
* Session cookie `tf_sid`: httpOnly, SameSite=Lax, Secure when NODE_ENV=production, signed. Google sessions (TTL 14 days) are
  persisted to `server/data/sessions.json` (gitignored, file mode 0600, atomic write) so refresh tokens survive restarts.
  Tokens NEVER sent to browser. Demo sessions are memory-only, expire after 12 h and are capped at 1000 (oldest evicted).
  Expired sessions are swept at most every 10 minutes when a session is created. A persisted Google session is
  ignored if the server is later started without Google credentials.
* Dev: Vite proxies `/api` -> `http://localhost:4000` so the browser is same-origin (no CORS needed).
* Error body: `{ "error": { "code": "<ErrorCodes>", "message": "human readable" } }`.
* Google 401/invalid_grant -> destroy session, respond 401 UNAUTHENTICATED. Other Google failures -> 502 GOOGLE_ERROR (message sanitised).
* Security headers via helmet (CSP allows `img-src` from `*.googleusercontent.com` for avatars); rate limits:
  `/api/chat` 30/min per session, `/api/auth/*` 60 per 15 min per IP -> `429 RATE_LIMITED` (a code outside `ErrorCodes`).
* `X-Timezone` must be a real IANA id; anything else (`UTC+3`, `local`, `+05:30`) resolves to `UTC`. A missing header
  falls back to `DEFAULT_TIMEZONE`, then the server zone. Body limit 32 kB.
* JSON body errors (malformed, too large) -> 400 VALIDATION. Unknown `/api/*` routes -> 404 NOT_FOUND.

## Types
```ts
type Task = {
  id: string;                 // Google event id
  title: string;
  description: string;        // "" if none
  start: string;              // ISO 8601 with offset for timed; "yyyy-MM-dd" for all-day
  end: string;                // same format (all-day: EXCLUSIVE end date like Google)
  allDay: boolean;
  status: "open" | "done";
  priority: "low" | "medium" | "high";
  kind: "task" | "reminder" | "event";
  reminderMinutes: number | null;
  managed: boolean;           // created by TaskFlow (editable)
  htmlLink: string | null;    // link to the event in Google Calendar
};
type Limits = { timezone: string; minDate: string; maxDate: string; minISO: string; maxISO: string; maxMonthsAhead: 1 };
```

## Endpoints (all under /api)
| Method | Path | Body / Query | Response |
|---|---|---|---|
| GET | `/health` | – | `{ ok: true, mode: "google"\|"demo", chat: "claude"\|"rules" }` (no auth) |
| GET | `/auth/status` | – | `{ authenticated, mode, demoAllowed, chat, user: {name,email,picture}\|null, limits: Limits }` (no auth required; always 200; `mode` is the session's mode when signed in) |
| GET | `/auth/google` | – | 302 to Google consent (scopes: `openid email profile https://www.googleapis.com/auth/calendar.events`, `access_type=offline`, `prompt=consent`, random `state` bound to a short-lived httpOnly cookie). 501-style JSON error VALIDATION if in demo mode |
| GET | `/auth/google/callback` | `code,state` | verifies state, exchanges code, reads the profile from the verified ID token, creates session, 302 -> `CLIENT_URL`. On failure 302 -> `CLIENT_URL?auth=error&reason=` one of `invalid_state`, `missing_code`, `access_denied`, `calendar_access_denied` (scope not granted), `no_refresh_token`, `token_exchange_failed`, `not_configured`, `server_error` |
| POST | `/auth/demo` | – | `{ ok:true }` creates demo session (seeded mock calendar). Only when mode demo or ALLOW_DEMO |
| POST | `/auth/logout` | – | `{ ok:true }` destroys session, revokes nothing else |
| GET | `/tasks` | `?from=ISO&to=ISO` (optional, clamped to window; date-only values cover whole days in the user's zone; `from` after `to` -> 400 VALIDATION; a range wholly outside the window -> `[]` without calling Google) | `{ tasks: Task[], limits: Limits }` sorted by start asc |
| POST | `/tasks` | `{ title (1..200), description? (<=2000), start: ISO\|yyyy-MM-dd, end?: same, allDay?: bool, priority?, kind?: "task"\|"reminder", reminderMinutes? }` | `201 Task` |
| PATCH | `/tasks/:id` | any subset of the create fields + `status?: "open"\|"done"` | `200 Task` |
| DELETE | `/tasks/:id` | – | `204` |
| POST | `/chat` | `{ message (1..1000), history?: {role:"user"\|"assistant", content:string (<=2000)}[] (max 100 accepted, last 10 used) }` | `{ reply: string, actions: Action[], tasksChanged: boolean, provider: "claude"\|"rules" }` |

```ts
type Action =
  | { type: "created" | "updated" | "completed" | "deleted"; task: Task }
  | { type: "listed"; tasks: Task[] };
```
All routes except those marked "no auth" go through `requireAuth` which attaches
`req.ctx = { user, timezone, tasks /* TaskService bound to this user's calendar */, mode }`.

## Internal interfaces (the seams between parallel workstreams)

### CalendarGateway (server/src/calendar/*) — speaks the **Google Calendar v3 event resource** shape
```js
// both googleGateway(tokens/oauthClient) and mockGateway(store) implement:
gateway.listEvents({ timeMin /*ISO*/, timeMax /*ISO*/ })  -> Promise<GoogleEvent[]>   // singleEvents:true, orderBy startTime, excludes cancelled; Google: pages of 250, at most 4 pages (1000 events)
gateway.getEvent(id)                                      -> Promise<GoogleEvent>      // throws AppError NOT_FOUND
gateway.insertEvent(eventResource)                        -> Promise<GoogleEvent>
gateway.patchEvent(id, partialEventResource)              -> Promise<GoogleEvent>
gateway.deleteEvent(id)                                   -> Promise<void>
```
The mock must behave like Google (generates ids, htmlLink, `extendedProperties`, `start.dateTime|date`, `end`, `reminders`, `colorId`).
Each mock store holds at most 2000 events; inserting beyond that throws VALIDATION ("calendar is full").
Gateways translate upstream errors into `AppError` (401 / `invalid_grant` / "No refresh token is set" → UNAUTHENTICATED, 404 → NOT_FOUND, else GOOGLE_ERROR).
Sign-in refuses to create a session when Google returns no refresh token (`no_refresh_token`) or the calendar scope was not granted.

### TaskService (server/src/services/taskService.js)
```js
createTaskService({ gateway, timezone, now = () => new Date() }) -> {
  list({ from?, to? }) -> Promise<Task[]>            // clamps to window; [] when the clamped range is empty (never calls the gateway)
  get(id)              -> Promise<Task>
  create(input)        -> Promise<Task>              // validates with zod, assertWithinWindow on start+end, maps to event, inserts
  update(id, patch)    -> Promise<Task>              // 403 if !managed, re-validates window if dates change
  remove(id)           -> Promise<void>              // 403 if !managed
}
```
Throws `AppError` only (VALIDATION / OUT_OF_RANGE / FORBIDDEN / NOT_FOUND / UNAUTHENTICATED / GOOGLE_ERROR).

### Chat (server/src/chat/index.js)
```js
export async function handleChat({ message, history = [], timezone, tasks /* TaskService */, now = new Date(), env = process.env, mode /* 'google'|'demo', only changes wording */ })
  -> Promise<{ reply: string, actions: Action[], tasksChanged: boolean, provider: "claude"|"rules" }>
```
* Never throws for user-level problems (out of range, ambiguous, unknown) — returns a friendly `reply`, `actions: []`.
  Only a lost Google session (UNAUTHENTICATED) is rethrown. If a later step fails after something was already changed
  (Claude provider), the reply lists what succeeded plus a "couldn't finish the rest" note so the UI refreshes and a retry
  cannot duplicate. A `listed` reply is a one-line summary; the items travel in the `listed` action card.
* Intents: create task, create reminder ("remind me to … tomorrow at 5pm"), list ("what's on today/this week"), complete ("mark X done"),
  delete ("delete/cancel X"), reschedule ("move X to friday 3pm"), help/greeting, and a graceful "I can't do that" fallback.
* Provider A (`llm.js`): if `ANTHROPIC_API_KEY` set → Claude tool-use loop (tools: create_task, create_reminder, list_tasks, update_task, complete_task,
  delete_task). System prompt contains today's date/time, timezone and the window limit. Load the `claude-api` skill for current SDK usage.
  On any LLM failure (timeout 20 s, API error, bad output) fall back to Provider B; `provider` in the response says which answered.
* Provider B (`rules.js`): deterministic chrono-node parser (forwardDate, reference = `now` in user tz). Works with no API key.
* Both execute through `executor.js` -> `tasks.*` so the 1-month rule is enforced in ONE place; OUT_OF_RANGE becomes
  a reply like "I can only schedule up to 1 month ahead, so please pick a date between Fri 27 Nov and Sun 27 Dec 2026…".
  When only the *end* is past the window the reply says the task would run past the max date instead of blaming the start.

### Client (client/src)
Vite dev server port 5173, proxy `/api` -> 4000. `client/src/api.js` is the only module that calls fetch (adds headers above,
throws `ApiError {code,status,message}`; on 401 triggers logout state). Pages/components consume the contract above only.
In production the API serves `client/dist` itself (same origin, `npm start`).

Client behaviours worth knowing: status toggles are serialised per task and roll back to the last server-confirmed
state on failure; a `NOT_FOUND` on delete counts as success and on toggle/edit removes the stale row; the chat panel
refreshes the task list whenever a reply has `tasksChanged: true`; the calendar (month grid limited to the window) and the
task list share one task cache.

## Addendum: view window vs scheduling window, local calendar

Two windows, both from `server/src/limits.js` in the user's timezone:

| Window | Range | Used for |
|---|---|---|
| Scheduling (`getWindow`) | start of today .. end of today + 1 calendar month | `create` / `update` dates (`422 OUT_OF_RANGE` outside), date pickers, chat refusals |
| View (`getViewWindow`) | today − 1 month .. end of today + 12 months | `GET /tasks` (default range and clamp), calendar + year overview |

`Limits` therefore also carries `viewMinDate`, `viewMaxDate` (yyyy-MM-dd) and `viewMinISO`, `viewMaxISO`.
`Task` has `recurring: boolean`: an occurrence of a repeating series (`recurringEventId` set). Occurrences are never
managed, so they are read-only.

Local calendar (mode `"demo"`):
* `calendar/mockGateway.js` implements the CalendarGateway like Google, including `singleEvents` expansion of
  `recurrence: ["RRULE:..."]` (`calendar/recurrence.js`: FREQ DAILY/WEEKLY/MONTHLY/YEARLY, INTERVAL, BYDAY for weekly,
  COUNT, UNTIL; wall-clock time preserved over DST). Occurrence ids are `<seriesId>_<start>`.
* `calendar/localCalendar.js` persists one shared store to `LOCAL_CALENDAR_FILE` (atomic write after every mutation,
  corrupt files moved aside, save failures logged but non-fatal). `calendar/yearSeed.js` generates ~530 items
  (deterministic PRNG). `npm run reset-calendar -w server` re-seeds.
* With `LOCAL_CALENDAR_FILE=` (empty) each login gets its own memory-only calendar (used by the tests).
* The Google gateway pages through `events.list` (up to 12 pages x 250) because the view window is 13 months.
