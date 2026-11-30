// Environment parsing. `buildConfig(env)` is pure (tests pass their own env);
// `loadEnvFile()` is the only place that touches server/.env.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const SERVER_ROOT = fileURLToPath(new URL('..', import.meta.url));
const DEFAULT_SESSION_FILE = path.join(SERVER_ROOT, 'data', 'sessions.json');
export const DEFAULT_LOCAL_CALENDAR_FILE = path.join(SERVER_ROOT, 'data', 'local-calendar.json');
const DEV_SESSION_SECRET = 'taskflow-insecure-dev-secret';

export function loadEnvFile() {
  dotenv.config({ path: path.join(SERVER_ROOT, '.env'), quiet: true });
}

const text = (value) => (typeof value === 'string' ? value.trim() : '');
const flag = (value) => ['1', 'true', 'yes', 'on'].includes(text(value).toLowerCase());

function parsePort(value) {
  if (!text(value)) return 4000;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`PORT must be an integer between 0 and 65535 (got "${value}").`);
  return port;
}

function parseUrl(value, name) {
  try {
    return new URL(value);
  } catch {
    throw new Error(`${name} must be an absolute URL (got "${value}").`);
  }
}

function parseSessionSecret(value, isProduction) {
  const secret = text(value);
  if (isProduction && (secret.length < 16 || secret === 'change-me')) {
    throw new Error('SESSION_SECRET must be set to a random string of at least 16 characters in production.');
  }
  return secret || DEV_SESSION_SECRET;
}

function parseTrustProxy(value) {
  const raw = text(value);
  if (!raw) return false;
  const hops = Number(raw);
  return Number.isInteger(hops) && hops >= 0 ? hops : raw;
}

export function buildConfig(env) {
  const isProduction = text(env.NODE_ENV) === 'production';
  const port = parsePort(env.PORT);
  const clientUrl = parseUrl(text(env.CLIENT_URL) || 'http://localhost:5173', 'CLIENT_URL');
  const clientId = text(env.GOOGLE_CLIENT_ID);
  const clientSecret = text(env.GOOGLE_CLIENT_SECRET);
  const mode = clientId && clientSecret ? 'google' : 'demo';

  return Object.freeze({
    isProduction,
    port,
    clientUrl: clientUrl.href,
    clientOrigin: clientUrl.origin,
    mode,
    allowDemo: mode === 'demo' || flag(env.ALLOW_DEMO),
    google: Object.freeze({
      clientId,
      clientSecret,
      redirectUri: text(env.GOOGLE_REDIRECT_URI) || `http://localhost:${port}/api/auth/google/callback`,
    }),
    sessionSecret: parseSessionSecret(env.SESSION_SECRET, isProduction),
    // SESSION_FILE set but empty => keep sessions in memory only.
    sessionFile: env.SESSION_FILE === undefined ? DEFAULT_SESSION_FILE : text(env.SESSION_FILE) || null,
    // LOCAL_CALENDAR_FILE set but empty => the local calendar is not saved (fresh sample data per login).
    localCalendarFile: env.LOCAL_CALENDAR_FILE === undefined ? DEFAULT_LOCAL_CALENDAR_FILE : text(env.LOCAL_CALENDAR_FILE) || null,
    chat: text(env.ANTHROPIC_API_KEY) ? 'claude' : 'rules',
    defaultTimezone: text(env.DEFAULT_TIMEZONE) || undefined,
    trustProxy: parseTrustProxy(env.TRUST_PROXY),
  });
}
