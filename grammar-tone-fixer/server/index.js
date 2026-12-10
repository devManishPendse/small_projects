import 'dotenv/config';
import { createApp } from './app.js';
import { hasApiKey, getModel } from './llm.js';

const PORT = Number(process.env.PORT) || 3002;

const server = createApp().listen(PORT, () => {
  console.log(`\nPolishPen API ready on http://localhost:${PORT}`);
  console.log(
    hasApiKey()
      ? `   Mode: Claude (${getModel()})`
      : '   Mode: DEMO (no ANTHROPIC_API_KEY found - using the built-in rule engine). Add a key to server/.env for Claude rewrites.',
  );
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\nPort ${PORT} is already in use. Stop the other process or set PORT=<other> in server/.env.`);
    process.exit(1);
  }
  throw err;
});
