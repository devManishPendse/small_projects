import 'dotenv/config';
import { loadConfig, hasApiKey } from './config.js';
import { createApp } from './app.js';

const config = loadConfig();
const app = createApp({ config });

app.listen(config.port, () => {
  console.log(`\nPRPilot API ready on http://localhost:${config.port}`);
  console.log(
    hasApiKey(config)
      ? `  Review engine : Claude (${config.model}, effort ${config.effort})`
      : '  Review engine : DEMO (no ANTHROPIC_API_KEY found - offline heuristic reviewer). Add a key to server/.env for Claude reviews.',
  );
  console.log(
    config.githubToken
      ? '  GitHub        : token configured (private repos + posting enabled)'
      : '  GitHub        : no GITHUB_TOKEN - public repos only (60 req/h), posting disabled.',
  );
  if (config.webhookSecret) console.log('  Webhook       : POST /api/webhook enabled');
  if (config.accessToken) console.log('  Access        : /api/pr/* requires the ACCESS_TOKEN bearer token');
});
