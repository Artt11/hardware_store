import { useCallback, useEffect, useState } from 'react';
import { authApi, guestToken, onSessionExpired, sessionHint } from '../api/index.js';
import { mapUser } from '../api/mappers.js';

// Session state. The API owns the session (HttpOnly cookies); we only mirror "who is signed in".
export function useAuth() {
  const [user, setUser] = useState(null);
  // A browser that never signed in has nothing to restore, so it is ready immediately.
  const [ready, setReady] = useState(() => !sessionHint.get());

  useEffect(() => {
    onSessionExpired(() => setUser(null));
    if (!sessionHint.get()) return () => onSessionExpired(() => {});

    let alive = true;
    authApi
      .me()
      .then((raw) => alive && setUser(mapUser(raw)))
      .catch(() => {})
      .finally(() => alive && setReady(true));
    return () => {
      alive = false;
      onSessionExpired(() => {});
    };
  }, []);

  const establish = useCallback((raw) => {
    const next = mapUser(raw);
    sessionHint.set();
    // The API merged the guest cart on login/register: the guest token is spent.
    guestToken.clear();
    setUser(next);
    return next;
  }, []);

  const login = useCallback(async (email, password) => establish(await authApi.login(email, password)), [establish]);
  const register = useCallback(async (payload) => establish(await authApi.register(payload)), [establish]);

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      /* cookies may already be gone; the local session ends either way */
    }
    sessionHint.clear();
    guestToken.clear();
    setUser(null);
  }, []);

  const verifyEmail = useCallback(async (token) => {
    const raw = await authApi.verifyEmail(token);
    setUser((current) => (current && current.id === raw.id ? mapUser(raw) : current));
    return mapUser(raw);
  }, []);

  return {
    user,
    ready,
    login,
    register,
    logout,
    forgotPassword: authApi.forgotPassword,
    resetPassword: authApi.resetPassword,
    resendVerification: authApi.resendVerification,
    verifyEmail
  };
}
