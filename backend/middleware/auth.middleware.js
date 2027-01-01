const jwt = require('jsonwebtoken');
const { pool } = require('../db');

const COOKIE_NAME = 'qr_admin_token';

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    const err = new Error('JWT_SECRET is not configured in config.env.');
    err.statusCode = 500;
    throw err;
  }
  return secret;
}

function signAdminToken(payload) {
  return jwt.sign(payload, getJwtSecret(), {
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  });
}

function extractToken(req) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  if (req.cookies && req.cookies[COOKIE_NAME]) {
    return req.cookies[COOKIE_NAME];
  }
  if (req.query && typeof req.query.token === 'string' && req.query.token.trim()) {
    return req.query.token.trim();
  }
  return null;
}

function setAuthCookie(res, token) {
  const isProd = process.env.NODE_ENV === 'production';
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'none' : 'lax',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

function clearAuthCookie(res) {
  const isProd = process.env.NODE_ENV === 'production';
  res.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'none' : 'lax',
  });
}

async function requireAuth(req, res, next) {
  try {
    const token = extractToken(req);
    if (!token) {
      return res.status(401).json({ error: 'Authentication required. Please sign in.' });
    }

    let decoded;
    try {
      decoded = jwt.verify(token, getJwtSecret());
    } catch (err) {
      if (err.statusCode === 500) {
        return next(err);
      }
      return res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    }

    const { rows } = await pool.query(
      `SELECT id, org_id, name, email, phone, google_id, created_at
       FROM admins
       WHERE id = $1 AND org_id = $2`,
      [decoded.adminId, decoded.orgId]
    );

    if (rows.length === 0) {
      return res.status(401).json({ error: 'Admin account not found. Please sign in again.' });
    }

    req.admin = rows[0];
    req.orgId = rows[0].org_id;
    return next();
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  COOKIE_NAME,
  getJwtSecret,
  signAdminToken,
  setAuthCookie,
  clearAuthCookie,
  requireAuth,
};
