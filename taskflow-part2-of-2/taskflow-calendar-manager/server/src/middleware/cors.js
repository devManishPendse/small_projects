const ALLOWED_HEADERS = 'Content-Type, X-Timezone, X-Requested-With';
const ALLOWED_METHODS = 'GET, POST, PATCH, DELETE, OPTIONS';

/**
 * Development convenience only: lets a client served from CLIENT_URL call the API directly.
 * The Vite proxy normally makes this unnecessary. Never mounted in production.
 */
export function devCors(config) {
  return (req, res, next) => {
    if (req.get('Origin') !== config.clientOrigin) return next();
    res.set({
      'Access-Control-Allow-Origin': config.clientOrigin,
      'Access-Control-Allow-Credentials': 'true',
      Vary: 'Origin',
    });
    if (req.method !== 'OPTIONS') return next();
    res.set({ 'Access-Control-Allow-Headers': ALLOWED_HEADERS, 'Access-Control-Allow-Methods': ALLOWED_METHODS });
    return res.sendStatus(204);
  };
}
