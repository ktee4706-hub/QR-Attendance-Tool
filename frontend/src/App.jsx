import React from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import AuthPage from './pages/AuthPage';
import DashboardPage from './pages/DashboardPage';
import ScanPage from './pages/ScanPage';

function LoadingScreen() {
  return (
    <div className="full-center">
      <div className="spinner" />
    </div>
  );
}

function ProtectedRoute({ children }) {
  const { isAuthenticated, loading } = useAuth();

  if (loading && !isAuthenticated) {
    return <LoadingScreen />;
  }

  if (!isAuthenticated) {
    return <Navigate to="/auth" replace />;
  }

  return children;
}

function PublicAuthRoute() {
  const { isAuthenticated, loading } = useAuth();

  if (loading && !isAuthenticated) {
    return <LoadingScreen />;
  }

  if (isAuthenticated) {
    return <Navigate to="/dashboard" replace />;
  }

  return <AuthPage />;
}

export default function App() {
  const { isAuthenticated, loading } = useAuth();

  return (
    <Routes>
      <Route path="/scan/:staticQrToken" element={<ScanPage />} />
      <Route path="/auth" element={<PublicAuthRoute />} />
      <Route path="/login" element={<PublicAuthRoute />} />
      <Route
        path="/dashboard"
        element={
          <ProtectedRoute>
            <DashboardPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/"
        element={
          loading && !isAuthenticated ? (
            <LoadingScreen />
          ) : (
            <Navigate to={isAuthenticated ? '/dashboard' : '/auth'} replace />
          )
        }
      />
      <Route
        path="*"
        element={
          loading && !isAuthenticated ? (
            <LoadingScreen />
          ) : (
            <Navigate to={isAuthenticated ? '/dashboard' : '/auth'} replace />
          )
        }
      />
    </Routes>
  );
}
