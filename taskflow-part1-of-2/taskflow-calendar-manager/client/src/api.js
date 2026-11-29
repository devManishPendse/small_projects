// The only module that talks to the network. Everything else uses the `api` object.

export class ApiError extends Error {
  constructor({ code, status, message }) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const unauthenticatedListeners = new Set();

/** Subscribe to "session expired" events; returns an unsubscribe function. */
export function onUnauthenticated(listener) {
  unauthenticatedListeners.add(listener);
  return () => unauthenticatedListeners.delete(listener);
}

async function readError(res) {
  try {
    const body = await res.json();
    if (body?.error?.code) return body.error;
  } catch {
    // Non-JSON body (e.g. proxy error page) - fall through to a generic error.
  }
  return { code: 'INTERNAL', message: `Request failed (${res.status}). Please try again.` };
}

async function request(method, path, body) {
  const headers = { 'X-Timezone': timezone, Accept: 'application/json' };
  if (method !== 'GET') headers['X-Requested-With'] = 'taskflow';
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers,
      credentials: 'same-origin',
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError({ code: 'NETWORK', status: 0, message: 'Cannot reach the TaskFlow server. Check your connection and try again.' });
  }

  if (res.ok) return res.status === 204 ? null : res.json();

  const { code, message } = await readError(res);
  const error = new ApiError({ code, status: res.status, message });
  if (res.status === 401 && code === 'UNAUTHENTICATED') {
    unauthenticatedListeners.forEach((listener) => listener(error));
  }
  throw error;
}

export const api = {
  googleLoginUrl: '/api/auth/google',
  status: () => request('GET', '/auth/status'),
  demoLogin: () => request('POST', '/auth/demo'),
  logout: () => request('POST', '/auth/logout'),
  listTasks: () => request('GET', '/tasks'),
  createTask: (input) => request('POST', '/tasks', input),
  updateTask: (id, patch) => request('PATCH', `/tasks/${encodeURIComponent(id)}`, patch),
  deleteTask: (id) => request('DELETE', `/tasks/${encodeURIComponent(id)}`),
  chat: (message, history) => request('POST', '/chat', { message, history }),
};
