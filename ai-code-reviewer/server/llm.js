// Thin wrapper around the official Anthropic SDK: one place that knows how to call Claude for
// JSON output, with abort support, refusal handling and friendly error messages.
import Anthropic from '@anthropic-ai/sdk';
import { HttpError } from './github.js';

export class ReviewError extends HttpError {
  constructor(message, code = 'review_failed', status = 502) {
    super(status, message, code);
  }
}

/**
 * Returns an async `call(params, signal)` that streams a Messages request and resolves with the
 * final message. Streaming avoids HTTP timeouts on long reviews; we only need the final message.
 *
 * Refusal fallback: when enabled, the request opts into the server-side `fallbacks: "default"`
 * beta so a safety-classifier decline (security-flavoured diffs can trigger it) is re-run on
 * another model instead of failing. If the API answers the beta attempt with a 400, we disable it once and retry plainly.
 */
export function createClaudeCaller(config, injectedClient) {
  const client = injectedClient ?? new Anthropic({ apiKey: config.anthropicApiKey });
  let useFallback = Boolean(config.refusalFallback);

  const run = (params, signal, withFallback) => {
    const stream = withFallback
      ? client.beta.messages.stream({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }, { signal })
      : client.messages.stream(params, { signal });
    return stream.finalMessage();
  };

  return async function call(params, signal) {
    if (useFallback && client.beta?.messages?.stream) {
      try {
        return await run(params, signal, true);
      } catch (err) {
        if (err instanceof Anthropic.BadRequestError) {
          // A 400 on the opt-in beta attempt most likely means this deployment/account/model does not accept
          // it. Switch it off and retry plainly: if the request itself was the problem, the plain attempt
          // fails with the same 400 and that real error reaches the caller. (A 400 is never billed.)
          useFallback = false;
        } else {
          throw err;
        }
      }
    }
    return run(params, signal, false);
  };
}

/** Extracts and parses the JSON text of a structured-output response. */
export function parseJsonMessage(message) {
  if (message.stop_reason === 'refusal') {
    throw new ReviewError('Claude declined to review this change (its safety filters were triggered). Try a smaller PR or run in demo mode.', 'refusal');
  }
  // After a server-side refusal fallback the content holds a `fallback` marker; anything before
  // it came from the model that declined (possibly a partial answer), so only read what follows.
  const blocks = message.content ?? [];
  const lastFallback = blocks.map((b) => b.type).lastIndexOf('fallback');
  const text = blocks
    .slice(lastFallback + 1)
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('')
    .trim();
  if (!text) throw new ReviewError('Claude returned an empty response. Please try again.', 'empty_response');
  const cleaned = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    return JSON.parse(cleaned);
  } catch {
    const hint = message.stop_reason === 'max_tokens' ? ' The answer was cut off - the PR may be too large for one pass.' : '';
    throw new ReviewError(`Claude returned malformed JSON.${hint} Please try again.`, 'bad_json');
  }
}

/** Turns SDK / network errors into a message that is safe to show in the UI. Never includes keys. */
export function friendlyError(err) {
  if (err instanceof ReviewError || err instanceof HttpError) return err.message;
  if (err instanceof Anthropic.AuthenticationError) return 'The Anthropic API key was rejected. Check ANTHROPIC_API_KEY in server/.env.';
  if (err instanceof Anthropic.PermissionDeniedError) return 'The Anthropic API key does not have access to this model. Check CLAUDE_MODEL.';
  if (err instanceof Anthropic.NotFoundError) return 'The configured Claude model was not found. Check CLAUDE_MODEL in server/.env.';
  if (err instanceof Anthropic.RateLimitError) return 'Claude is rate limiting requests right now. Wait a moment and try again.';
  if (err instanceof Anthropic.BadRequestError) return `Claude rejected the request: ${String(err.message).slice(0, 200)}`;
  if (err instanceof Anthropic.APIConnectionError) return 'Cannot reach the Claude API. Check your internet connection and try again.';
  if (err instanceof Anthropic.APIError) return `Claude API error (${err.status ?? '?'}). Please try again.`;
  return 'Something went wrong while reviewing. Please try again.';
}
