import os from 'node:os';

// Tests always run in demo mode unless a test explicitly opts in to a fake live client.
delete process.env.ANTHROPIC_API_KEY;
delete process.env.ANTHROPIC_AUTH_TOKEN;
process.env.RATE_LIMIT_ENABLED = 'false';

export async function startServer(options = {}) {
  const { createApp } = await import('./app.js');
  const app = createApp({ rateLimit: false, ...options });
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  return { server, base, close: () => new Promise((r) => server.close(r)), tmp: os.tmpdir() };
}

export const post = (base, path, body, init = {}) => fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body), ...init });
