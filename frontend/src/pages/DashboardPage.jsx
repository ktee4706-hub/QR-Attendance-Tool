import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileText,
  LogOut,
  QrCode,
  RefreshCw,
  Users,
} from 'lucide-react';
import { apiRequest, apiUrl, getStoredToken } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import MembersTab from '../components/MembersTab';
import SettingsQrTab from '../components/SettingsQrTab';
import ReportsTab from '../components/ReportsTab';

function getLocalTodayStr() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function DashboardPage() {
  const { admin, organization, logout, updateOrganizationState } = useAuth();

  const [tab, setTab] = useState('attendance'); // attendance | members | settings | reports
  const [orgStats, setOrgStats] = useState({
    member_count: 0,
    verified_count: 0,
    today_present: 0,
    today_late: 0,
    today_date: getLocalTodayStr(),
  });
  const [members, setMembers] = useState([]);
  const [selectedDate, setSelectedDate] = useState(getLocalTodayStr());
  const [attendance, setAttendance] = useState({
    date: getLocalTodayStr(),
    summary: { total_members: 0, on_time: 0, late: 0, absent: 0 },
    logs: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [streamConnected, setStreamConnected] = useState(false);
  const [toasts, setToasts] = useState([]);

  const pushToast = useCallback((toast) => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [{ id, ...toast }, ...prev.slice(0, 3)]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 6000);
  }, []);

  const fetchOrg = useCallback(async () => {
    const data = await apiRequest('/api/organization');
    updateOrganizationState(data.organization);
    setOrgStats(data.stats);
  }, [updateOrganizationState]);

  const fetchMembers = useCallback(async () => {
    const data = await apiRequest('/api/members');
    setMembers(data.members);
  }, []);

  const fetchAttendance = useCallback(async (dateValue) => {
    const data = await apiRequest(`/api/scan/logs/daily?date=${encodeURIComponent(dateValue)}`);
    setAttendance(data);
  }, []);

  const loadAll = useCallback(async () => {
    setError('');
    try {
      await Promise.all([fetchOrg(), fetchMembers(), fetchAttendance(selectedDate)]);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [fetchOrg, fetchMembers, fetchAttendance, selectedDate]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Real-time Server-Sent Events subscription for instant scan & Late alerts
  useEffect(() => {
    const token = getStoredToken();
    const url = token
      ? apiUrl(`/api/organization/stream?token=${encodeURIComponent(token)}`)
      : apiUrl('/api/organization/stream');

    const source = new EventSource(url, { withCredentials: true });

    source.addEventListener('connected', () => {
      setStreamConnected(true);
    });

    source.addEventListener('attendance_updated', (event) => {
      try {
        const payload = JSON.parse(event.data);
        const rec = payload.record;
        if (rec) {
          if (payload.action === 'check_in') {
            pushToast({
              kind: rec.status === 'Late' ? 'late' : 'success',
              title: rec.status === 'Late' ? `Late Arrival: ${rec.member_name}` : `Checked In: ${rec.member_name}`,
              body: `Arrived at ${rec.check_in_time} (${rec.status})`,
            });
          } else {
            pushToast({
              kind: 'success',
              title: `Checked Out: ${rec.member_name}`,
              body: `Departed at ${rec.check_out_time}`,
            });
          }
        }
      } catch {
        // ignore parse errors
      }
      fetchOrg().catch(() => {});
      fetchAttendance(selectedDate).catch(() => {});
    });

    source.addEventListener('member_verified', (event) => {
      try {
        const payload = JSON.parse(event.data);
        if (payload.member) {
          pushToast({
            kind: 'success',
            title: `Member Verified`,
            body: `${payload.member.name} is now verified and can scan the QR code.`,
          });
        }
      } catch {
        // ignore
      }
      fetchMembers().catch(() => {});
      fetchOrg().catch(() => {});
      fetchAttendance(selectedDate).catch(() => {});
    });

    source.addEventListener('member_updated', () => {
      fetchMembers().catch(() => {});
      fetchOrg().catch(() => {});
      fetchAttendance(selectedDate).catch(() => {});
    });

    source.addEventListener('member_deleted', () => {
      fetchMembers().catch(() => {});
      fetchOrg().catch(() => {});
      fetchAttendance(selectedDate).catch(() => {});
    });

    source.onerror = () => {
      setStreamConnected(false);
    };

    return () => {
      source.close();
      setStreamConnected(false);
    };
  }, [fetchOrg, fetchMembers, fetchAttendance, selectedDate, pushToast]);

  const handleDateChange = async (nextDate) => {
    setSelectedDate(nextDate);
    try {
      await fetchAttendance(nextDate);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleMembersChanged = async () => {
    await Promise.all([fetchMembers(), fetchOrg(), fetchAttendance(selectedDate)]);
  };

  const hasCutoff = Boolean(organization?.cutoff_time);
  const hasMembers = orgStats.member_count > 0;
  const isFreshWorkspace = !hasCutoff || !hasMembers;

  return (
    <div className="app-layout">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand-inline">
            <div className="brand-badge">
              <QrCode size={19} />
            </div>
            <div className="brand-text">
              <div className="org-name">{organization?.name || 'Organization'}</div>
              <div className="admin-label">
                <span>{admin?.name}</span>
                <span>•</span>
                <span className={`live-dot ${streamConnected ? '' : 'offline'}`} />
                <span>{streamConnected ? 'Live' : 'Connecting...'}</span>
              </div>
            </div>
          </div>

          <button type="button" className="btn btn-secondary btn-sm" onClick={logout}>
            <LogOut size={15} />
            Sign Out
          </button>
        </div>

        <nav className="nav-tabs" aria-label="Dashboard sections">
          <button
            type="button"
            className={`nav-tab ${tab === 'attendance' ? 'active' : ''}`}
            onClick={() => setTab('attendance')}
          >
            <ClipboardList size={15} />
            Attendance
          </button>
          <button
            type="button"
            className={`nav-tab ${tab === 'members' ? 'active' : ''}`}
            onClick={() => setTab('members')}
          >
            <Users size={15} />
            Members ({orgStats.member_count})
          </button>
          <button
            type="button"
            className={`nav-tab ${tab === 'settings' ? 'active' : ''}`}
            onClick={() => setTab('settings')}
          >
            <QrCode size={15} />
            Static QR &amp; Cutoff Time
          </button>
          <button
            type="button"
            className={`nav-tab ${tab === 'reports' ? 'active' : ''}`}
            onClick={() => setTab('reports')}
          >
            <FileText size={15} />
            Monthly Report
          </button>
        </nav>
      </header>

      <main className="main-container">
        {error && (
          <div className="alert alert-error" role="alert">
            <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{error}</span>
          </div>
        )}

        {loading ? (
          <div style={{ padding: '80px 0', display: 'flex', justifyContent: 'center' }}>
            <div className="spinner" />
          </div>
        ) : (
          <>
            {tab === 'attendance' && (
              <div>
                <div className="stats-grid">
                  <div className="stat-card">
                    <div className="stat-label">Total Members</div>
                    <div className="stat-value">{orgStats.member_count}</div>
                    <div className="stat-meta">{orgStats.verified_count} verified</div>
                  </div>
                  <div className="stat-card">
                    <div className="stat-label">On Time</div>
                    <div className="stat-value" style={{ color: 'var(--success)' }}>
                      {attendance.summary.on_time}
                    </div>
                    <div className="stat-meta">{attendance.date}</div>
                  </div>
                  <div className="stat-card">
                    <div className="stat-label">Late</div>
                    <div className="stat-value" style={{ color: 'var(--warning)' }}>
                      {attendance.summary.late}
                    </div>
                    <div className="stat-meta">
                      Cutoff: {organization?.cutoff_time || 'Not set'}
                    </div>
                  </div>
                  <div className="stat-card">
                    <div className="stat-label">Absent</div>
                    <div className="stat-value" style={{ color: 'var(--danger)' }}>
                      {attendance.summary.absent}
                    </div>
                    <div className="stat-meta">No check-in logged</div>
                  </div>
                </div>

                {isFreshWorkspace && (
                  <div className="checklist-grid">
                    <div className={`checklist-card ${hasCutoff ? 'completed' : ''}`}>
                      <div>
                        <div className="checklist-step">
                          {hasCutoff ? 'Completed' : 'Step 1'}
                        </div>
                        <h3>Set Cutoff Time</h3>
                        <p>
                          {hasCutoff
                            ? `Configured to ${organization.cutoff_time}. Late scans alert immediately.`
                            : 'No cutoff time is set yet. Choose your organization late cutoff time.'}
                        </p>
                      </div>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setTab('settings')}
                      >
                        <Clock size={14} />
                        {hasCutoff ? 'Edit Cutoff Time' : 'Set Cutoff Time'}
                      </button>
                    </div>

                    <div className={`checklist-card ${hasMembers ? 'completed' : ''}`}>
                      <div>
                        <div className="checklist-step">
                          {hasMembers ? 'Completed' : 'Step 2'}
                        </div>
                        <h3>Add First Member</h3>
                        <p>
                          {hasMembers
                            ? `${orgStats.member_count} member(s) added, ${orgStats.verified_count} verified.`
                            : 'Add a member with their Email Address to send a one-time Email OTP.'}
                        </p>
                      </div>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setTab('members')}
                      >
                        <Users size={14} />
                        {hasMembers ? 'Manage Members' : 'Add First Member'}
                      </button>
                    </div>

                    <div className="checklist-card">
                      <div>
                        <div className="checklist-step">Step 3</div>
                        <h3>Download Static QR Code</h3>
                        <p>Download your permanent PNG QR code, print it once, and post it at your entrance.</p>
                      </div>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setTab('settings')}
                      >
                        <QrCode size={14} />
                        Download Static QR Code
                      </button>
                    </div>
                  </div>
                )}

                <div className="card">
                  <div className="card-header">
                    <div>
                      <h2 className="card-title">Daily Attendance Log</h2>
                      <p className="card-subtitle">
                        Live feed of arrivals, departures, Late alerts, and absent members.
                      </p>
                    </div>
                    <div className="row-actions">
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <Calendar size={15} style={{ color: 'var(--text-muted)' }} />
                        <input
                          type="date"
                          className="input"
                          style={{ width: 'auto', padding: '7px 10px' }}
                          value={selectedDate}
                          onChange={(e) => handleDateChange(e.target.value)}
                          aria-label="Attendance Date"
                        />
                      </div>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => loadAll()}
                      >
                        <RefreshCw size={14} />
                        Refresh
                      </button>
                    </div>
                  </div>

                  {attendance.logs.length === 0 ? (
                    <div className="empty-state">
                      <ClipboardList size={34} />
                      <h4>No attendance records yet</h4>
                      <p>Add members and share your Static QR Code to start recording real attendance.</p>
                    </div>
                  ) : (
                    <div className="table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th>Member Name</th>
                            <th>Date</th>
                            <th>Check-In Time</th>
                            <th>Check-Out Time</th>
                            <th>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {attendance.logs.map((row) => (
                            <tr key={row.member_id}>
                              <td>
                                <div style={{ fontWeight: 600 }}>{row.member_name}</div>
                                <div className="hint">
                                  {row.contact_value}
                                  {!row.is_verified ? ' • Pending OTP' : ''}
                                </div>
                              </td>
                              <td>{row.log_date}</td>
                              <td>{row.check_in_time || '--'}</td>
                              <td>{row.check_out_time || '--'}</td>
                              <td>
                                {row.status === 'On Time' && (
                                  <span className="badge badge-success">
                                    <CheckCircle2 size={12} />
                                    On Time
                                  </span>
                                )}
                                {row.status === 'Late' && (
                                  <span className="badge badge-warning">
                                    <Clock size={12} />
                                    Late
                                  </span>
                                )}
                                {row.status === 'Absent' && (
                                  <span className="badge badge-danger">Absent</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}

            {tab === 'members' && (
              <MembersTab members={members} onMembersChanged={handleMembersChanged} />
            )}

            {tab === 'settings' && (
              <SettingsQrTab
                organization={organization}
                onOrganizationUpdated={(nextOrg) => {
                  updateOrganizationState(nextOrg);
                  fetchOrg().catch(() => {});
                }}
              />
            )}

            {tab === 'reports' && <ReportsTab />}
          </>
        )}
      </main>

      {toasts.length > 0 && (
        <div className="toast-stack" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className={`toast ${t.kind}`}>
              <div>
                <div style={{ fontWeight: 700 }}>{t.title}</div>
                <div className="hint">{t.body}</div>
              </div>
              <button
                type="button"
                className="toast-close"
                aria-label="Dismiss notification"
                onClick={() => setToasts((prev) => prev.filter((item) => item.id !== t.id))}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
