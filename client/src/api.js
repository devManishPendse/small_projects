// Thin fetch wrappers around the QuizForge API. Errors carry the server's friendly message.
export class ApiError extends Error {
  constructor(message, { code, status, suggestions } = {}) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.suggestions = suggestions;
  }
}

async function request(url, options) {
  let res;
  try {
    res = await fetch(url, options);
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new ApiError('Could not reach the QuizForge server. Is it running?', { code: 'network' });
  }
  let body = null;
  try { body = await res.json(); } catch { /* non-JSON error page */ }
  if (!res.ok) {
    throw new ApiError(body?.error || `Request failed (${res.status}).`, { code: body?.code, status: res.status, suggestions: body?.suggestions });
  }
  return body;
}

export const getHealth = () => request('/api/health');
export const getTopics = () => request('/api/topics');
/** Demo mode: does the built-in bank cover this topic? Resolves { matched, topic?, message?, suggestions? } (always 200). */
export const matchTopic = (topic, { signal } = {}) => request(`/api/topics/match?q=${encodeURIComponent(topic)}`, { signal });

/** @param {{topic:string, sourceText:string, difficulty:string, count:number, seed?:number}} payload */
export const createQuiz = (payload, { signal } = {}) =>
  request('/api/quizzes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });
