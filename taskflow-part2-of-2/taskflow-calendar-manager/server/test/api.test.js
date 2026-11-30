import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { baseEnv, startServer } from './helpers.js';

const TZ = 'Europe/Berlin';
const api = { timezone: TZ };

describe('HTTP API (demo mode)', () => {
  let server;
  before(async () => { server = await startServer(); });
  after(() => server.close());

  it('GET /api/health is public', async () => {
    const res = await server.request('/api/health');
    assert.equal(res.status, 200);
    assert.deepEqual(res.json, { ok: true, mode: 'demo', chat: 'rules' });
  });

  it('GET /api/auth/status describes an anonymous visitor with the window limits for their timezone', async () => {
    const res = await server.request('/api/auth/status', api);
    assert.equal(res.status, 200);
    assert.deepEqual(res.json, {
      authenticated: false, mode: 'demo', demoAllowed: true, chat: 'rules', user: null,
      limits: {
        timezone: TZ, minDate: '2026-11-27', maxDate: '2026-12-27',
        minISO: '2026-11-26T23:00:00.000Z', maxISO: '2026-12-27T22:59:59.999Z', maxMonthsAhead: 1,
        viewMinDate: '2026-10-27', viewMaxDate: '2027-11-27',
        viewMinISO: '2026-10-26T23:00:00.000Z', viewMaxISO: '2027-11-27T22:59:59.999Z',
      },
    });
    assert.equal(res.headers.get('cache-control'), 'no-store');
  });

  it('falls back to a valid timezone when X-Timezone is garbage', async () => {
    const res = await server.request('/api/auth/status', { timezone: 'Mars/Olympus' });
    assert.equal(res.json.limits.timezone, 'UTC');
  });

  it('requires a session for task and chat routes', async () => {
    server.resetCookies();
    for (const [method, path] of [['GET', '/api/tasks'], ['POST', '/api/tasks'], ['PATCH', '/api/tasks/x'], ['DELETE', '/api/tasks/x'], ['POST', '/api/chat']]) {
      const res = await server.request(path, { method, body: method === 'GET' || method === 'DELETE' ? undefined : {} });
      assert.equal(res.status, 401, `${method} ${path}`);
      assert.equal(res.json.error.code, 'UNAUTHENTICATED');
    }
  });

  it('requires the X-Requested-With header on every non-GET request', async () => {
    const res = await server.request('/api/auth/demo', { method: 'POST', csrf: false });
    assert.equal(res.status, 403);
    assert.equal(res.json.error.code, 'FORBIDDEN');
    await server.login();
    const task = await server.request('/api/tasks', { method: 'POST', csrf: false, body: { title: 'x', start: '2026-12-01T10:00:00Z' } });
    assert.equal(task.status, 403);
    assert.equal((await server.request('/api/tasks', { method: 'DELETE', csrf: false })).status, 403);
  });

  it('ignores a tampered session cookie', async () => {
    await server.login();
    const [name, value] = [...server.cookies()].find(([key]) => key === 'tf_sid');
    server.setCookie(name, `${value}x`);
    assert.equal((await server.request('/api/tasks')).status, 401);
    server.resetCookies();
    server.setCookie('tf_sid', 'forged-unsigned-id');
    assert.equal((await server.request('/api/auth/status')).json.authenticated, false);
  });

  it('sets a hardened session cookie', async () => {
    server.resetCookies();
    const res = await server.request('/api/auth/demo', { method: 'POST' });
    const cookie = res.headers.getSetCookie().find((line) => line.startsWith('tf_sid='));
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Lax/i);
    assert.match(cookie, /Path=\//i);
    assert.doesNotMatch(cookie, /Secure/i, 'Secure only in production');
  });

  describe('demo flow', () => {
    before(async () => { server.resetCookies(); await server.login(api); });

    it('status shows the demo user', async () => {
      const { json } = await server.request('/api/auth/status', api);
      assert.equal(json.authenticated, true);
      assert.deepEqual(json.user, { name: 'Demo User', email: 'demo@taskflow.local', picture: null });
      assert.equal(json.mode, 'demo');
    });

    it('lists seeded tasks, creates, patches, completes and deletes', async () => {
      const list = await server.request('/api/tasks', api);
      assert.equal(list.status, 200);
      assert.ok(list.json.tasks.length >= 10);
      assert.equal(list.json.limits.maxDate, '2026-12-27');
      assert.ok(list.json.tasks.some((task) => !task.managed));

      const created = await server.request('/api/tasks', { ...api, method: 'POST', body: { title: 'Ship it', start: '2026-12-02T09:30:00+01:00', priority: 'high' } });
      assert.equal(created.status, 201);
      assert.equal(created.json.title, 'Ship it');
      assert.equal(created.json.end, '2026-12-02T10:30:00+01:00');
      assert.equal(created.json.managed, true);
      const id = created.json.id;

      assert.ok((await server.request('/api/tasks', api)).json.tasks.some((task) => task.id === id));

      const patched = await server.request(`/api/tasks/${id}`, { ...api, method: 'PATCH', body: { title: 'Ship it today', status: 'done' } });
      assert.equal(patched.status, 200);
      assert.equal(patched.json.title, 'Ship it today');
      assert.equal(patched.json.status, 'done');

      const removed = await server.request(`/api/tasks/${id}`, { ...api, method: 'DELETE' });
      assert.equal(removed.status, 204);
      assert.equal(removed.text, '');
      assert.ok(!(await server.request('/api/tasks', api)).json.tasks.some((task) => task.id === id));
      assert.equal((await server.request(`/api/tasks/${id}`, { ...api, method: 'DELETE' })).json.error.code, 'NOT_FOUND');
    });

    it('answers OUT_OF_RANGE with 422 and the contract body shape', async () => {
      const res = await server.request('/api/tasks', { ...api, method: 'POST', body: { title: 'Too far', start: '2027-01-30T09:00:00+01:00' } });
      assert.equal(res.status, 422);
      assert.deepEqual(Object.keys(res.json), ['error']);
      assert.deepEqual(Object.keys(res.json.error).sort(), ['code', 'message']);
      assert.equal(res.json.error.code, 'OUT_OF_RANGE');
      assert.match(res.json.error.message, /27 December 2026/);
    });

    it('answers validation problems with 400 VALIDATION', async () => {
      const post = (body) => server.request('/api/tasks', { ...api, method: 'POST', body });
      for (const body of [{}, { title: '', start: '2026-12-01T10:00:00Z' }, { title: 'x' }, { title: 'x', start: 'soon' }, { title: 'x', start: '2026-12-01T10:00:00Z', end: '2026-12-01T09:00:00Z' }]) {
        const res = await post(body);
        assert.equal(res.status, 400, JSON.stringify(body));
        assert.equal(res.json.error.code, 'VALIDATION');
      }
      assert.equal((await server.request('/api/tasks', { ...api, method: 'POST' })).status, 400, 'missing body');
      assert.equal((await server.request('/api/tasks?from=garbage', api)).json.error.code, 'VALIDATION');
      assert.equal((await server.request('/api/tasks?from=2026-12-10&to=2026-12-01', api)).json.error.code, 'VALIDATION');
    });

    it('answers malformed JSON with VALIDATION and oversized bodies with 413', async () => {
      const malformed = await server.request('/api/tasks', { ...api, method: 'POST', body: '{"title": ' });
      assert.equal(malformed.status, 400);
      assert.deepEqual(malformed.json, { error: { code: 'VALIDATION', message: 'Request body is not valid JSON.' } });
      const huge = await server.request('/api/tasks', { ...api, method: 'POST', body: { title: 'x'.repeat(64 * 1024) } });
      assert.equal(huge.status, 413);
      assert.equal(huge.json.error.code, 'VALIDATION');
    });

    it('forbids editing and deleting events TaskFlow did not create', async () => {
      const foreign = (await server.request('/api/tasks', api)).json.tasks.find((task) => !task.managed);
      const patch = await server.request(`/api/tasks/${foreign.id}`, { ...api, method: 'PATCH', body: { title: 'x' } });
      assert.equal(patch.status, 403);
      assert.equal(patch.json.error.code, 'FORBIDDEN');
      assert.equal((await server.request(`/api/tasks/${foreign.id}`, { ...api, method: 'DELETE' })).status, 403);
    });

    it('clamps the list range to the view window (1 month back, 12 months ahead)', async () => {
      const res = await server.request('/api/tasks?from=2000-01-01T00:00:00Z&to=2100-01-01T00:00:00Z', api);
      assert.equal(res.status, 200);
      const days = res.json.tasks.map((task) => task.start.slice(0, 10)).sort();
      assert.ok(days.length > 100, 'a year of local sample data');
      assert.ok(days[0] >= '2026-10-27' && days.at(-1) <= '2027-11-27');
    });

    it('returns an empty list for ranges entirely outside the view window', async () => {
      const res = await server.request('/api/tasks?from=2028-06-01&to=2028-06-30', api);
      assert.equal(res.status, 200);
      assert.deepEqual(res.json.tasks, []);
    });

    it('chat validates its body and returns the contract shape', async () => {
      const chat = (body) => server.request('/api/chat', { ...api, method: 'POST', body });
      for (const body of [{}, { message: '' }, { message: '   ' }, { message: 'x'.repeat(1001) }, { message: 'hi', history: [{ role: 'system', content: 'x' }] }, { message: 5 }]) {
        const res = await chat(body);
        assert.equal(res.status, 400, JSON.stringify(body).slice(0, 60));
        assert.equal(res.json.error.code, 'VALIDATION');
      }
      const ok = await chat({ message: 'hello', history: Array.from({ length: 30 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `m${i}` })) });
      assert.equal(ok.status, 200);
      assert.equal(typeof ok.json.reply, 'string');
      assert.ok(Array.isArray(ok.json.actions));
      assert.equal(typeof ok.json.tasksChanged, 'boolean');
      assert.match(ok.json.provider, /^(claude|rules)$/);
    });

    it('chat creates a reminder in the session calendar, names the local calendar, and refuses dates beyond the window', async () => {
      const chat = (message) => server.request('/api/chat', { ...api, method: 'POST', body: { message } });
      const created = await chat('remind me to call mom tomorrow at 5pm');
      assert.equal(created.status, 200);
      assert.equal(created.json.tasksChanged, true);
      assert.equal(created.json.actions[0].type, 'created');
      assert.match(created.json.reply, /local calendar/);
      const { task } = created.json.actions[0];
      assert.equal(task.title, 'Call mom');
      assert.equal(task.kind, 'reminder');
      assert.equal(task.start.slice(0, 10), '2026-11-28');
      assert.ok((await server.request('/api/tasks', api)).json.tasks.some((t) => t.id === task.id));

      const refused = await chat('remind me to renew passport on 2027-03-15');
      assert.equal(refused.json.tasksChanged, false);
      assert.deepEqual(refused.json.actions, []);
      assert.match(refused.json.reply, /1 month/);
    });

    it('isolates in-memory local calendars per session', async () => {
      const created = await server.request('/api/tasks', { ...api, method: 'POST', body: { title: 'Mine only', start: '2026-12-03T10:00:00Z' } });
      const other = await startServer();
      try {
        await other.login();
        const tasks = (await other.request('/api/tasks')).json.tasks;
        assert.ok(!tasks.some((task) => task.id === created.json.id));
      } finally {
        await other.close();
      }
    });

    it('logout ends the session', async () => {
      const res = await server.request('/api/auth/logout', { ...api, method: 'POST' });
      assert.deepEqual(res.json, { ok: true });
      assert.equal((await server.request('/api/tasks', api)).status, 401);
      assert.equal((await server.request('/api/auth/status', api)).json.authenticated, false);
    });
  });

  it('returns JSON 404 for unknown API routes', async () => {
    const res = await server.request('/api/does-not-exist');
    assert.equal(res.status, 404);
    assert.equal(res.json.error.code, 'NOT_FOUND');
  });

  it('refuses Google sign-in in demo mode with a VALIDATION error', async () => {
    const res = await server.request('/api/auth/google');
    assert.equal(res.status, 400);
    assert.equal(res.json.error.code, 'VALIDATION');
  });

  it('rate-limits chat to 30 requests per minute per session', async () => {
    const fresh = await startServer();
    try {
      await fresh.login();
      let last;
      for (let i = 0; i < 31; i += 1) last = await fresh.request('/api/chat', { method: 'POST', body: { message: 'help' } });
      assert.equal(last.status, 429);
      assert.equal(last.json.error.code, 'RATE_LIMITED');
    } finally {
      await fresh.close();
    }
  });
});

describe('HTTP API (Google credentials configured, demo disallowed)', () => {
  let server;
  before(async () => {
    server = await startServer({ env: baseEnv({ GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret' }) });
  });
  after(() => server.close());

  it('reports google mode and forbids demo login', async () => {
    assert.equal((await server.request('/api/health')).json.mode, 'google');
    const status = (await server.request('/api/auth/status')).json;
    assert.deepEqual([status.mode, status.demoAllowed], ['google', false]);
    const demo = await server.request('/api/auth/demo', { method: 'POST' });
    assert.equal(demo.status, 403);
    assert.equal(demo.json.error.code, 'FORBIDDEN');
  });
});

describe('HTTP API (ALLOW_DEMO with Google credentials)', () => {
  it('permits demo sessions, which report mode "demo"', async () => {
    const server = await startServer({ env: baseEnv({ GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret', ALLOW_DEMO: 'true' }) });
    try {
      assert.equal((await server.request('/api/auth/status')).json.demoAllowed, true);
      await server.login();
      const status = (await server.request('/api/auth/status')).json;
      assert.deepEqual([status.authenticated, status.mode], [true, 'demo']);
      assert.equal((await server.request('/api/tasks')).status, 200);
    } finally {
      await server.close();
    }
  });
});
