import './env.js';
import { createStore } from './store.js';
import { createApp } from './app.js';
import { hasApiKey, getModel } from './llm.js';

const PORT = Number(process.env.PORT) || 3007;

const store = createStore();
const server = createApp(store).listen(PORT, () => {
  console.log(`\nDocTalk API ready on http://localhost:${PORT}`);
  console.log(
    hasApiKey()
      ? `   Mode: Claude (${getModel()}) with citations`
      : '   Mode: DEMO (no ANTHROPIC_API_KEY found - answers are extracted from your document). Add a key to server/.env for written answers.',
  );
  console.log(`   Documents stored in: ${store.root}`);
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\nPort ${PORT} is already in use. Stop the other process or set PORT in server/.env.\n`);
  } else {
    console.error(err);
  }
  process.exit(1);
});
