const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');

const authRoutes = require('./routes/auth.routes');
const organizationRoutes = require('./routes/organization.routes');
const membersRoutes = require('./routes/members.routes');
const scanRoutes = require('./routes/scan.routes');
const reportsRoutes = require('./routes/reports.routes');
const { errorHandler, notFoundHandler } = require('./middleware/error.middleware');

const app = express();
const FRONTEND_DIST_DIR = path.resolve(__dirname, '../frontend/dist');
const FRONTEND_INDEX_FILE = path.join(FRONTEND_DIST_DIR, 'index.html');

// Trust proxy headers when deployed behind Render / reverse proxies
app.set('trust proxy', 1);

// Environment-aware CORS configuration
const allowedOrigins = (process.env.FRONTEND_URL || '')
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);

app.use(
  cors((req, callback) => {
    const origin = req.headers.origin;
    const baseOptions = {
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    };

    // Allow non-browser requests (curl, health checks, server-to-server)
    if (!origin) {
      return callback(null, { ...baseOptions, origin: true });
    }

    const normalizedOrigin = origin.replace(/\/+$/, '');
    const requestHost = req.get('host');
    const isSameOrigin =
      Boolean(requestHost) &&
      (normalizedOrigin === `${req.protocol}://${requestHost}` ||
        normalizedOrigin === `https://${requestHost}` ||
        normalizedOrigin === `http://${requestHost}`);

    if (isSameOrigin) {
      return callback(null, { ...baseOptions, origin: true });
    }

    if (allowedOrigins.includes(normalizedOrigin)) {
      return callback(null, { ...baseOptions, origin: true });
    }

    // In local development without FRONTEND_URL set, allow request origin
    if (allowedOrigins.length === 0 && process.env.NODE_ENV !== 'production') {
      return callback(null, { ...baseOptions, origin: true });
    }

    return callback(new Error(`CORS blocked for origin: ${origin}`));
  })
);

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Request logger
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
    const isStream = req.path.includes('/stream');
    if (!isStream || res.statusCode >= 400) {
      console.log(
        `[HTTP] ${new Date().toISOString()} ${req.method} ${req.originalUrl} -> ${res.statusCode} (${duration}ms)`
      );
    }
  });
  next();
});

// Health check for local monitoring and Render
app.get('/api/health', (req, res) => {
  res.json({ ok: true, timestamp: new Date().toISOString() });
});

// Mount API routes
app.use('/api/auth', authRoutes);
app.use('/api/organization', organizationRoutes);
app.use('/api/members', membersRoutes);
app.use('/api/scan', scanRoutes);
app.use('/api/reports', reportsRoutes);

// Serve built React (Vite) frontend from frontend/dist when present
app.use(express.static(FRONTEND_DIST_DIR));

// SPA fallback for all non-API GET routes (/, /auth, /dashboard, /scan/:token, etc.)
app.get('*', (req, res, next) => {
  if (req.path === '/api' || req.path.startsWith('/api/')) {
    return next();
  }
  if (!fs.existsSync(FRONTEND_INDEX_FILE)) {
    return next();
  }
  return res.sendFile(FRONTEND_INDEX_FILE);
});

// 404 & Error Handlers
app.use(notFoundHandler);
app.use(errorHandler);

app.frontendDistDir = FRONTEND_DIST_DIR;

module.exports = app;
