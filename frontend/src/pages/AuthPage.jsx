import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { QrCode, AlertCircle } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';

export default function AuthPage() {
  const navigate = useNavigate();
  const { applyAuth } = useAuth();
  const googleBtnRef = useRef(null);

  const [mode, setMode] = useState('signup');
  const [name, setName] = useState('');
  const [organizationName, setOrganizationName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [googleClientId, setGoogleClientId] = useState(null);

  useEffect(() => {
    let active = true;
    apiRequest('/api/auth/config')
      .then((data) => {
        if (active && data.googleClientId) {
          setGoogleClientId(data.googleClientId);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!googleClientId || !googleBtnRef.current) return;

    const initGoogleButton = () => {
      if (!window.google || !window.google.accounts || !googleBtnRef.current) return;
      window.google.accounts.id.initialize({
        client_id: googleClientId,
        callback: async (response) => {
          setError('');
          setSubmitting(true);
          try {
            const data = await apiRequest('/api/auth/google', {
              method: 'POST',
              body: {
                credential: response.credential,
                organizationName: organizationName.trim() || undefined,
                phone: phone.trim() || undefined,
              },
            });
            applyAuth(data);
            navigate('/dashboard', { replace: true });
          } catch (err) {
            setError(err.message);
          } finally {
            setSubmitting(false);
          }
        },
      });
      googleBtnRef.current.innerHTML = '';
      window.google.accounts.id.renderButton(googleBtnRef.current, {
        theme: 'outline',
        size: 'large',
        width: 360,
        text: 'continue_with',
      });
    };

    if (window.google && window.google.accounts) {
      initGoogleButton();
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = initGoogleButton;
    document.head.appendChild(script);
  }, [googleClientId, applyAuth, navigate, organizationName, phone]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      if (mode === 'signup') {
        const data = await apiRequest('/api/auth/signup', {
          method: 'POST',
          body: {
            name: name.trim(),
            email: email.trim(),
            phone: phone.trim(),
            password,
            organizationName: organizationName.trim(),
          },
        });
        applyAuth(data);
      } else {
        const data = await apiRequest('/api/auth/signin', {
          method: 'POST',
          body: {
            email: email.trim(),
            password,
          },
        });
        applyAuth(data);
      }
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <div className="auth-brand">
          <div className="auth-brand-icon">
            <QrCode size={24} />
          </div>
          <div>
            <h1>QR Attendance Admin</h1>
            <p>Schools, Offices &amp; Organizations</p>
          </div>
        </div>

        <div className="segmented" role="tablist">
          <button
            type="button"
            className={mode === 'signup' ? 'active' : ''}
            onClick={() => {
              setMode('signup');
              setError('');
            }}
          >
            Create Account
          </button>
          <button
            type="button"
            className={mode === 'signin' ? 'active' : ''}
            onClick={() => {
              setMode('signin');
              setError('');
            }}
          >
            Sign In
          </button>
        </div>

        {error && (
          <div className="alert alert-error" role="alert">
            <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit}>
          {mode === 'signup' && (
            <>
              <div className="field">
                <label htmlFor="auth-name">Admin Name *</label>
                <input
                  id="auth-name"
                  className="input"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  autoComplete="name"
                />
              </div>

              <div className="field">
                <label htmlFor="auth-org">School / Office Name</label>
                <input
                  id="auth-org"
                  className="input"
                  type="text"
                  value={organizationName}
                  onChange={(e) => setOrganizationName(e.target.value)}
                />
              </div>
            </>
          )}

          <div className="field">
            <label htmlFor="auth-email">Email ID *</label>
            <input
              id="auth-email"
              className="input"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
            />
          </div>

          {mode === 'signup' && (
            <div className="field">
              <label htmlFor="auth-phone">Phone Number *</label>
              <input
                id="auth-phone"
                className="input"
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                autoComplete="tel"
              />
            </div>
          )}

          <div className="field">
            <label htmlFor="auth-password">Password *</label>
            <input
              id="auth-password"
              className="input"
              type="password"
              required
              minLength={mode === 'signup' ? 6 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            />
          </div>

          <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={submitting}>
            {submitting ? <span className="spinner spinner-sm spinner-white" /> : null}
            {mode === 'signup' ? 'Create Organization Workspace' : 'Sign In'}
          </button>
        </form>

        {googleClientId && (
          <>
            <div className="divider">or</div>
            <div style={{ display: 'flex', justifyContent: 'center' }} ref={googleBtnRef} />
          </>
        )}
      </div>
    </div>
  );
}
