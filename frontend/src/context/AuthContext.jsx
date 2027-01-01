import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiRequest, getStoredToken, setStoredToken } from '../lib/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [admin, setAdmin] = useState(null);
  const [organization, setOrganization] = useState(null);
  const [loading, setLoading] = useState(true);

  const refreshSession = useCallback(async () => {
    try {
      const data = await apiRequest('/api/auth/me');
      setAdmin(data.admin);
      setOrganization(data.organization);
    } catch {
      setAdmin(null);
      setOrganization(null);
      setStoredToken('');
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
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore logout network errors
    }
    setStoredToken('');
    setAdmin(null);
    setOrganization(null);
  }, []);

  const updateOrganizationState = useCallback((nextOrg) => {
    setOrganization(nextOrg);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        admin,
        organization,
        loading,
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
