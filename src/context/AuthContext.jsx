import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, isDiscordActivityClient, setAuthToken, clearAuthToken } from '../api.js';
import {
  describeDiscordActivityError,
  resetDiscordActivityAuth,
  signInWithDiscordActivity,
  tryExistingActivitySession,
} from '../discordActivity.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activityError, setActivityError] = useState('');
  const [activityBusy, setActivityBusy] = useState(false);
  const activityActive = useMemo(() => isDiscordActivityClient(), []);

  const refresh = useCallback(async () => {
    try {
      const data = await api('/auth/me');
      setUser(data.user || null);
      return data.user || null;
    } catch {
      setUser(null);
      return null;
    }
  }, []);

  useEffect(() => {
    let active = true;
    if (activityActive) document.documentElement.classList.add('discord-activity');

    (async () => {
      if (activityActive) {
        // Activité Discord : on réutilise la session de l'onglet ou on se connecte
        // automatiquement avec le compte Discord de l'utilisateur.
        try {
          const existing = await tryExistingActivitySession();
          if (existing) {
            if (active) { setUser(existing); setActivityError(''); }
          } else {
            const activityUser = await signInWithDiscordActivity();
            if (active) { setUser(activityUser); setActivityError(''); }
          }
        } catch (err) {
          if (active) {
            setUser(null);
            setActivityError(describeDiscordActivityError(err));
          }
        } finally {
          if (active) setLoading(false);
        }
        return;
      }

      try {
        const data = await api('/auth/me');
        if (active) setUser(data.user || null);
      } catch {
        if (active) setUser(null);
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
      if (activityActive) document.documentElement.classList.remove('discord-activity');
    };
  }, [activityActive]);

  const login = useCallback(async (identifier, password) => {
    const data = await api('/auth/login', { method: 'POST', body: { identifier, password } });
    if (data.sessionToken) setAuthToken(data.sessionToken);
    setActivityError('');
    setUser(data.user);
    return data.user;
  }, []);

  const register = useCallback(async (payload) => {
    const data = await api('/auth/register', { method: 'POST', body: payload });
    if (data.sessionToken) setAuthToken(data.sessionToken);
    setActivityError('');
    setUser(data.user);
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api('/auth/logout', { method: 'POST' });
    } catch {
      /* on efface quand même la session locale */
    }
    if (activityActive) resetDiscordActivityAuth();
    else clearAuthToken();
    setUser(null);
  }, [activityActive]);

  // Bouton « Connexion Discord » de la page de connexion dans l'activité : relance le SDK.
  const activityLogin = useCallback(async () => {
    if (!activityActive) return null;
    setActivityBusy(true);
    setActivityError('');
    try {
      resetDiscordActivityAuth();
      const activityUser = await signInWithDiscordActivity();
      setUser(activityUser);
      return activityUser;
    } catch (err) {
      setUser(null);
      setActivityError(describeDiscordActivityError(err));
      return null;
    } finally {
      setActivityBusy(false);
    }
  }, [activityActive]);

  const value = useMemo(
    () => ({
      user,
      loading,
      setUser,
      refresh,
      login,
      register,
      logout,
      activityActive,
      activityError,
      activityBusy,
      activityLogin,
    }),
    [user, loading, refresh, login, register, logout, activityActive, activityError, activityBusy, activityLogin]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth doit être utilisé dans AuthProvider');
  return ctx;
}
