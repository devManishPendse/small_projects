// Thin fetch wrapper. Every call throws an Error with a human-friendly message (from the server's { error }).
async function request(url, options) {
  let res;
  try {
    res = await fetch(url, options);
  } catch (e) {
    if (e?.name === 'AbortError') throw e;
    throw new Error("Can't reach the ReceiptLens server. Is it running?");
  }
  if (res.status === 204) return null;
  let body = null;
  try { body = await res.json(); } catch { /* non-JSON error page */ }
  if (!res.ok) {
    const err = new Error(body?.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.code = body?.code;
    err.errors = body?.errors;
    throw err;
  }
  return body;
}

const json = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export const toQuery = (params = {}) => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '' && v !== 'all') q.set(k, v);
  const s = q.toString();
  return s ? `?${s}` : '';
};

export const api = {
  health: () => request('/api/health'),
  samples: () => request('/api/samples'),
  scan(blob, filename, signal) {
    const form = new FormData();
    form.append('image', blob, filename);
    return request('/api/scan', { method: 'POST', body: form, signal });
  },
  listExpenses: (params) => request(`/api/expenses${toQuery(params)}`),
  summary: (params) => request(`/api/expenses/summary${toQuery(params)}`),
  createExpense: (body) => request('/api/expenses', json('POST', body)),
  updateExpense: (id, body) => request(`/api/expenses/${id}`, json('PUT', body)),
  patchExpense: (id, body) => request(`/api/expenses/${id}`, json('PATCH', body)),
  deleteExpense: (id) => request(`/api/expenses/${id}`, { method: 'DELETE' }),
  exportUrl: (format, params) => `/api/expenses/export.${format}${toQuery(params)}`,
};
