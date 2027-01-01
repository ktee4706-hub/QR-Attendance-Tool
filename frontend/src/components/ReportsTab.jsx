import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Download, FileText } from 'lucide-react';
import { apiRequest, downloadFile } from '../lib/api';

const MONTH_OPTIONS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export default function ReportsTab() {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState('');

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiRequest(`/api/reports/monthly?year=${year}&month=${month}`);
      setReport(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [year, month]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const handleDownloadPdf = async () => {
    setError('');
    setDownloading(true);
    try {
      const paddedMonth = String(month).padStart(2, '0');
      await downloadFile(
        `/api/reports/monthly/pdf?year=${year}&month=${month}`,
        `attendance-report-${year}-${paddedMonth}.pdf`
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setDownloading(false);
    }
  };

  const currentYear = now.getFullYear();
  const yearOptions = Array.from({ length: 6 }, (_, i) => currentYear - i);

  return (
    <div>
      {error && (
        <div className="alert alert-error" role="alert">
          <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{error}</span>
        </div>
      )}

      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Monthly Attendance Report</h2>
            <p className="card-subtitle">
              Shows Present count, exact Absent dates, exact Late dates &amp; arrival times, and Check-In / Check-Out summary.
            </p>
          </div>
          <div className="row-actions">
            <select
              className="select"
              style={{ width: 'auto' }}
              value={month}
              onChange={(e) => setMonth(Number(e.target.value))}
              aria-label="Select Month"
            >
              {MONTH_OPTIONS.map((label, idx) => (
                <option key={label} value={idx + 1}>
                  {label}
                </option>
              ))}
            </select>
            <select
              className="select"
              style={{ width: 'auto' }}
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
              aria-label="Select Year"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
            <button type="button" className="btn btn-primary" disabled={downloading || loading} onClick={handleDownloadPdf}>
              {downloading ? <span className="spinner spinner-sm spinner-white" /> : <Download size={16} />}
              Download PDF
            </button>
          </div>
        </div>

        {loading ? (
          <div style={{ padding: '40px 0', display: 'flex', justifyContent: 'center' }}>
            <div className="spinner" />
          </div>
        ) : !report || report.members.length === 0 ? (
          <div className="empty-state">
            <FileText size={34} />
            <h4>No report data yet</h4>
            <p>Add members and record attendance scans to populate monthly reports.</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Member Name</th>
                  <th>Present</th>
                  <th>Late Dates &amp; Time</th>
                  <th>Absent Dates</th>
                  <th>Check-In / Check-Out Summary</th>
                </tr>
              </thead>
              <tbody>
                {report.members.map((m) => (
                  <tr key={m.member_id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{m.name}</div>
                      <div className="hint">{m.contact_value}</div>
                    </td>
                    <td>
                      <span className="badge badge-success">{m.total_present} days</span>
                    </td>
                    <td style={{ maxWidth: 220 }}>
                      {m.late_entries.length === 0 ? (
                        <span className="hint">None</span>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                          <span className="badge badge-warning" style={{ width: 'fit-content' }}>
                            {m.total_late} late
                          </span>
                          <span className="hint">
                            {m.late_entries.map((l) => `${l.date} (${l.check_in_time})`).join(', ')}
                          </span>
                        </div>
                      )}
                    </td>
                    <td style={{ maxWidth: 240 }}>
                      {m.absent_dates.length === 0 ? (
                        <span className="hint">None</span>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                          <span className="badge badge-danger" style={{ width: 'fit-content' }}>
                            {m.total_absent} absent
                          </span>
                          <span className="hint">{m.absent_dates.join(', ')}</span>
                        </div>
                      )}
                    </td>
                    <td style={{ maxWidth: 300 }}>
                      {m.attendance_records.length === 0 ? (
                        <span className="hint">No scans recorded</span>
                      ) : (
                        <div className="hint" style={{ lineHeight: 1.5 }}>
                          {m.attendance_records
                            .map((r) => `${r.date}: ${r.check_in_time || '--'} / ${r.check_out_time || '--'}`)
                            .join(' • ')}
                        </div>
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
  );
}
