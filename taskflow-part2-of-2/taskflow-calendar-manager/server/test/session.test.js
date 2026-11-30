import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import express from 'express';
import cookieParser from 'cookie-parser';
import { AppError } from '../src/errors.js';
import { buildConfig } from '../src/config.js';
import { createErrorHandler } from '../src/middleware/errorHandler.js';
import { SessionStore, attachSession } from '../src/middleware/session.js';
import { baseEnv, clock, signCookieValue } from './helpers.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'taskflow-sessions-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const google = (extra = {}) => ({ mode: 'google', user: { name: 'A', email: 'a@x.test' }, tokens: { access_token: 't', refresh_token: 'r' }, ...extra });

describe('SessionStore', () => {
  it('persists Google sessions atomically (0600, no temp leftovers), never demo sessions, and reloads them', async () => {
    const file = path.join(tmp, 'nested', 'sessions.json');
    const store = new SessionStore({ filePath: file });
    const kept = store.create(google());
    store.create({ mode: 'demo', user: {}, calendar: {} });
    const removed = store.create(google());
    store.destroy(removed.id);
    store.update(kept.id, { tokens: { access_token: 'refreshed', refresh_token: 'r' } });
    await store.flush();

    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.deepEqual(Object.keys(saved.sessions), [kept.id]);
    assert.equal(saved.sessions[kept.id].tokens.access_token, 'refreshed');
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    assert.deepEqual(fs.readdirSync(path.dirname(file)), ['sessions.json']);

    const reloaded = new SessionStore({ filePath: file });
    assert.equal(reloaded.get(kept.id).tokens.access_token, 'refreshed');
    assert.equal(reloaded.get(removed.id), null);
  });

  it('expires sessions and skips expired or corrupt entries on load', async () => {
    let current = new Date('2026-11-27T10:00:00Z');
    const file = path.join(tmp, 'expiry.json');
    const store = new SessionStore({ filePath: file, now: () => current, ttlMs: 1000 });
    const { id } = store.create(google());
    await store.flush();
    assert.ok(store.get(id));
    current = new Date(current.getTime() + 1001);
    assert.equal(store.get(id), null);
    assert.equal(new SessionStore({ filePath: file, now: () => current }).get(id), null);

    fs.writeFileSync(file, '{not json');
    assert.doesNotThrow(() => new SessionStore({ filePath: file }));
  });

  it('sweeps abandoned sessions that are never requested again', () => {
    let current = new Date('2026-11-27T10:00:00Z');
    const store = new SessionStore({ now: () => current, ttlMs: 60_000 });
    const abandoned = Array.from({ length: 5 }, () => store.create({ mode: 'demo', user: {} }));
    current = new Date(current.getTime() + 11 * 60 * 1000);
    const fresh = store.create({ mode: 'demo', user: {} });
    for (const { id } of abandoned) assert.equal(store.get(id), null);
    assert.ok(store.get(fresh.id));
    assert.equal(store.size, 1);
  });

  it('gives demo sessions a shorter TTL and caps live demo sessions, evicting the oldest', () => {
    const store = new SessionStore({ maxDemoSessions: 3 });
    const googleSession = store.create(google());
    const demos = Array.from({ length: 5 }, () => store.create({ mode: 'demo', user: {} }));
    assert.ok(demos[0].expiresAt - demos[0].createdAt < googleSession.expiresAt - googleSession.createdAt);
    assert.deepEqual(demos.map(({ id }) => store.get(id) !== null), [false, false, true, true, true]);
    assert.ok(store.get(googleSession.id));
  });

  it('removes its temp file when the atomic write fails and cleans stale ones on load', async () => {
    const dir = path.join(tmp, 'tmpfiles');
    fs.mkdirSync(path.join(dir, 'sessions.json'), { recursive: true });
    const originalError = console.error;
    console.error = () => {};
    try {
      const store = new SessionStore({ filePath: path.join(dir, 'sessions.json') });
      store.create(google());
      await store.flush();
    } finally {
      console.error = originalError;
    }
    assert.deepEqual(fs.readdirSync(dir), ['sessions.json']);

    fs.rmSync(path.join(dir, 'sessions.json'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'sessions.json.99.0.tmp'), '{"refresh_token":"r"}');
    new SessionStore({ filePath: path.join(dir, 'sessions.json') });
    assert.deepEqual(fs.readdirSync(dir), []);
  });
});

describe('error handler and sessions', () => {
  it('destroys the session and clears the cookie on UNAUTHENTICATED (e.g. revoked Google access)', async () => {
    const config = buildConfig(baseEnv());
    const sessions = new SessionStore({ now: clock() });
    const session = sessions.create(google());

    const app = express();
    app.use(cookieParser(config.sessionSecret), attachSession(sessions));
    app.get('/revoked', () => { throw new AppError('UNAUTHENTICATED', 'Google access revoked'); });
    app.get('/boom', () => { throw new Error('secret internal detail ya29.token'); });
    app.use(createErrorHandler({ sessions, config }));
    const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
    const base = `http://127.0.0.1:${server.address().port}`;
    const originalError = console.error;
    console.error = () => {};
    try {
      const cookie = `tf_sid=${signCookieValue(session.id, config.sessionSecret)}`;
      const res = await fetch(`${base}/revoked`, { headers: { cookie } });
      assert.equal(res.status, 401);
      assert.equal((await res.json()).error.code, 'UNAUTHENTICATED');
      assert.match(res.headers.getSetCookie().join(';'), /tf_sid=;/);
      assert.equal(sessions.get(session.id), null);

      const boom = await fetch(`${base}/boom`);
      assert.equal(boom.status, 500);
      const body = await boom.json();
      assert.equal(body.error.code, 'INTERNAL');
      assert.doesNotMatch(JSON.stringify(body), /ya29|secret|stack| at /);
    } finally {
      console.error = originalError;
      server.close();
      server.closeAllConnections();
    }
  });
});
