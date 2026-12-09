import './env.js';
import { createApp } from './app.js';
import { hasApiKey, MODEL } from './llm.js';

const PORT = Number(process.env.PORT) || 3004;

const server = createApp().listen(PORT, () => {
  console.log(`\nCodeLens API ready on http://localhost:${PORT}`);
  console.log(
    hasApiKey()
      ? `   Mode: Claude (${MODEL})`
      : '   Mode: DEMO (no ANTHROPIC_API_KEY found - explanations come from the offline rule-based engine). Add a key to server/.env for Claude.',
  );
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') console.error(`\nPort ${PORT} is already in use. Stop the other process or set PORT in server/.env.\n`);
  else console.error(err);
  process.exit(1);
});
