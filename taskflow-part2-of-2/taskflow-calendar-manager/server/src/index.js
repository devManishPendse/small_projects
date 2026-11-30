import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { buildConfig, loadEnvFile } from './config.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;
const CLIENT_DIST = fileURLToPath(new URL('../../client/dist', import.meta.url));

loadEnvFile();

let config;
try {
  config = buildConfig(process.env);
} catch (err) {
  console.error(`Configuration error: ${err.message}`);
  process.exit(1);
}

// Serve the built UI whenever it exists, so `npm start` works without NODE_ENV. During development the
// Vite dev server (port 5173) is used instead and a stale build here is simply never opened.
const serveClient = fs.existsSync(path.join(CLIENT_DIST, 'index.html'));
if (config.isProduction && !serveClient) {
  console.warn(`[server] ${CLIENT_DIST} not found; run "npm run build" to serve the UI. Only the API is available.`);
}

const app = createApp({ env: process.env, clientDist: serveClient ? CLIENT_DIST : null });

const server = app.listen(config.port, () => {
  const { port } = server.address();
  console.log(`TaskFlow API listening on http://localhost:${port}`);
  if (config.mode === 'demo') {
    console.log('[server] Local calendar mode: GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET not set, using an offline calendar with a year of sample data' + (config.localCalendarFile ? ` (saved in ${config.localCalendarFile})` : ' (memory only)') + '.');
  }
  console.log(`[server] chat provider: ${config.chat === 'claude' ? 'Claude' : 'rules (set ANTHROPIC_API_KEY for Claude)'}`);
});

server.on('error', (err) => {
  console.error(err.code === 'EADDRINUSE' ? `Port ${config.port} is already in use.` : `Server error: ${err.message}`);
  process.exit(1);
});

function shutdown(signal) {
  console.log(`[server] ${signal} received, shutting down...`);
  setTimeout(() => process.exit(1), SHUTDOWN_TIMEOUT_MS).unref();
  server.close(async () => {
    await app.locals.sessions.flush();
    process.exit(0);
  });
  server.closeIdleConnections();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
