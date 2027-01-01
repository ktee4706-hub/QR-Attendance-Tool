import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Bell,
  CheckCircle2,
  Edit3,
  KeyRound,
  Mail,
  RefreshCw,
  Send,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { apiRequest } from '../lib/api';

export default function MembersTab({ members, onMembersChanged }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [warning, setWarning] = useState('');
  const [success, setSuccess] = useState('');

  // Fast inline Email OTP verification state
  const [activeOtpMember, setActiveOtpMember] = useState(null);
  const [activeOtpSent, setActiveOtpSent] = useState(null);
  const [otpInput, setOtpInput] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [resendingId, setResendingId] = useState(null);

  // Notification modal state
  const [notifyTarget, setNotifyTarget] = useState(null);
  const [notifyTitle, setNotifyTitle] = useState('');
  const [notifyBody, setNotifyBody] = useState('');
  const [sendingNotify, setSendingNotify] = useState(false);

  // Edit modal state
  const [editingMember, setEditingMember] = useState(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Keep active OTP member synced when list updates
  useEffect(() => {
    if (!activeOtpMember) return;
    const latest = members.find((m) => m.id === activeOtpMember.id);
    if (!latest || latest.is_verified) {
      setActiveOtpMember(null);
      setActiveOtpSent(null);
    } else {
      setActiveOtpMember(latest);
    }
  }, [members, activeOtpMember]);

  const handleAddMember = async (e) => {
    e.preventDefault();
    setError('');
    setWarning('');
    setSuccess('');

    setSubmitting(true);
    try {
      const data = await apiRequest('/api/members', {
        method: 'POST',
        body: {
          name: name.trim(),
          email: email.trim(),
        },
      });
      if (data.otp_sent === true) {
        setSuccess(data.message);
      } else {
        setWarning(data.message || 'Member saved, but Email OTP could not be delivered.');
      }
      setActiveOtpMember(data.member);
      setActiveOtpSent(data.otp_sent === true);
      setOtpInput('');
      setName('');
      setEmail('');
      await onMembersChanged();
    } catch (err) {
      setError(err.message);
      if (err.data && err.data.member) {
        setActiveOtpMember(err.data.member);
        setActiveOtpSent(false);
        await onMembersChanged();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    if (!activeOtpMember) return;
    setError('');
    setWarning('');
    setSuccess('');
    setVerifying(true);
    try {
      const data = await apiRequest(`/api/members/${activeOtpMember.id}/verify-otp`, {
        method: 'POST',
        body: { otp: otpInput.trim() },
      });
      setSuccess(`${activeOtpMember.name}: ${data.message}`);
      setOtpInput('');
      setActiveOtpMember(null);
      setActiveOtpSent(null);
      await onMembersChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setVerifying(false);
    }
  };

  const handleResendOtp = async (member) => {
    setError('');
    setWarning('');
    setSuccess('');
    setResendingId(member.id);
    try {
      const data = await apiRequest(`/api/members/${member.id}/send-otp`, {
        method: 'POST',
      });
      if (data.otp_sent === true) {
        setSuccess(data.message);
      } else {
        setWarning(data.message || 'Email OTP could not be delivered.');
      }
      setActiveOtpMember(member);
      setActiveOtpSent(data.otp_sent === true);
      setOtpInput('');
      await onMembersChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setResendingId(null);
    }
  };

  const openNotifyModal = (member) => {
    setNotifyTarget(member);
    setNotifyTitle('');
    setNotifyBody('');
    setError('');
    setWarning('');
    setSuccess('');
  };

  const handleSendNotification = async (e) => {
    e.preventDefault();
    if (!notifyTarget) return;
    setSendingNotify(true);
    setError('');
    setWarning('');
    setSuccess('');
    try {
      const data = await apiRequest(`/api/members/${notifyTarget.id}/notify`, {
        method: 'POST',
        body: {
          title: notifyTitle.trim() || undefined,
          body: notifyBody.trim() || undefined,
        },
      });
      if (data.delivered) {
        setSuccess(`${notifyTarget.name}: ${data.message}`);
      } else {
        setWarning(`${notifyTarget.name}: ${data.message}`);
      }
      setNotifyTarget(null);
      await onMembersChanged();
    } catch (err) {
      setError(err.message);
      await onMembersChanged().catch(() => {});
    } finally {
      setSendingNotify(false);
    }
  };

  const openEditModal = (member) => {
    setEditingMember(member);
    setEditName(member.name);
    setEditEmail(member.email || '');
    setError('');
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editingMember) return;
    setSavingEdit(true);
    setError('');
    setWarning('');
    setSuccess('');
    try {
      const data = await apiRequest(`/api/members/${editingMember.id}`, {
        method: 'PUT',
        body: {
          name: editName.trim(),
          email: editEmail.trim(),
        },
      });
      setSuccess(data.message);
      setEditingMember(null);
      await onMembersChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async (member) => {
    const confirmed = window.confirm(`Remove "${member.name}" from your organization?`);
    if (!confirmed) return;
    setError('');
    setWarning('');
    setSuccess('');
    try {
      await apiRequest(`/api/members/${member.id}`, { method: 'DELETE' });
      setSuccess(`Removed "${member.name}". Your static QR code remains unchanged.`);
      await onMembersChanged();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div>
      {error && (
        <div className="alert alert-error" role="alert">
          <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{error}</span>
        </div>
      )}
      {warning && (
        <div className="alert alert-warning" role="status">
          <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{warning}</span>
        </div>
      )}
      {success && (
        <div className="alert alert-success" role="status">
          <CheckCircle2 size={17} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{success}</span>
        </div>
      )}

      <div className="card" style={{ marginBottom: 20 }}>
        <div className="card-header">
          <div>
            <h2 className="card-title">Add Member &amp; Send Email OTP</h2>
            <p className="card-subtitle">
              Enter the member&apos;s name and Email Address to send a one-time Email OTP for verification.
            </p>
          </div>
        </div>

        <form onSubmit={handleAddMember}>
          <div className="inline-form">
            <div className="field" style={{ flex: 1, minWidth: 220 }}>
              <label htmlFor="member-name">Member Name *</label>
              <input
                id="member-name"
                className="input"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <div className="field" style={{ flex: 1, minWidth: 240 }}>
              <label htmlFor="member-email">Email Address *</label>
              <input
                id="member-email"
                className="input"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? <span className="spinner spinner-sm spinner-white" /> : <UserPlus size={16} />}
              Add &amp; Send Email OTP
            </button>
          </div>
        </form>

        {activeOtpMember && !activeOtpMember.is_verified && (
          <div className="otp-panel">
            <h4>
              <KeyRound size={15} style={{ verticalAlign: 'middle', marginRight: 6 }} />
              Verify Email OTP for {activeOtpMember.name}
            </h4>
            <p className="hint" style={{ marginBottom: 12 }}>
              {activeOtpSent === true ? (
                <>
                  Ask <strong>{activeOtpMember.name}</strong> for the 6-digit OTP sent to{' '}
                  <strong>{activeOtpMember.email || activeOtpMember.contact_value}</strong>.
                </>
              ) : activeOtpSent === false ? (
                <>
                  Email OTP delivery failed for{' '}
                  <strong>{activeOtpMember.email || activeOtpMember.contact_value}</strong>. Check your SMTP/Resend settings in <code>config.env</code> and click Resend OTP.
                </>
              ) : (
                <>
                  Enter the 6-digit Email OTP for <strong>{activeOtpMember.name}</strong> (
                  <strong>{activeOtpMember.email || activeOtpMember.contact_value}</strong>).
                </>
              )}
            </p>
            <form onSubmit={handleVerifyOtp} className="inline-form">
              <div className="field">
                <label htmlFor="otp-code-input">6-Digit OTP</label>
                <input
                  id="otp-code-input"
                  className="input input-otp"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={otpInput}
                  onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, ''))}
                  autoFocus
                />
              </div>
              <button type="submit" className="btn btn-success" disabled={verifying}>
                {verifying ? <span className="spinner spinner-sm spinner-white" /> : <CheckCircle2 size={16} />}
                Verify
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={resendingId === activeOtpMember.id}
                onClick={() => handleResendOtp(activeOtpMember)}
              >
                {resendingId === activeOtpMember.id ? <span className="spinner spinner-sm" /> : <RefreshCw size={15} />}
                Resend Email OTP
              </button>
            </form>
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Members ({members.length})</h2>
            <p className="card-subtitle">
              Adding, editing, or deleting members never changes your printed Static QR Code.
            </p>
          </div>
        </div>

        {members.length === 0 ? (
          <div className="empty-state">
            <Users size={34} />
            <h4>No members added yet</h4>
            <p>Use the form above to add your first member and complete their one-time Email OTP verification.</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email Address</th>
                  <th>Push Devices</th>
                  <th>Verification</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {members.map((m) => (
                  <tr key={m.id}>
                    <td style={{ fontWeight: 600 }}>{m.name}</td>
                    <td>
                      <span className="badge badge-neutral">
                        <Mail size={12} />
                        {m.email || m.contact_value}
                      </span>
                    </td>
                    <td>
                      {m.push_subscription_count > 0 ? (
                        <span className="badge badge-success">
                          <Bell size={12} />
                          {m.push_subscription_count} subscribed
                        </span>
                      ) : (
                        <span className="badge badge-neutral">Not subscribed</span>
                      )}
                    </td>
                    <td>
                      {m.is_verified ? (
                        <span className="badge badge-success">
                          <CheckCircle2 size={12} />
                          Verified
                        </span>
                      ) : (
                        <span className="badge badge-warning">Pending OTP</span>
                      )}
                    </td>
                    <td>
                      <div className="row-actions">
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => openNotifyModal(m)}
                        >
                          <Bell size={13} />
                          Send Notification
                        </button>
                        {!m.is_verified && (
                          <>
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() => {
                                setActiveOtpMember(m);
                                setActiveOtpSent(null);
                                setOtpInput('');
                              }}
                            >
                              <KeyRound size={13} />
                              Enter OTP
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              disabled={resendingId === m.id}
                              onClick={() => handleResendOtp(m)}
                            >
                              <RefreshCw size={13} />
                              Send OTP
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => openEditModal(m)}
                        >
                          <Edit3 size={13} />
                          Edit
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => handleDelete(m)}
                        >
                          <Trash2 size={13} />
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {notifyTarget && (
        <div className="modal-backdrop" onClick={() => setNotifyTarget(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: '0 0 6px', fontSize: 17 }}>Send Web Push Notification</h3>
            <p className="hint" style={{ marginBottom: 14 }}>
              To: <strong>{notifyTarget.name}</strong> ({notifyTarget.email || notifyTarget.contact_value}) —{' '}
              {notifyTarget.push_subscription_count > 0
                ? `${notifyTarget.push_subscription_count} subscribed device(s)`
                : 'No subscribed devices yet'}
            </p>
            <form onSubmit={handleSendNotification}>
              <div className="field">
                <label htmlFor="notify-title">Title</label>
                <input
                  id="notify-title"
                  className="input"
                  type="text"
                  maxLength={120}
                  value={notifyTitle}
                  onChange={(e) => setNotifyTitle(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="notify-body">Message *</label>
                <input
                  id="notify-body"
                  className="input"
                  type="text"
                  maxLength={300}
                  required
                  value={notifyBody}
                  onChange={(e) => setNotifyBody(e.target.value)}
                />
              </div>
              <div className="row-actions" style={{ justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setNotifyTarget(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={sendingNotify}>
                  {sendingNotify ? <span className="spinner spinner-sm spinner-white" /> : <Send size={15} />}
                  Send Notification
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {editingMember && (
        <div className="modal-backdrop" onClick={() => setEditingMember(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: '0 0 14px', fontSize: 17 }}>Edit Member</h3>
            <form onSubmit={handleSaveEdit}>
              <div className="field">
                <label htmlFor="edit-member-name">Member Name *</label>
                <input
                  id="edit-member-name"
                  className="input"
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="edit-member-email">Email Address *</label>
                <input
                  id="edit-member-email"
                  className="input"
                  type="email"
                  required
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                />
              </div>
              <p className="hint" style={{ marginBottom: 14 }}>
                If you change the Email Address, the member will need to be re-verified via Email OTP.
              </p>
              <div className="row-actions" style={{ justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setEditingMember(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={savingEdit}>
                  {savingEdit ? <span className="spinner spinner-sm spinner-white" /> : null}
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
