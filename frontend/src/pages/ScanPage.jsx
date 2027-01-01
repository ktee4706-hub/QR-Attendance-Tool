import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { AlertCircle, Bell, BellOff, CheckCircle2, Clock, LogOut, QrCode, RefreshCw, UserCheck } from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  getActivePushSubscription,
  isPushSupported,
  subscribeDeviceToPush,
  unsubscribeDeviceFromPush,
} from '../lib/push';

function storageKey(token) {
  return `qr_attendance_member_${token}`;
}

function loadSavedMember(token) {
  try {
    const raw = localStorage.getItem(storageKey(token));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveMember(token, member) {
  const key = storageKey(token);
  try {
    if (member) {
      localStorage.setItem(key, JSON.stringify(member));
    } else {
      localStorage.removeItem(key);
      sessionStorage.removeItem(key);
    }
  } catch {
    // ignore storage failures
  }
}

export default function ScanPage() {
  const { staticQrToken } = useParams();
  const autoScannedRef = useRef(false);

  const [loadingOrg, setLoadingOrg] = useState(true);
  const [orgInfo, setOrgInfo] = useState(null);
  const [todayDate, setTodayDate] = useState('');
  const [fatalError, setFatalError] = useState('');

  const [member, setMember] = useState(() => loadSavedMember(staticQrToken));
  const [contactInput, setContactInput] = useState('');
  const [identifying, setIdentifying] = useState(false);

  const [scanning, setScanning] = useState(false);
  const [scanOutcome, setScanOutcome] = useState(null); // { result: 'done' | 'already_scanned', message, action, record }
  const [actionError, setActionError] = useState('');

  const [pushSupported] = useState(() => isPushSupported());
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushMessage, setPushMessage] = useState('');
  const [pushError, setPushError] = useState('');

  const performScan = useCallback(
    async (memberId, action = 'check_in') => {
      setScanning(true);
      setActionError('');
      try {
        const data = await apiRequest(`/api/scan/${staticQrToken}`, {
          method: 'POST',
          body: { memberId, action },
        });
        setScanOutcome(data);
      } catch (err) {
        if (err.status === 404 || err.status === 403) {
          saveMember(staticQrToken, null);
          setMember(null);
          setScanOutcome(null);
        }
        setActionError(err.message);
      } finally {
        setScanning(false);
      }
    },
    [staticQrToken]
  );

  useEffect(() => {
    let active = true;
    setLoadingOrg(true);
    setFatalError('');

    apiRequest(`/api/scan/${staticQrToken}`)
      .then((data) => {
        if (!active) return;
        setOrgInfo(data.organization);
        setTodayDate(data.today_date);
      })
      .catch((err) => {
        if (!active) return;
        setFatalError(err.message);
      })
      .finally(() => {
        if (active) setLoadingOrg(false);
      });

    return () => {
      active = false;
    };
  }, [staticQrToken]);

  // Automatically record Check-In once an already-verified member opens the static QR code.
  // First scan -> "Done". Second/accidental scan -> "Already Scanned".
  // useRef guards against React StrictMode firing twice on a single mount in dev.
  useEffect(() => {
    if (loadingOrg || fatalError || !orgInfo || !member || !member.id) return;
    if (!orgInfo.cutoff_configured) return;
    if (autoScannedRef.current) return;

    autoScannedRef.current = true;
    performScan(member.id, 'check_in');
  }, [loadingOrg, fatalError, orgInfo, member, performScan]);

  const handleIdentify = async (e) => {
    e.preventDefault();
    setIdentifying(true);
    setActionError('');
    try {
      const data = await apiRequest(`/api/scan/${staticQrToken}/identify`, {
        method: 'POST',
        body: { contact: contactInput.trim() },
      });
      saveMember(staticQrToken, data.member);
      setMember(data.member);
      setContactInput('');
      autoScannedRef.current = true;
      if (orgInfo && orgInfo.cutoff_configured) {
        await performScan(data.member.id, 'check_in');
      }
    } catch (err) {
      setActionError(err.message);
    } finally {
      setIdentifying(false);
    }
  };

  useEffect(() => {
    let active = true;
    if (!pushSupported || !member?.id) {
      setPushEnabled(false);
      return undefined;
    }
    getActivePushSubscription()
      .then((sub) => {
        if (active) setPushEnabled(Boolean(sub));
      })
      .catch(() => {
        if (active) setPushEnabled(false);
      });
    return () => {
      active = false;
    };
  }, [pushSupported, member]);

  const handleEnableNotifications = async () => {
    if (!member?.id) return;
    setPushBusy(true);
    setPushError('');
    setPushMessage('');
    try {
      await subscribeDeviceToPush({ staticQrToken, memberId: member.id });
      setPushEnabled(true);
      setPushMessage('Notifications enabled on this device.');
    } catch (err) {
      setPushError(err.message);
    } finally {
      setPushBusy(false);
    }
  };

  const handleDisableNotifications = async () => {
    setPushBusy(true);
    setPushError('');
    setPushMessage('');
    try {
      await unsubscribeDeviceFromPush({ staticQrToken, memberId: member?.id });
      setPushEnabled(false);
      setPushMessage('Notifications disabled on this device.');
    } catch (err) {
      setPushError(err.message);
    } finally {
      setPushBusy(false);
    }
  };

  const handleSwitchMember = async () => {
    const previousMemberId = member?.id;
    // Clear only this org's saved member session (never touch Admin auth storage)
    saveMember(staticQrToken, null);
    setMember(null);
    setContactInput('');
    setScanOutcome(null);
    setActionError('');
    setScanning(false);
    setIdentifying(false);
    setPushEnabled(false);
    setPushMessage('');
    setPushError('');
    autoScannedRef.current = false;

    if (previousMemberId) {
      unsubscribeDeviceFromPush({ staticQrToken, memberId: previousMemberId }).catch(() => {});
    }
  };

  if (loadingOrg) {
    return (
      <div className="scan-shell">
        <div className="scan-card">
          <div className="spinner" style={{ margin: '0 auto 12px' }} />
          <p className="hint">Loading organization attendance...</p>
        </div>
      </div>
    );
  }

  if (fatalError) {
    return (
      <div className="scan-shell">
        <div className="scan-card">
          <div className="scan-status-icon already" style={{ background: 'var(--danger-bg)', color: 'var(--danger)', borderColor: 'var(--danger-border)' }}>
            <AlertCircle size={36} />
          </div>
          <h1 className="scan-big-title" style={{ fontSize: 22 }}>Invalid QR Code</h1>
          <p className="hint" style={{ marginTop: 8 }}>{fatalError}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="scan-shell">
      <div className="scan-card">
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 7, marginBottom: 14, color: 'var(--primary)', fontWeight: 600, fontSize: 13 }}>
          <QrCode size={16} />
          <span>{orgInfo.name}</span>
        </div>

        {!orgInfo.cutoff_configured && (
          <div className="alert alert-warning" style={{ textAlign: 'left' }}>
            <Clock size={18} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>
              The Admin has not set a Late Cutoff Time yet. Please ask your Admin to configure it in Settings before scanning.
            </span>
          </div>
        )}

        {actionError && (
          <div className="alert alert-error" style={{ textAlign: 'left' }}>
            <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{actionError}</span>
          </div>
        )}

        {!member ? (
          <>
            <h2 style={{ margin: '0 0 6px', fontSize: 20, fontWeight: 700 }}>Attendance Scan</h2>
            <p className="hint" style={{ marginBottom: 20 }}>
              Enter your registered Email Address to recognize your verified account. No OTP is required.
            </p>
            <form onSubmit={handleIdentify} style={{ textAlign: 'left' }}>
              <div className="field">
                <label htmlFor="scan-contact">Email Address</label>
                <input
                  id="scan-contact"
                  className="input"
                  type="email"
                  required
                  value={contactInput}
                  onChange={(e) => setContactInput(e.target.value)}
                />
              </div>
              <button
                type="submit"
                className="btn btn-primary btn-lg btn-block"
                disabled={identifying || !orgInfo.cutoff_configured}
              >
                {identifying ? <span className="spinner spinner-sm spinner-white" /> : <UserCheck size={18} />}
                Mark Attendance
              </button>
            </form>
            <p className="hint" style={{ marginTop: 14 }}>Date: {todayDate}</p>
          </>
        ) : scanning && !scanOutcome ? (
          <div style={{ padding: '20px 0' }}>
            <div className="spinner" style={{ margin: '0 auto 14px' }} />
            <h2 style={{ margin: '0 0 6px', fontSize: 18 }}>Recording Attendance...</h2>
            <p className="hint">{member.name}</p>
          </div>
        ) : scanOutcome ? (
          <>
            <div className={`scan-status-icon ${scanOutcome.result === 'done' ? 'done' : 'already'}`}>
              {scanOutcome.result === 'done' ? <CheckCircle2 size={42} /> : <AlertCircle size={42} />}
            </div>

            <h1 className="scan-big-title">{scanOutcome.message}</h1>
            <p className="hint">
              {scanOutcome.action === 'check_out'
                ? scanOutcome.result === 'done'
                  ? 'Check-Out recorded successfully.'
                  : 'Your Check-Out was already recorded today.'
                : scanOutcome.result === 'done'
                  ? 'Check-In recorded successfully.'
                  : 'Your first scan is already saved intact.'}
            </p>

            {scanOutcome.record && (
              <div className="scan-meta-list">
                <div className="scan-meta-row">
                  <span>Member</span>
                  <span>{scanOutcome.record.member_name}</span>
                </div>
                <div className="scan-meta-row">
                  <span>Date</span>
                  <span>{scanOutcome.record.log_date}</span>
                </div>
                <div className="scan-meta-row">
                  <span>Check-In Time</span>
                  <span>{scanOutcome.record.check_in_time || '--'}</span>
                </div>
                <div className="scan-meta-row">
                  <span>Check-Out Time</span>
                  <span>{scanOutcome.record.check_out_time || '--'}</span>
                </div>
                <div className="scan-meta-row">
                  <span>Status</span>
                  <span>
                    <span className={`badge ${scanOutcome.record.status === 'Late' ? 'badge-warning' : 'badge-success'}`}>
                      {scanOutcome.record.status}
                    </span>
                  </span>
                </div>
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <button
                type="button"
                className="btn btn-secondary btn-lg btn-block"
                disabled={scanning}
                onClick={() => performScan(member.id, 'check_out')}
              >
                {scanning ? <span className="spinner spinner-sm" /> : <LogOut size={17} />}
                Check Out
              </button>

              {pushSupported ? (
                <button
                  type="button"
                  className={pushEnabled ? 'btn btn-secondary btn-block' : 'btn btn-primary btn-block'}
                  disabled={pushBusy}
                  onClick={pushEnabled ? handleDisableNotifications : handleEnableNotifications}
                >
                  {pushBusy ? (
                    <span className={`spinner spinner-sm ${pushEnabled ? '' : 'spinner-white'}`} />
                  ) : pushEnabled ? (
                    <BellOff size={16} />
                  ) : (
                    <Bell size={16} />
                  )}
                  {pushEnabled ? 'Disable Notifications' : 'Enable Notifications'}
                </button>
              ) : (
                <p className="hint">
                  Browser push notifications are unavailable here (requires HTTPS and a supported browser).
                </p>
              )}

              {pushMessage && (
                <div className="alert alert-success" style={{ marginBottom: 0, textAlign: 'left' }}>
                  <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                  <span>{pushMessage}</span>
                </div>
              )}
              {pushError && (
                <div className="alert alert-warning" style={{ marginBottom: 0, textAlign: 'left' }}>
                  <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                  <span>{pushError}</span>
                </div>
              )}

              <button
                type="button"
                className="btn btn-secondary btn-block"
                onClick={handleSwitchMember}
              >
                <RefreshCw size={15} />
                Use a different email
              </button>
            </div>
          </>
        ) : (
          <>
            <h2 style={{ margin: '0 0 6px', fontSize: 19 }}>{member.name}</h2>
            <p className="hint" style={{ marginBottom: 18 }}>
              Recognized verified account ({member.contact_value})
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <button
                type="button"
                className="btn btn-primary btn-lg btn-block"
                disabled={scanning || !orgInfo.cutoff_configured}
                onClick={() => performScan(member.id, 'check_in')}
              >
                {scanning ? <span className="spinner spinner-sm spinner-white" /> : <CheckCircle2 size={18} />}
                Check In
              </button>

              {pushSupported && (
                <button
                  type="button"
                  className={pushEnabled ? 'btn btn-secondary btn-block' : 'btn btn-secondary btn-block'}
                  disabled={pushBusy}
                  onClick={pushEnabled ? handleDisableNotifications : handleEnableNotifications}
                >
                  {pushBusy ? (
                    <span className="spinner spinner-sm" />
                  ) : pushEnabled ? (
                    <BellOff size={16} />
                  ) : (
                    <Bell size={16} />
                  )}
                  {pushEnabled ? 'Disable Notifications' : 'Enable Notifications'}
                </button>
              )}

              {pushMessage && (
                <div className="alert alert-success" style={{ marginBottom: 0, textAlign: 'left' }}>
                  <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                  <span>{pushMessage}</span>
                </div>
              )}
              {pushError && (
                <div className="alert alert-warning" style={{ marginBottom: 0, textAlign: 'left' }}>
                  <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                  <span>{pushError}</span>
                </div>
              )}

              <button
                type="button"
                className="btn btn-secondary btn-block"
                onClick={handleSwitchMember}
              >
                <RefreshCw size={15} />
                Use a different email
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
