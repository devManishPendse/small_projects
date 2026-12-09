// Thin fetch wrapper for the CodeLens API (proxied to the Node server in dev).
async function request(path, options) {
  let res;
  try {
    res = await fetch(path, options);
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw Object.assign(new Error('Cannot reach the CodeLens server. Is it running on port 3004?'), { network: true });
  }
  let body = null;
  try { body = await res.json(); } catch { /* non-JSON error body */ }
  if (!res.ok) throw Object.assign(new Error(body?.error || `Request failed (${res.status})`), { status: res.status });
  return body;
}

const json = (body, signal) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });

export const getHealth = () => request('/api/health');
export const getLanguages = () => request('/api/languages');
export const getSamples = () => request('/api/samples');
export const detectLanguage = (code, signal) => request('/api/detect', json({ code }, signal));
export const explainCode = (payload, signal) => request('/api/explain', json(payload, signal));
