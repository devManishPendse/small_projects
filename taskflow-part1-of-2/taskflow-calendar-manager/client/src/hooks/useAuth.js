import { useCallback, useEffect, useState } from 'react';
import { api, onUnauthenticated } from '../api.js';

/** Loads /auth/status and exposes login/logout. `status.authenticated` drives the login screen. */
export function useAuth() {
  const [status, setStatus] = useState(null);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setStatus(await api.status());
    } catch (err) {
      setError(err);
    }
  }, []);

  useEffect(() => {
    load();
    return onUnauthenticated(() =>
      setStatus((current) => (current ? { ...current, authenticated: false, user: null } : current)),
    );
  }, [load]);

  const demoLogin = useCallback(async () => {
    await api.demoLogin();
    await load();
  }, [load]);

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } finally {
      setStatus((current) => (current ? { ...current, authenticated: false, user: null } : current));
    }
  }, []);

  return { status, error, retry: load, demoLogin, logout };
}
