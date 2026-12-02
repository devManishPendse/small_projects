import 'dotenv/config';
import { createApp } from './app.js';
import { hasApiKey, getModel, getEffort } from './llm.js';

const PORT = Number(process.env.PORT) || 3006;

const server = createApp().listen(PORT, () => {
  console.log(`\nQuizForge API ready on http://localhost:${PORT}`);
  console.log(
    hasApiKey()
      ? `   Mode: Claude (${getModel()}, effort=${getEffort()})`
      : '   Mode: DEMO (no ANTHROPIC_API_KEY found - built-in question bank + cloze engine). Add a key to server/.env for any topic.',
  );
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\nPort ${PORT} is already in use. Stop the other process or set PORT in server/.env.`);
  } else {
    console.error(err);
  }
  process.exit(1);
});
