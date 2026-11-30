// Google OAuth2 helpers (authorisation URL, code exchange, token-refresh persistence).
import { google } from 'googleapis';

const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.events';
export const GOOGLE_SCOPES = ['openid', 'email', 'profile', CALENDAR_SCOPE];

/** Failure of the sign-in flow; `reason` is a short, safe code shown to the user via the redirect. */
export class OAuthError extends Error {
  constructor(reason, message) {
    super(message);
    this.name = 'OAuthError';
    this.reason = reason;
  }
}

export function createOAuthClient({ clientId, clientSecret, redirectUri }) {
  return new google.auth.OAuth2(clientId, clientSecret, redirectUri);
}

export function buildAuthUrl(client, state) {
  return client.generateAuthUrl({ access_type: 'offline', prompt: 'consent', scope: GOOGLE_SCOPES, state });
}

const pickTokens = ({ access_token, refresh_token, expiry_date, scope, token_type }) => ({
  access_token, refresh_token, expiry_date, scope, token_type,
});

/** Exchanges the authorisation code and reads the profile from the verified ID token. */
export async function exchangeCode(client, code, clientId) {
  let tokens;
  let profile;
  try {
    ({ tokens } = await client.getToken(code));
    const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: clientId });
    profile = ticket.getPayload();
  } catch (err) {
    throw Object.assign(new OAuthError('token_exchange_failed', 'Google sign-in could not be completed.'), { cause: err });
  }
  if (!tokens.scope?.split(' ').includes(CALENDAR_SCOPE)) {
    throw new OAuthError('calendar_access_denied', 'Calendar access was not granted.');
  }
  // Without a refresh token the session would silently die when the access token expires (about an hour).
  if (!tokens.refresh_token) {
    throw new OAuthError('no_refresh_token', 'Google did not grant offline access.');
  }
  return {
    user: { name: profile.name ?? profile.email, email: profile.email, picture: profile.picture ?? null },
    tokens: pickTokens(tokens),
  };
}

/** googleapis refreshes access tokens transparently and emits them; keep the session (and its file) current. */
export function attachTokenPersistence(client, sessions, sessionId) {
  client.on('tokens', (fresh) => {
    const session = sessions.get(sessionId);
    if (!session) return;
    const merged = { ...session.tokens };
    for (const [key, value] of Object.entries(pickTokens(fresh))) if (value !== undefined) merged[key] = value;
    sessions.update(sessionId, { tokens: merged });
  });
}
