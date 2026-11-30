import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { buildConfig } from '../src/config.js';
import { baseEnv, startServer } from './helpers.js';

describe('config', () => {
  it('defaults to demo mode with rules chat', () => {
    const config = buildConfig({});
    assert.equal(config.mode, 'demo');
    assert.equal(config.chat, 'rules');
    assert.equal(config.port, 4000);
    assert.equal(config.allowDemo, true);
    assert.equal(config.google.redirectUri, 'http://localhost:4000/api/auth/google/callback');
    assert.ok(config.sessionFile.endsWith(path.join('server', 'data', 'sessions.json')));
  });

  it('switches to google mode only when both credentials are present', () => {
    assert.equal(buildConfig({ GOOGLE_CLIENT_ID: 'a' }).mode, 'demo');
    const config = buildConfig({ GOOGLE_CLIENT_ID: 'a', GOOGLE_CLIENT_SECRET: 'b', ANTHROPIC_API_KEY: 'k' });
    assert.deepEqual([config.mode, config.allowDemo, config.chat], ['google', false, 'claude']);
    assert.equal(buildConfig({ GOOGLE_CLIENT_ID: 'a', GOOGLE_CLIENT_SECRET: 'b', ALLOW_DEMO: 'true' }).allowDemo, true);
  });

  it('validates PORT and CLIENT_URL, and requires a strong secret in production', () => {
    assert.throws(() => buildConfig({ PORT: 'abc' }), /PORT/);
    assert.throws(() => buildConfig({ CLIENT_URL: 'not a url' }), /CLIENT_URL/);
    assert.throws(() => buildConfig({ NODE_ENV: 'production' }), /SESSION_SECRET/);
    assert.throws(() => buildConfig({ NODE_ENV: 'production', SESSION_SECRET: 'change-me' }), /SESSION_SECRET/);
    assert.equal(buildConfig({ NODE_ENV: 'production', SESSION_SECRET: 'x'.repeat(32) }).isProduction, true);
  });

  it('treats an empty SESSION_FILE as in-memory sessions', () => {
    assert.equal(buildConfig({ SESSION_FILE: '' }).sessionFile, null);
    assert.equal(buildConfig({ SESSION_FILE: '/tmp/s.json' }).sessionFile, '/tmp/s.json');
  });
});

describe('production static serving', () => {
  it('serves the SPA with a fallback for client routes, but keeps /api JSON', async () => {
    const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'taskflow-dist-'));
    fs.mkdirSync(path.join(dist, 'assets'));
    fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><title>TaskFlow</title>');
    fs.writeFileSync(path.join(dist, 'assets', 'app-abc123.js'), 'console.log(1)');
    const server = await startServer({ env: baseEnv({ NODE_ENV: 'production' }), clientDist: dist });
    try {
      const home = await server.request('/');
      assert.match(home.text, /TaskFlow/);
      assert.equal(home.headers.get('cache-control'), 'no-cache');
      const deepLink = await server.request('/calendar/week');
      assert.equal(deepLink.status, 200);
      assert.match(deepLink.text, /TaskFlow/);
      const asset = await server.request('/assets/app-abc123.js');
      assert.match(asset.headers.get('cache-control'), /immutable/);
      const api = await server.request('/api/nope');
      assert.equal(api.status, 404);
      assert.equal(api.json.error.code, 'NOT_FOUND');

      const login = await server.request('/api/auth/demo', { method: 'POST' });
      assert.match(login.headers.getSetCookie().find((l) => l.startsWith('tf_sid=')), /Secure/i);
    } finally {
      await server.close();
      fs.rmSync(dist, { recursive: true, force: true });
    }
  });
});
