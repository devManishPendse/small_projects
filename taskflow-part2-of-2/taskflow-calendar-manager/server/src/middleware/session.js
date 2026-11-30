// Server-side sessions. The browser only holds a signed, opaque id (cookie `tf_sid`);
// Google tokens stay on the server. Google sessions are persisted to a JSON file
// (atomic write) so refresh tokens survive restarts; demo sessions are memory-only.
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import { mkdir, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const SESSION_COOKIE = 'tf_sid';
const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;
// Demo sessions are memory-only (each holds a seeded mock calendar), so keep them short-lived and bounded.
const DEMO_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_DEMO_SESSIONS = 1000;
const SWEEP_INTERVAL_MS = 10 * 60 * 1000;

const isPersistable = (session) => session.mode === 'google';

export class SessionStore {
  #sessions = new Map();
  #filePath;
  #now;
  #ttlMs;
  #maxDemoSessions;
  #lastSweep;
  #writeChain = Promise.resolve();
  #writeCount = 0;

  constructor({ filePath = null, now = () => new Date(), ttlMs = SESSION_TTL_MS, maxDemoSessions = MAX_DEMO_SESSIONS } = {}) {
    this.#filePath = filePath;
    this.#now = now;
    this.#ttlMs = ttlMs;
    this.#maxDemoSessions = maxDemoSessions;
    this.#lastSweep = now().getTime();
    if (filePath) {
      this.#removeStaleTempFiles();
      this.#load();
    }
  }

  get ttlMs() {
    return this.#ttlMs;
  }

  /** Number of sessions currently held in memory (including expired ones not yet swept). */
  get size() {
    return this.#sessions.size;
  }

  create(data) {
    const createdAt = this.#now().getTime();
    this.#sweepExpired(createdAt);
    const ttlMs = data.mode === 'demo' ? Math.min(this.#ttlMs, DEMO_SESSION_TTL_MS) : this.#ttlMs;
    const session = { id: randomBytes(32).toString('base64url'), createdAt, expiresAt: createdAt + ttlMs, ...data };
    this.#sessions.set(session.id, session);
    if (session.mode === 'demo') this.#evictOldestDemoSessions();
    if (isPersistable(session)) this.#persist();
    return session;
  }

  get(id) {
    const session = this.#sessions.get(id);
    if (!session) return null;
    if (session.expiresAt <= this.#now().getTime()) {
      this.destroy(id);
      return null;
    }
    return session;
  }

  update(id, patch) {
    const session = this.#sessions.get(id);
    if (!session) return null;
    Object.assign(session, patch);
    if (isPersistable(session)) this.#persist();
    return session;
  }

  destroy(id) {
    const session = this.#sessions.get(id);
    if (!session) return;
    this.#sessions.delete(id);
    if (isPersistable(session)) this.#persist();
  }

  /** Resolves once every queued write has hit the disk (used on shutdown and in tests). */
  flush() {
    return this.#writeChain;
  }

  /**
   * Abandoned sessions are never read again, so get() alone cannot evict them. Creating a session
   * is the only way the map grows, hence it is also where (at most every SWEEP_INTERVAL_MS) we sweep.
   */
  #sweepExpired(nowMs) {
    if (nowMs - this.#lastSweep < SWEEP_INTERVAL_MS) return;
    this.#lastSweep = nowMs;
    let removedPersistable = false;
    for (const [id, session] of this.#sessions) {
      if (session.expiresAt > nowMs) continue;
      this.#sessions.delete(id);
      removedPersistable ||= isPersistable(session);
    }
    if (removedPersistable) this.#persist();
  }

  /** Maps iterate in insertion order, so the first demo entries are the oldest. */
  #evictOldestDemoSessions() {
    if (this.#sessions.size <= this.#maxDemoSessions) return;
    const demoIds = [...this.#sessions].filter(([, s]) => s.mode === 'demo').map(([id]) => id);
    for (const id of demoIds.slice(0, Math.max(0, demoIds.length - this.#maxDemoSessions))) this.#sessions.delete(id);
  }

  #load() {
    let raw;
    try {
      raw = JSON.parse(fs.readFileSync(this.#filePath, 'utf8'));
    } catch (err) {
      if (err.code !== 'ENOENT') console.warn('[sessions] ignoring unreadable session file:', err.code ?? err.message);
      return;
    }
    const nowMs = this.#now().getTime();
    for (const session of Object.values(raw?.sessions ?? {})) {
      const valid = session && typeof session.id === 'string' && session.mode === 'google' && session.tokens && session.expiresAt > nowMs;
      if (valid) this.#sessions.set(session.id, session);
    }
  }

  /** Temp files left by an interrupted write hold plaintext refresh tokens; nothing else reads them. */
  #removeStaleTempFiles() {
    const dir = path.dirname(this.#filePath);
    const prefix = `${path.basename(this.#filePath)}.`;
    try {
      for (const name of fs.readdirSync(dir)) {
        if (name.startsWith(prefix) && name.endsWith('.tmp')) fs.rmSync(path.join(dir, name), { force: true });
      }
    } catch (err) {
      if (err.code !== 'ENOENT') console.warn('[sessions] could not clean stale temp files:', err.code ?? err.message);
    }
  }

  #persist() {
    if (!this.#filePath) return;
    // Snapshot synchronously so queued writes land in call order.
    const sessions = Object.fromEntries([...this.#sessions].filter(([, s]) => isPersistable(s)));
    const snapshot = JSON.stringify({ version: 1, sessions });
    const tmpPath = `${this.#filePath}.${process.pid}.${this.#writeCount++}.tmp`;
    this.#writeChain = this.#writeChain
      .then(async () => {
        await mkdir(path.dirname(this.#filePath), { recursive: true });
        await writeFile(tmpPath, snapshot, { mode: 0o600 });
        await rename(tmpPath, this.#filePath);
      })
      .catch(async (err) => {
        console.error('[sessions] could not persist sessions:', err.code ?? err.message);
        await unlink(tmpPath).catch(() => {});
      });
  }
}

const cookieOptions = (config) => ({
  httpOnly: true,
  sameSite: 'lax',
  secure: config.isProduction,
  path: '/',
});

export function setSessionCookie(res, session, config) {
  res.cookie(SESSION_COOKIE, session.id, { ...cookieOptions(config), signed: true, maxAge: session.expiresAt - session.createdAt });
}

export function clearSessionCookie(res, config) {
  res.clearCookie(SESSION_COOKIE, cookieOptions(config));
}

/** Resolves the signed cookie into req.sessionId (cookie present & untampered) and req.session (live session or null). */
export function attachSession(store) {
  return (req, res, next) => {
    const sid = req.signedCookies?.[SESSION_COOKIE];
    req.sessionId = typeof sid === 'string' ? sid : null;
    req.session = req.sessionId ? store.get(req.sessionId) : null;
    next();
  };
}
