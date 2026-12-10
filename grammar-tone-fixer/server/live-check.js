// One-command check of the REAL Claude path. Needs a key in server/.env or the environment:
//   npm run check:live
// Calls the API once per mode with a short text and validates the structured result.
// Costs a few cents at most. Not part of `npm test` (which never touches the network).
import 'dotenv/config';
import { rewrite, hasApiKey, getModel } from './llm.js';

if (!hasApiKey()) {
  console.error('No ANTHROPIC_API_KEY found. Copy server/.env.example to server/.env, add your key, and run again.');
  process.exit(2);
}

const TEXT = 'hey team, i recieved the report and its gonna take alot of time to fix, can we meet friday?';
let failed = 0;
console.log(`Model: ${getModel()}\n`);
for (const mode of ['grammar', 'formal', 'casual', 'short']) {
  try {
    const out = await rewrite({ text: TEXT, mode, intensity: 2, audience: 'colleague' });
    const ok = out.source === 'claude' && typeof out.rewritten === 'string' && out.rewritten.length > 0 && Array.isArray(out.changes);
    if (!ok) throw new Error('unexpected result shape');
    console.log(`PASS ${mode.padEnd(8)} ${out.ms} ms, ${out.changes.length} changes\n     ${out.rewritten}\n`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL ${mode}: ${err?.name} ${err?.status ?? ''} ${err?.message}`);
  }
}
process.exit(failed ? 1 : 0);
