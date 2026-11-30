import { createHmac } from 'node:crypto';
import { createApp } from '../src/app.js';
import { createMockGateway, createMockStore } from '../src/calendar/mockGateway.js';
import { createTaskService } from '../src/services/taskService.js';

// Friday 27 Nov 2026, 10:00 UTC. Window (UTC): 2026-11-27 .. 2026-12-27.
export const NOW = new Date('2026-11-27T10:00:00Z');
export const clock = (date = NOW) => () => date;

export const baseEnv = (overrides = {}) => ({
  SESSION_SECRET: 'test-secret-test-secret',
  SESSION_FILE: '', // memory-only sessions
  LOCAL_CALENDAR_FILE: '', // memory-only local calendar (fresh seed per login)
  CLIENT_URL: 'http://localhost:5173',
  ...overrides,
});

export const googleEnv = (overrides = {}) => baseEnv({
  GOOGLE_CLIENT_ID: 'dummy-client-id.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'dummy-secret',
  GOOGLE_REDIRECT_URI: 'http://localhost:4000/api/auth/google/callback',
  ...overrides,
});

/** Task service wired to a fresh seeded mock calendar. */
export function createTestService({ timezone = 'UTC', now = NOW } = {}) {
  const store = createMockStore({ timezone, now: clock(now) });
  const gateway = createMockGateway(store);
  return { store, gateway, service: createTaskService({ gateway, timezone, now: clock(now) }) };
}

export const expectAppError = (code, status) => (err) => {
  if (err.code !== code || (status && err.status !== status)) {
    throw new Error(`expected AppError ${code}${status ? `/${status}` : ''}, got ${err.code}/${err.status}: ${err.message}`);
  }
  return true;
};

/** Boots the app on an ephemeral port and returns a tiny cookie-aware JSON client. */
export async function startServer({ env = baseEnv(), now = NOW, ...options } = {}) {
  const app = createApp({ env, now: clock(now), ...options });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  let cookies = new Map();

  async function request(path, { method = 'GET', body, headers = {}, csrf = method !== 'GET', timezone = 'UTC', redirect = 'manual' } = {}) {
    const requestHeaders = { 'X-Timezone': timezone, ...headers };
    if (csrf) requestHeaders['X-Requested-With'] = 'taskflow';
    if (body !== undefined) requestHeaders['Content-Type'] = 'application/json';
    if (cookies.size) requestHeaders.Cookie = [...cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(baseUrl + path, {
      method,
      headers: requestHeaders,
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      redirect,
    });
    for (const line of res.headers.getSetCookie()) {
      const [pair] = line.split(';');
      const [name, ...value] = pair.split('=');
      if (/expires=thu, 01 jan 1970/i.test(line) || value.join('=') === '') cookies.delete(name);
      else cookies.set(name, value.join('='));
    }
    const text = await res.text();
    return { status: res.status, headers: res.headers, text, json: text && res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null };
  }

  return {
    app,
    request,
    baseUrl,
    cookies: () => cookies,
    setCookie: (name, value) => cookies.set(name, value),
    resetCookies: () => { cookies = new Map(); },
    login: async (options) => {
      const res = await request('/api/auth/demo', { method: 'POST', ...options });
      if (res.status !== 200) throw new Error(`demo login failed: ${res.status} ${res.text}`);
    },
    close: () => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }),
  };
}

/** Same signature cookie-parser verifies: `s:<value>.<base64 hmac-sha256 without padding>`. */
export function signCookieValue(value, secret) {
  const signature = createHmac('sha256', secret).update(value).digest('base64').replace(/=+$/, '');
  return encodeURIComponent(`s:${value}.${signature}`);
}
