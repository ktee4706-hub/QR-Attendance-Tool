const QRCode = require('qrcode');
const { pool } = require('../db');
const { isValidTimeHHMM } = require('../utils/validators');
const { normalizeTimeToHHMMSS, formatTimeHHMM, getServerNowParts } = require('../utils/datetime');
const { addClient, broadcast } = require('../services/realtime.service');

function resolveScanBaseUrl(req) {
  const configured = (process.env.FRONTEND_URL || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean)[0];

  if (configured) return configured;

  const origin = req.headers.origin;
  if (origin) return origin.replace(/\/+$/, '');

  const proto = req.protocol || 'http';
  const host = req.get('host');
  return `${proto}://${host}`;
}

function buildScanUrl(req, staticQrToken) {
  return `${resolveScanBaseUrl(req)}/scan/${staticQrToken}`;
}

async function getOrganization(req, res, next) {
  try {
    const { dateStr } = getServerNowParts();
    const orgResult = await pool.query(
      `SELECT id, name, static_qr_token, cutoff_time, created_at
       FROM organizations
       WHERE id = $1`,
      [req.orgId]
    );

    if (orgResult.rows.length === 0) {
      return res.status(404).json({ error: 'Organization not found.' });
    }

    const statsResult = await pool.query(
      `SELECT
         (SELECT COUNT(*)::int FROM members WHERE org_id = $1) AS member_count,
         (SELECT COUNT(*)::int FROM members WHERE org_id = $1 AND is_verified = TRUE) AS verified_count,
         (SELECT COUNT(*)::int FROM attendance_logs WHERE org_id = $1 AND log_date = $2 AND check_in_time IS NOT NULL) AS today_present,
         (SELECT COUNT(*)::int FROM attendance_logs WHERE org_id = $1 AND log_date = $2 AND status = 'Late') AS today_late`,
      [req.orgId, dateStr]
    );

    const org = orgResult.rows[0];
    const stats = statsResult.rows[0];

    return res.json({
      organization: {
        id: org.id,
        name: org.name,
        static_qr_token: org.static_qr_token,
        cutoff_time: formatTimeHHMM(org.cutoff_time),
        created_at: org.created_at,
      },
      stats: {
        member_count: stats.member_count,
        verified_count: stats.verified_count,
        today_present: stats.today_present,
        today_late: stats.today_late,
        today_date: dateStr,
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function updateOrganizationName(req, res, next) {
  try {
    const name = String(req.body.name || '').trim();
    if (!name) {
      return res.status(400).json({ error: 'Organization name is required.' });
    }

    const { rows } = await pool.query(
      `UPDATE organizations
       SET name = $1
       WHERE id = $2
       RETURNING id, name, static_qr_token, cutoff_time, created_at`,
      [name, req.orgId]
    );

    const org = rows[0];
    return res.json({
      organization: {
        id: org.id,
        name: org.name,
        static_qr_token: org.static_qr_token,
        cutoff_time: formatTimeHHMM(org.cutoff_time),
        created_at: org.created_at,
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function updateCutoffTime(req, res, next) {
  try {
    const rawTime = String(req.body.cutoff_time || '').trim();
    if (!rawTime) {
      return res.status(400).json({ error: 'Please select a valid cutoff time.' });
    }
    if (!isValidTimeHHMM(rawTime)) {
      return res.status(400).json({ error: 'Cutoff time must be in HH:MM (24-hour) format.' });
    }

    const normalized = normalizeTimeToHHMMSS(rawTime);
    const { rows } = await pool.query(
      `UPDATE organizations
       SET cutoff_time = $1
       WHERE id = $2
       RETURNING id, name, static_qr_token, cutoff_time, created_at`,
      [normalized, req.orgId]
    );

    const org = rows[0];
    const formatted = {
      id: org.id,
      name: org.name,
      static_qr_token: org.static_qr_token,
      cutoff_time: formatTimeHHMM(org.cutoff_time),
      created_at: org.created_at,
    };

    broadcast(req.orgId, 'cutoff_updated', { cutoff_time: formatted.cutoff_time });

    return res.json({
      message: 'Cutoff time saved successfully.',
      organization: formatted,
    });
  } catch (err) {
    return next(err);
  }
}

async function getQrCode(req, res, next) {
  try {
    const { rows } = await pool.query(
      'SELECT name, static_qr_token FROM organizations WHERE id = $1',
      [req.orgId]
    );
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Organization not found.' });
    }

    const org = rows[0];
    const scanUrl = buildScanUrl(req, org.static_qr_token);
    const qrDataUrl = await QRCode.toDataURL(scanUrl, {
      errorCorrectionLevel: 'H',
      margin: 3,
      width: 512,
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    });

    return res.json({
      static_qr_token: org.static_qr_token,
      organization_name: org.name,
      scan_url: scanUrl,
      qr_data_url: qrDataUrl,
    });
  } catch (err) {
    return next(err);
  }
}

async function downloadQrCodePng(req, res, next) {
  try {
    const { rows } = await pool.query(
      'SELECT name, static_qr_token FROM organizations WHERE id = $1',
      [req.orgId]
    );
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Organization not found.' });
    }

    const org = rows[0];
    const scanUrl = buildScanUrl(req, org.static_qr_token);
    const pngBuffer = await QRCode.toBuffer(scanUrl, {
      type: 'png',
      errorCorrectionLevel: 'H',
      margin: 4,
      width: 1024,
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    });

    const safeName = org.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'organization';
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}-static-qr.png"`);
    res.setHeader('Cache-Control', 'no-store');
    return res.send(pngBuffer);
  } catch (err) {
    return next(err);
  }
}

function streamEvents(req, res) {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }

  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);

  const removeClient = addClient(req.orgId, res);
  const keepAlive = setInterval(() => {
    try {
      res.write(': keepalive\n\n');
    } catch {
      clearInterval(keepAlive);
      removeClient();
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(keepAlive);
    removeClient();
  });
}

module.exports = {
  getOrganization,
  updateOrganizationName,
  updateCutoffTime,
  getQrCode,
  downloadQrCodePng,
  streamEvents,
};
