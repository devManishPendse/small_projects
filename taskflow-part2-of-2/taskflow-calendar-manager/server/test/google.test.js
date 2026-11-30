import assert from 'node:assert/strict';
import { describe, it, mock } from 'node:test';
import { google } from 'googleapis';
import { AppError } from '../src/errors.js';
import { GOOGLE_SCOPES, attachTokenPersistence, buildAuthUrl, createOAuthClient } from '../src/calendar/googleAuth.js';
import { createGoogleGateway, translateGoogleError } from '../src/calendar/googleGateway.js';
import { SessionStore } from '../src/middleware/session.js';
import { expectAppError, googleEnv, startServer } from './helpers.js';

const CREDENTIALS = { clientId: 'dummy-id', clientSecret: 'dummy-secret', redirectUri: 'http://localhost:4000/api/auth/google/callback' };

describe('Google OAuth redirect', () => {
  it('builds a consent URL with the minimal scopes, offline access, state and redirect_uri', () => {
    const url = new URL(buildAuthUrl(createOAuthClient(CREDENTIALS), 'abc123'));
    assert.equal(url.origin + url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
    assert.deepEqual(url.searchParams.get('scope').split(' ').sort(), ['email', 'https://www.googleapis.com/auth/calendar.events', 'openid', 'profile']);
    assert.deepEqual(GOOGLE_SCOPES.sort(), url.searchParams.get('scope').split(' ').sort());
    assert.equal(url.searchParams.get('access_type'), 'offline');
    assert.equal(url.searchParams.get('prompt'), 'consent');
    assert.equal(url.searchParams.get('state'), 'abc123');
    assert.equal(url.searchParams.get('redirect_uri'), CREDENTIALS.redirectUri);
    assert.equal(url.searchParams.get('client_id'), 'dummy-id');
    assert.equal(url.searchParams.get('response_type'), 'code');
    assert.ok(!url.search.includes('dummy-secret'));
  });

  it('GET /api/auth/google redirects to Google and binds a random state to an httpOnly cookie', async () => {
    const server = await startServer({ env: googleEnv() });
    try {
      const first = await server.request('/api/auth/google');
      assert.equal(first.status, 302);
      const location = new URL(first.headers.get('location'));
      assert.equal(location.hostname, 'accounts.google.com');
      assert.equal(location.searchParams.get('redirect_uri'), 'http://localhost:4000/api/auth/google/callback');
      assert.equal(location.searchParams.get('access_type'), 'offline');

      const state = location.searchParams.get('state');
      assert.ok(state.length >= 32);
      const cookie = first.headers.getSetCookie().find((line) => line.startsWith('tf_oauth_state='));
      assert.ok(cookie.startsWith(`tf_oauth_state=${state};`));
      assert.match(cookie, /HttpOnly/i);
      assert.match(cookie, /SameSite=Lax/i);
      assert.match(cookie, /Path=\/api\/auth\/google/);

      const second = await server.request('/api/auth/google');
      assert.notEqual(new URL(second.headers.get('location')).searchParams.get('state'), state);
    } finally {
      await server.close();
    }
  });
});

describe('Google OAuth callback', () => {
  const callback = async (server, query) => server.request(`/api/auth/google/callback?${new URLSearchParams(query)}`);
  const location = (res) => new URL(res.headers.get('location'));

  it('rejects a missing or mismatching state, clears the state cookie and never creates a session', async () => {
    const server = await startServer({ env: googleEnv() });
    try {
      const noCookie = await callback(server, { code: 'c', state: 'whatever' });
      assert.equal(noCookie.status, 302);
      assert.equal(location(noCookie).origin, 'http://localhost:5173');
      assert.equal(location(noCookie).searchParams.get('auth'), 'error');
      assert.equal(location(noCookie).searchParams.get('reason'), 'invalid_state');

      await server.request('/api/auth/google');
      assert.ok(server.cookies().has('tf_oauth_state'));
      const wrong = await callback(server, { code: 'c', state: 'not-the-state' });
      assert.equal(location(wrong).searchParams.get('reason'), 'invalid_state');
      assert.ok(!server.cookies().has('tf_oauth_state'), 'state is single-use');
      assert.ok(!server.cookies().has('tf_sid'));
      assert.equal((await server.request('/api/auth/status')).json.authenticated, false);
    } finally {
      await server.close();
    }
  });

  it('reports a denied consent screen and a missing code', async () => {
    const server = await startServer({ env: googleEnv() });
    try {
      const state = async () => new URL((await server.request('/api/auth/google')).headers.get('location')).searchParams.get('state');
      assert.equal(location(await callback(server, { error: 'access_denied', state: await state() })).searchParams.get('reason'), 'access_denied');
      assert.equal(location(await callback(server, { state: await state() })).searchParams.get('reason'), 'missing_code');
    } finally {
      await server.close();
    }
  });
});

describe('Google OAuth callback (successful sign-in, token exchange stubbed)', () => {
  const stubGoogle = ({ scope, withRefreshToken = true }) => {
    const profile = { name: 'Ada Lovelace', email: 'ada@example.com', picture: 'https://lh3.googleusercontent.com/a/ada' };
    mock.method(google.auth.OAuth2.prototype, 'getToken', async () => ({
      tokens: { access_token: 'at', refresh_token: withRefreshToken ? 'rt' : undefined, expiry_date: 123, id_token: 'jwt', scope, token_type: 'Bearer' },
    }));
    mock.method(google.auth.OAuth2.prototype, 'verifyIdToken', async () => ({ getPayload: () => profile }));
  };
  const signIn = async (server) => {
    const state = new URL((await server.request('/api/auth/google')).headers.get('location')).searchParams.get('state');
    return server.request(`/api/auth/google/callback?${new URLSearchParams({ code: 'auth-code', state })}`);
  };

  it('creates a Google session, keeps tokens server-side and redirects to the client', async () => {
    stubGoogle({ scope: 'openid email profile https://www.googleapis.com/auth/calendar.events' });
    const server = await startServer({ env: googleEnv() });
    try {
      const res = await signIn(server);
      assert.equal(res.status, 302);
      assert.equal(res.headers.get('location'), 'http://localhost:5173/');
      const status = (await server.request('/api/auth/status')).json;
      assert.equal(status.authenticated, true);
      assert.equal(status.mode, 'google');
      assert.deepEqual(status.user, { name: 'Ada Lovelace', email: 'ada@example.com', picture: 'https://lh3.googleusercontent.com/a/ada' });
      assert.doesNotMatch(JSON.stringify(status), /token|"rt"|"at"/, 'tokens never reach the browser');
    } finally {
      mock.restoreAll();
      await server.close();
    }
  });

  it('refuses a sign-in without a refresh token, which would expire within the hour', async () => {
    stubGoogle({ scope: 'openid email profile https://www.googleapis.com/auth/calendar.events', withRefreshToken: false });
    const server = await startServer({ env: googleEnv() });
    try {
      const res = await signIn(server);
      assert.equal(new URL(res.headers.get('location')).searchParams.get('reason'), 'no_refresh_token');
      assert.equal((await server.request('/api/auth/status')).json.authenticated, false);
    } finally {
      mock.restoreAll();
      await server.close();
    }
  });

  it('refuses a sign-in where the calendar permission was not granted', async () => {
    stubGoogle({ scope: 'openid email profile' });
    const server = await startServer({ env: googleEnv() });
    try {
      const res = await signIn(server);
      assert.equal(new URL(res.headers.get('location')).searchParams.get('reason'), 'calendar_access_denied');
      assert.equal((await server.request('/api/auth/status')).json.authenticated, false);
    } finally {
      mock.restoreAll();
      await server.close();
    }
  });
});

describe('Google gateway', () => {
  const fakeCalendar = (handlers) => ({ events: handlers });
  const apiError = (status, extra = {}) => Object.assign(new Error(`HTTP ${status}`), { status, ...extra });

  it('lists the primary calendar with the contract parameters and drops cancelled events', async () => {
    let params;
    const gateway = createGoogleGateway(null, fakeCalendar({
      list: async (p) => { params = p; return { data: { items: [{ id: 'a', status: 'confirmed' }, { id: 'b', status: 'cancelled' }] } }; },
    }));
    const events = await gateway.listEvents({ timeMin: '2026-11-27T00:00:00Z', timeMax: '2026-12-27T00:00:00Z' });
    assert.deepEqual(events.map((e) => e.id), ['a']);
    assert.deepEqual(params, {
      calendarId: 'primary', timeMin: '2026-11-27T00:00:00Z', timeMax: '2026-12-27T00:00:00Z',
      singleEvents: true, orderBy: 'startTime', maxResults: 250, showDeleted: false, pageToken: undefined,
    });
  });

  it('follows nextPageToken, and stops after a bounded number of pages', async () => {
    const seen = [];
    const paged = createGoogleGateway(null, fakeCalendar({
      list: async ({ pageToken }) => {
        seen.push(pageToken);
        return pageToken ? { data: { items: [{ id: 'b' }] } } : { data: { items: [{ id: 'a' }], nextPageToken: 'p2' } };
      },
    }));
    assert.deepEqual((await paged.listEvents({ timeMin: 'a', timeMax: 'b' })).map((e) => e.id), ['a', 'b']);
    assert.deepEqual(seen, [undefined, 'p2']);

    let calls = 0;
    const endless = createGoogleGateway(null, fakeCalendar({ list: async () => { calls += 1; return { data: { items: [], nextPageToken: 'more' } }; } }));
    await endless.listEvents({ timeMin: 'a', timeMax: 'b' });
    assert.equal(calls, 12);
  });

  it('passes insert/patch/delete through without notifying attendees', async () => {
    const calls = [];
    const gateway = createGoogleGateway(null, fakeCalendar({
      insert: async (p) => { calls.push(['insert', p]); return { data: { id: 'new' } }; },
      patch: async (p) => { calls.push(['patch', p]); return { data: { id: p.eventId } }; },
      delete: async (p) => { calls.push(['delete', p]); return { data: '' }; },
    }));
    assert.equal((await gateway.insertEvent({ summary: 's' })).id, 'new');
    assert.equal((await gateway.patchEvent('e1', { summary: 't' })).id, 'e1');
    assert.equal(await gateway.deleteEvent('e1'), undefined);
    assert.deepEqual(calls.map(([name, p]) => [name, p.calendarId, p.sendUpdates]), [['insert', 'primary', 'none'], ['patch', 'primary', 'none'], ['delete', 'primary', 'none']]);
    assert.deepEqual(calls[1][1].requestBody, { summary: 't' });
  });

  it('treats cancelled events as NOT_FOUND', async () => {
    const gateway = createGoogleGateway(null, fakeCalendar({ get: async () => ({ data: { id: 'x', status: 'cancelled' } }) }));
    await assert.rejects(gateway.getEvent('x'), expectAppError('NOT_FOUND'));
  });

  it('maps upstream failures to AppErrors without leaking upstream text', async () => {
    const cases = [
      [apiError(401), 'UNAUTHENTICATED', 401],
      [new Error('invalid_grant'), 'UNAUTHENTICATED', 401],
      [new Error('No refresh token is set.'), 'UNAUTHENTICATED', 401],
      [apiError(400, { response: { data: { error: 'invalid_grant' } } }), 'UNAUTHENTICATED', 401],
      [apiError(404), 'NOT_FOUND', 404],
      [apiError(410), 'NOT_FOUND', 404],
      [apiError(403), 'GOOGLE_ERROR', 502],
      [apiError(429), 'GOOGLE_ERROR', 502],
      [apiError(500), 'GOOGLE_ERROR', 502],
      [new Error('connect ECONNREFUSED 1.2.3.4 token=ya29.secret'), 'GOOGLE_ERROR', 502],
    ];
    for (const [error, code, status] of cases) {
      const mapped = translateGoogleError(error);
      assert.equal(mapped.code, code, error.message);
      assert.equal(mapped.status, status);
      assert.doesNotMatch(mapped.message, /ya29|ECONNREFUSED|HTTP \d+/);
    }
    const passthrough = new AppError('FORBIDDEN', 'x');
    assert.equal(translateGoogleError(passthrough), passthrough);

    const gateway = createGoogleGateway(null, fakeCalendar({ list: async () => { throw apiError(401); } }));
    await assert.rejects(gateway.listEvents({ timeMin: 'a', timeMax: 'b' }), expectAppError('UNAUTHENTICATED', 401));
  });
});

describe('token refresh persistence', () => {
  it('merges refreshed tokens into the session, keeping the refresh token', () => {
    const sessions = new SessionStore();
    const session = sessions.create({ mode: 'google', user: {}, tokens: { access_token: 'old', refresh_token: 'keep-me', expiry_date: 1 } });
    const client = createOAuthClient(CREDENTIALS);
    attachTokenPersistence(client, sessions, session.id);

    client.emit('tokens', { access_token: 'new', expiry_date: 2, id_token: 'must-not-be-stored' });
    assert.deepEqual(sessions.get(session.id).tokens, { access_token: 'new', refresh_token: 'keep-me', expiry_date: 2 });

    sessions.destroy(session.id);
    assert.doesNotThrow(() => client.emit('tokens', { access_token: 'later' }));
  });
});
