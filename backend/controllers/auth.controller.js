const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { OAuth2Client } = require('google-auth-library');
const { pool } = require('../db');
const { signAdminToken, setAuthCookie, clearAuthCookie } = require('../middleware/auth.middleware');
const { normalizeEmail, isValidEmail, normalizePhone, isValidPhone } = require('../utils/validators');
const { formatTimeHHMM } = require('../utils/datetime');

function formatOrg(org) {
  return {
    id: org.id,
    name: org.name,
    static_qr_token: org.static_qr_token,
    cutoff_time: formatTimeHHMM(org.cutoff_time),
    created_at: org.created_at,
  };
}

function formatAdmin(admin) {
  return {
    id: admin.id,
    org_id: admin.org_id,
    name: admin.name,
    email: admin.email,
    phone: admin.phone,
    has_google: Boolean(admin.google_id),
    created_at: admin.created_at,
  };
}

async function getAuthConfig(req, res) {
  res.json({
    googleClientId: (process.env.GOOGLE_CLIENT_ID || '').trim() || null,
  });
}

async function signup(req, res, next) {
  const client = await pool.connect();
  try {
    const name = String(req.body.name || '').trim();
    const email = normalizeEmail(req.body.email);
    const phone = normalizePhone(req.body.phone);
    const password = String(req.body.password || '');
    const organizationName = String(req.body.organizationName || '').trim() || `${name}'s Organization`;

    if (!name) {
      return res.status(400).json({ error: 'Name is required.' });
    }
    if (!email || !isValidEmail(email)) {
      return res.status(400).json({ error: 'A valid Email ID is required.' });
    }
    if (!phone || !isValidPhone(phone)) {
      return res.status(400).json({ error: 'A valid Phone Number is required.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }

    const existing = await client.query('SELECT id FROM admins WHERE LOWER(email) = LOWER($1)', [email]);
    if (existing.rows.length > 0) {
      return res.status(409).json({ error: 'An admin account with this email already exists.' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const staticQrToken = crypto.randomBytes(16).toString('hex');

    await client.query('BEGIN');

    // Create isolated organization with permanent static_qr_token and NO default cutoff time
    const orgResult = await client.query(
      `INSERT INTO organizations (name, static_qr_token, cutoff_time)
       VALUES ($1, $2, NULL)
       RETURNING id, name, static_qr_token, cutoff_time, created_at`,
      [organizationName, staticQrToken]
    );
    const org = orgResult.rows[0];

    const adminResult = await client.query(
      `INSERT INTO admins (org_id, name, email, phone, password_hash)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, org_id, name, email, phone, google_id, created_at`,
      [org.id, name, email, phone, passwordHash]
    );
    const admin = adminResult.rows[0];

    await client.query('COMMIT');

    const token = signAdminToken({ adminId: admin.id, orgId: org.id });
    setAuthCookie(res, token);

    return res.status(201).json({
      token,
      admin: formatAdmin(admin),
      organization: formatOrg(org),
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    if (err.code === '23505') {
      return res.status(409).json({ error: 'An admin account with this email already exists.' });
    }
    return next(err);
  } finally {
    client.release();
  }
}

async function signin(req, res, next) {
  try {
    const email = normalizeEmail(req.body.email);
    const password = String(req.body.password || '');

    if (!email || !isValidEmail(email)) {
      return res.status(400).json({ error: 'A valid Email ID is required.' });
    }
    if (!password) {
      return res.status(400).json({ error: 'Password is required.' });
    }

    const { rows } = await pool.query(
      `SELECT a.id, a.org_id, a.name, a.email, a.phone, a.password_hash, a.google_id, a.created_at,
              o.name AS org_name, o.static_qr_token, o.cutoff_time, o.created_at AS org_created_at
       FROM admins a
       JOIN organizations o ON o.id = a.org_id
       WHERE LOWER(a.email) = LOWER($1)`,
      [email]
    );

    if (rows.length === 0) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const row = rows[0];
    if (!row.password_hash) {
      return res.status(401).json({
        error: 'This account uses Google Sign-In. Please sign in with Google.',
      });
    }

    const isMatch = await bcrypt.compare(password, row.password_hash);
    if (!isMatch) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const token = signAdminToken({ adminId: row.id, orgId: row.org_id });
    setAuthCookie(res, token);

    return res.json({
      token,
      admin: formatAdmin(row),
      organization: formatOrg({
        id: row.org_id,
        name: row.org_name,
        static_qr_token: row.static_qr_token,
        cutoff_time: row.cutoff_time,
        created_at: row.org_created_at,
      }),
    });
  } catch (err) {
    return next(err);
  }
}

async function googleSignin(req, res, next) {
  const client = await pool.connect();
  try {
    const googleClientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
    if (!googleClientId) {
      return res.status(503).json({
        error: 'Google Sign-In is not configured. Set GOOGLE_CLIENT_ID in config.env.',
      });
    }

    const credential = String(req.body.credential || '').trim();
    if (!credential) {
      return res.status(400).json({ error: 'Missing Google ID token.' });
    }

    const oauthClient = new OAuth2Client(googleClientId);
    let payload;
    try {
      const ticket = await oauthClient.verifyIdToken({
        idToken: credential,
        audience: googleClientId,
      });
      payload = ticket.getPayload();
    } catch (verifyErr) {
      console.error('[AUTH] Google token verification failed:', verifyErr.message);
      return res.status(401).json({ error: 'Invalid Google sign-in token.' });
    }

    if (!payload || !payload.sub || !payload.email) {
      return res.status(401).json({ error: 'Google account did not return required email details.' });
    }

    const googleId = payload.sub;
    const email = normalizeEmail(payload.email);
    const name = String(payload.name || email.split('@')[0]).trim();
    const phone = req.body.phone ? normalizePhone(req.body.phone) : null;
    const organizationName = String(req.body.organizationName || '').trim() || `${name}'s Organization`;

    const existingResult = await client.query(
      `SELECT a.id, a.org_id, a.name, a.email, a.phone, a.google_id, a.created_at,
              o.name AS org_name, o.static_qr_token, o.cutoff_time, o.created_at AS org_created_at
       FROM admins a
       JOIN organizations o ON o.id = a.org_id
       WHERE a.google_id = $1 OR LOWER(a.email) = LOWER($2)
       LIMIT 1`,
      [googleId, email]
    );

    let admin;
    let org;

    if (existingResult.rows.length > 0) {
      const row = existingResult.rows[0];
      if (!row.google_id) {
        await client.query('UPDATE admins SET google_id = $1 WHERE id = $2', [googleId, row.id]);
        row.google_id = googleId;
      }
      admin = row;
      org = {
        id: row.org_id,
        name: row.org_name,
        static_qr_token: row.static_qr_token,
        cutoff_time: row.cutoff_time,
        created_at: row.org_created_at,
      };
    } else {
      const staticQrToken = crypto.randomBytes(16).toString('hex');
      await client.query('BEGIN');
      const orgResult = await client.query(
        `INSERT INTO organizations (name, static_qr_token, cutoff_time)
         VALUES ($1, $2, NULL)
         RETURNING id, name, static_qr_token, cutoff_time, created_at`,
        [organizationName, staticQrToken]
      );
      org = orgResult.rows[0];

      const adminResult = await client.query(
        `INSERT INTO admins (org_id, name, email, phone, google_id)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, org_id, name, email, phone, google_id, created_at`,
        [org.id, name, email, phone && isValidPhone(phone) ? phone : null, googleId]
      );
      admin = adminResult.rows[0];
      await client.query('COMMIT');
    }

    const token = signAdminToken({ adminId: admin.id, orgId: org.id });
    setAuthCookie(res, token);

    return res.json({
      token,
      admin: formatAdmin(admin),
      organization: formatOrg(org),
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    return next(err);
  } finally {
    client.release();
  }
}

async function getMe(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT id, name, static_qr_token, cutoff_time, created_at
       FROM organizations
       WHERE id = $1`,
      [req.orgId]
    );
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Organization not found.' });
    }
    return res.json({
      admin: formatAdmin(req.admin),
      organization: formatOrg(rows[0]),
    });
  } catch (err) {
    return next(err);
  }
}

function logout(req, res) {
  clearAuthCookie(res);
  res.json({ ok: true, message: 'Signed out successfully.' });
}

module.exports = {
  getAuthConfig,
  signup,
  signin,
  googleSignin,
  getMe,
  logout,
};
