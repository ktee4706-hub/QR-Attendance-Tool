import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock, Copy, Download, QrCode, Save } from 'lucide-react';
import { apiRequest, downloadFile } from '../lib/api';

export default function SettingsQrTab({ organization, onOrganizationUpdated }) {
  const [orgName, setOrgName] = useState(organization?.name || '');
  const [cutoffTime, setCutoffTime] = useState(organization?.cutoff_time || '');

  const [qrData, setQrData] = useState(null);
  const [loadingQr, setLoadingQr] = useState(true);
  const [savingCutoff, setSavingCutoff] = useState(false);
  const [savingName, setSavingName] = useState(false);
  const [downloadingQr, setDownloadingQr] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    setOrgName(organization?.name || '');
    setCutoffTime(organization?.cutoff_time || '');
  }, [organization]);

  const clientOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const originQuery = clientOrigin ? `?origin=${encodeURIComponent(clientOrigin)}` : '';

  useEffect(() => {
    let active = true;
    setLoadingQr(true);
    apiRequest(`/api/organization/qr${originQuery}`)
      .then((data) => {
        if (active) setQrData(data);
      })
      .catch((err) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoadingQr(false);
      });
    return () => {
      active = false;
    };
  }, [originQuery]);

  const handleSaveCutoff = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setSavingCutoff(true);
    try {
      const data = await apiRequest('/api/organization/cutoff-time', {
        method: 'PUT',
        body: { cutoff_time: cutoffTime },
      });
      onOrganizationUpdated(data.organization);
      setSuccess(`Late cutoff time saved as ${data.organization.cutoff_time}.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingCutoff(false);
    }
  };

  const handleSaveOrgName = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setSavingName(true);
    try {
      const data = await apiRequest('/api/organization/name', {
        method: 'PUT',
        body: { name: orgName.trim() },
      });
      onOrganizationUpdated(data.organization);
      setSuccess('Organization name updated.');
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingName(false);
    }
  };

  const displayScanUrl =
    qrData?.static_qr_token && clientOrigin
      ? `${clientOrigin}/scan/${qrData.static_qr_token}`
      : qrData?.scan_url || '';

  const handleDownloadQr = async () => {
    setError('');
    setDownloadingQr(true);
    try {
      await downloadFile(`/api/organization/qr/download${originQuery}`, 'attendance-static-qr.png');
    } catch (err) {
      setError(err.message);
    } finally {
      setDownloadingQr(false);
    }
  };

  const handleCopyUrl = async () => {
    if (!displayScanUrl) return;
    try {
      await navigator.clipboard.writeText(displayScanUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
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
      {success && (
        <div className="alert alert-success" role="status">
          <CheckCircle2 size={17} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{success}</span>
        </div>
      )}

      <div className="two-col">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">
                  <Clock size={17} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                  Late Cutoff Time
                </h2>
                <p className="card-subtitle">
                  Scans on or before this time are marked <strong>On Time</strong>. Scans after are marked <strong>Late</strong>.
                </p>
              </div>
            </div>

            {!organization?.cutoff_time && (
              <div className="alert alert-warning">
                <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                <span>No cutoff time is configured yet. Set one below to enable QR Check-In scanning.</span>
              </div>
            )}

            <form onSubmit={handleSaveCutoff} className="inline-form">
              <div className="field" style={{ flex: 1, minWidth: 160 }}>
                <label htmlFor="cutoff-time-input">Cutoff Time (24-hour)</label>
                <input
                  id="cutoff-time-input"
                  className="input"
                  type="time"
                  required
                  value={cutoffTime}
                  onChange={(e) => setCutoffTime(e.target.value)}
                />
              </div>
              <button type="submit" className="btn btn-primary" disabled={savingCutoff}>
                {savingCutoff ? <span className="spinner spinner-sm spinner-white" /> : <Save size={16} />}
                Save Cutoff Time
              </button>
            </form>
          </div>

          <div className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">Organization Name</h2>
                <p className="card-subtitle">Shown on OTP messages, scan page, and PDF reports.</p>
              </div>
            </div>
            <form onSubmit={handleSaveOrgName} className="inline-form">
              <div className="field" style={{ flex: 1, minWidth: 200 }}>
                <label htmlFor="org-name-input">Name</label>
                <input
                  id="org-name-input"
                  className="input"
                  type="text"
                  required
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                />
              </div>
              <button type="submit" className="btn btn-secondary" disabled={savingName}>
                {savingName ? <span className="spinner spinner-sm" /> : <Save size={16} />}
                Update Name
              </button>
            </form>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">
                <QrCode size={17} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                Permanent Static QR Code
              </h2>
              <p className="card-subtitle">
                Print this once and post it at your entrance. It never changes when members are added, edited, or deleted.
              </p>
            </div>
          </div>

          <div className="qr-preview-box">
            {loadingQr ? (
              <div style={{ padding: '70px 0' }}>
                <div className="spinner" />
              </div>
            ) : qrData ? (
              <>
                <img src={qrData.qr_data_url} alt="Organization Static Attendance QR Code" />
                <div className="scan-url-box">
                  <code title={displayScanUrl}>{displayScanUrl}</code>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={handleCopyUrl}>
                    <Copy size={14} />
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-lg btn-block"
                  disabled={downloadingQr}
                  onClick={handleDownloadQr}
                >
                  {downloadingQr ? <span className="spinner spinner-sm spinner-white" /> : <Download size={18} />}
                  Download QR Code (PNG)
                </button>
              </>
            ) : (
              <p className="hint">Unable to generate QR code.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
