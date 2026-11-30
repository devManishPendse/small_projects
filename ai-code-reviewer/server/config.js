// Central, testable configuration. Everything is read from an env-like object so tests can
// build an isolated config without touching process.env.

const int = (value, fallback) => {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};
const bool = (value, fallback = false) => {
  if (value === undefined || value === '') return fallback;
  return /^(1|true|yes|on)$/i.test(String(value).trim());
};
const str = (value, fallback = '') => {
  const s = String(value ?? '').trim();
  return s || fallback;
};

export function loadConfig(env = process.env) {
  const isTest = str(env.NODE_ENV) === 'test';
  return {
    port: int(env.PORT, 3014),

    // Claude
    anthropicApiKey: str(env.ANTHROPIC_API_KEY),
    model: str(env.CLAUDE_MODEL, 'claude-opus-5-5'),
    effort: ['low', 'medium', 'high'].includes(str(env.CLAUDE_EFFORT)) ? str(env.CLAUDE_EFFORT) : 'medium',
    refusalFallback: bool(env.CLAUDE_REFUSAL_FALLBACK, true),

    // GitHub
    githubToken: str(env.GITHUB_TOKEN),
    githubApiUrl: str(env.GITHUB_API_URL, 'https://api.github.com').replace(/\/+$/, ''),
    githubTimeoutMs: int(env.GITHUB_TIMEOUT_MS, 20000),
    githubRetries: int(env.GITHUB_RETRIES, 2), // extra attempts for GET requests that fail to connect or get 502/503/504
    prCacheTtlMs: int(env.PR_CACHE_TTL_SECONDS, 60) * 1000,

    // Webhook (disabled unless a secret is set)
    webhookSecret: str(env.GITHUB_WEBHOOK_SECRET),
    webhookAutoPost: bool(env.WEBHOOK_AUTO_POST, false),

    // Optional shared secret protecting /api/pr/* (recommended when the server is reachable by others)
    accessToken: str(env.ACCESS_TOKEN),

    // Rate limit for the AI / GitHub endpoints (per IP). 0 disables it.
    rateLimit: {
      max: isTest ? 0 : int(env.RATE_LIMIT_MAX, 60),
      windowMs: int(env.RATE_LIMIT_WINDOW_SECONDS, 60) * 1000,
    },

    // Limits
    maxFiles: int(env.MAX_FILES, 300),
    maxDiffBytes: int(env.MAX_DIFF_KB, 3000) * 1024,
    maxPastedDiffBytes: int(env.MAX_PASTED_DIFF_KB, 1500) * 1024,
    chunkChars: int(env.REVIEW_CHUNK_CHARS, 60000),
    maxReviewChars: int(env.MAX_REVIEW_CHARS, 400000),
    maxFindings: int(env.MAX_FINDINGS, 60),
    maxInlineComments: int(env.MAX_INLINE_COMMENTS, 50),
  };
}

export const hasApiKey = (config) => Boolean(config.anthropicApiKey);
