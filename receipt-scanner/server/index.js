import { fileURLToPath } from 'node:url';
import path from 'node:path';
import dotenv from 'dotenv';

// Load server/.env no matter which directory the process was started from.
dotenv.config({ path: path.join(path.dirname(fileURLToPath(import.meta.url)), '.env') });

const { createStore } = await import('./store.js');
const { createApp } = await import('./app.js');
const { hasApiKey, MODEL } = await import('./llm.js');

const PORT = Number(process.env.PORT) || 3015;
const store = createStore();

// Remove receipt photos that were scanned but never saved (older than 24h), now and hourly.
const sweep = () => { try { store.sweepOrphans(); } catch (e) { console.error('[sweep]', e.message); } };
sweep();
setInterval(sweep, 60 * 60 * 1000).unref();

const server = createApp(store).listen(PORT, () => {
  console.log(`\n🧾 ReceiptLens API ready on http://localhost:${PORT}`);
  console.log(
    hasApiKey()
      ? `   Mode: Claude vision (${MODEL})`
      : '   Mode: DEMO (no ANTHROPIC_API_KEY found - extraction uses sample fixtures). Add a key to server/.env for real scanning.',
  );
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\nPort ${PORT} is already in use. Stop the other process or set PORT in server/.env (and the proxy target in client/vite.config.js for dev).`);
  } else {
    console.error(err);
  }
  process.exit(1);
});
