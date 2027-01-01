import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  apiRequest,
  clearStoredAuth,
  getStoredSession,
  getStoredToken,
  setStoredSession,
  setStoredToken,
} from '../lib/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const initialSession = getStoredSession();
  const [admin, setAdmin] = useState(initialSession?.admin || null);
  const [organization, setOrganization] = useState(initialSession?.organization || null);
  const [loading, setLoading] = useState(true);
  const [sessionError, setSessionError] = useState('');

  const refreshSession = useCallback(async () => {
    setSessionError('');
    try {
      const data = await apiRequest('/api/auth/me');
      setAdmin(data.admin);
      setOrganization(data.organization);
      setStoredSession({ admin: data.admin, organization: data.organization });
    } catch (err) {
      // Only clear the stored token/session on explicit auth rejection (401/403).
      // Preserve the session on transient network errors or Render cold-start timeouts.
      if (err && (err.status === 401 || err.status === 403)) {
        clearStoredAuth();
        setAdmin(null);
        setOrganization(null);
      } else {
        setSessionError(err?.message || 'Unable to reach server. Retrying soon.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshSession();
  }, [refreshSession]);

  const applyAuth = useCallback((data) => {
    if (data.token) {
      setStoredToken(data.token);
    }
    setAdmin(data.admin);
    setOrganization(data.organization);
    setStoredSession({ admin: data.admin, organization: data.organization });
    setSessionError('');
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore logout network errors
    }
    clearStoredAuth();
    setAdmin(null);
    setOrganization(null);
    setSessionError('');
  }, []);

  const updateOrganizationState = useCallback(
    (nextOrg) => {
      setOrganization(nextOrg);
      setAdmin((prevAdmin) => {
        if (prevAdmin && nextOrg) {
          setStoredSession({ admin: prevAdmin, organization: nextOrg });
        }
        return prevAdmin;
      });
    },
    []
  );

  return (
    <AuthContext.Provider
      value={{
        admin,
        organization,
        loading,
        sessionError,
        isAuthenticated: Boolean(admin),
        applyAuth,
        logout,
        refreshSession,
        updateOrganizationState,
        hasToken: Boolean(getStoredToken()),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
