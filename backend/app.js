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

// Trust proxy headers when deployed behind Render / reverse proxies
app.set('trust proxy', 1);

// Environment-aware CORS configuration
const allowedOrigins = (process.env.FRONTEND_URL || '')
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow non-browser requests (curl, health checks, same-origin server calls)
      if (!origin) return callback(null, true);
      const normalized = origin.replace(/\/+$/, '');
      if (allowedOrigins.length === 0) {
        // In local development without FRONTEND_URL set, allow request origin
        if (process.env.NODE_ENV !== 'production') {
          return callback(null, true);
        }
        return callback(new Error('CORS blocked: FRONTEND_URL is not configured.'));
      }
      if (allowedOrigins.includes(normalized)) {
        return callback(null, true);
      }
      return callback(new Error(`CORS blocked for origin: ${origin}`));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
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

// 404 & Error Handlers
app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
