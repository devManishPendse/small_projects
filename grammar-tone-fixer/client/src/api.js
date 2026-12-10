// Thin wrappers around the REST API. Errors carry a message that is safe to show to people.
async function request(path, options) {
  let res;
  try {
    res = await fetch(path, options);
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new Error('Cannot reach the PolishPen server. Is it running? (npm run dev)');
  }
  let body = null;
  try { body = await res.json(); } catch { /* non-JSON error page */ }
  if (!res.ok) throw new Error(body?.error || `Request failed (${res.status})`);
  return body;
}

export const getHealth = (signal) => request('/api/health', { signal });

export const rewriteText = (payload, signal) =>
  request('/api/rewrite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });
