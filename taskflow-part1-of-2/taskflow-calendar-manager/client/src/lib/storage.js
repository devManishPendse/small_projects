// Browser storage can throw (private mode, blocked site data), so every access is guarded.
function guard(storage, fn, fallback) {
  try {
    return fn(storage());
  } catch {
    return fallback;
  }
}

export const local = {
  get: (key) => guard(() => window.localStorage, (s) => s.getItem(key), null),
  set: (key, value) => guard(() => window.localStorage, (s) => s.setItem(key, value), undefined),
};

export const session = {
  get: (key) => guard(() => window.sessionStorage, (s) => s.getItem(key), null),
  set: (key, value) => guard(() => window.sessionStorage, (s) => s.setItem(key, value), undefined),
  remove: (key) => guard(() => window.sessionStorage, (s) => s.removeItem(key), undefined),
};
