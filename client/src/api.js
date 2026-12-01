// Thin client for the DocTalk API: REST helpers, upload with progress, and the SSE reader for /ask.

export class ApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function request(path, options) {
  let res;
  try {
    res = await fetch(path, options);
  } catch {
    throw new ApiError('Cannot reach the DocTalk server. Is it running?', 0, 'network');
  }
  if (res.status === 204) return null;
  let body = null;
  try { body = await res.json(); } catch { /* non-JSON error page */ }
  if (!res.ok) throw new ApiError(body?.error || `Request failed (${res.status})`, res.status, body?.code);
  return body;
}

export const getHealth = () => request('/api/health');
export const listDocuments = () => request('/api/documents');
export const getDocument = (id) => request(`/api/documents/${id}`);
export const getSuggestions = (id) => request(`/api/documents/${id}/suggestions`);
export const deleteDocument = (id) => request(`/api/documents/${id}`, { method: 'DELETE' });
export const loadSample = () => request('/api/documents/sample', { method: 'POST' });
export const fileUrl = (id) => `/api/documents/${id}/file`;

/** Uploads a PDF with progress callbacks. `onProgress(fraction)` fires while bytes are sent; `onProcessing()` once they are. */
export function uploadDocument(file, { onProgress, onProcessing } = {}) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/documents');
    xhr.responseType = 'json';
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.upload.onload = () => onProcessing?.();
    xhr.onerror = () => reject(new ApiError('Upload failed - cannot reach the DocTalk server.', 0, 'network'));
    xhr.onload = () => {
      const body = xhr.response;
      if (xhr.status >= 200 && xhr.status < 300) resolve(body);
      else reject(new ApiError(body?.error || `Upload failed (${xhr.status})`, xhr.status, body?.code));
    };
    const form = new FormData();
    form.append('file', file, file.name);
    xhr.send(form);
  });
}

/**
 * POSTs a question and reads the Server-Sent Events stream.
 * Handlers: onSources, onToken, onCitation, onDone, onError.  Resolves when the stream ends.
 */
export async function askStream(id, { question, history }, handlers, signal) {
  let res;
  try {
    res = await fetch(`/api/documents/${id}/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question, history }),
      signal,
    });
  } catch (err) {
    if (err.name === 'AbortError') return;
    throw new ApiError('Cannot reach the DocTalk server. Is it running?', 0, 'network');
  }
  if (!res.ok) {
    let body = null;
    try { body = await res.json(); } catch { /* ignore */ }
    throw new ApiError(body?.error || `Request failed (${res.status})`, res.status);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const dispatch = (frame) => {
    const event = /^event: (.*)$/m.exec(frame)?.[1];
    const raw = /^data: (.*)$/m.exec(frame)?.[1];
    if (!event || raw === undefined) return;
    const data = JSON.parse(raw);
    ({ sources: handlers.onSources, token: handlers.onToken, citation: handlers.onCitation, done: handlers.onDone, error: handlers.onError })[event]?.(data);
  };
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let i;
      while ((i = buffer.indexOf('\n\n')) !== -1) {
        dispatch(buffer.slice(0, i));
        buffer = buffer.slice(i + 2);
      }
    }
  } catch (err) {
    if (err.name !== 'AbortError') throw new ApiError('The connection was interrupted.', 0, 'network');
  }
}
