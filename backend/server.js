const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');

// Load secrets from backend/config.env (never hardcoded, never committed)
dotenv.config({ path: path.resolve(__dirname, 'config.env') });

const app = require('./app');
const { connectDatabase, initSchema, pool } = require('./db');

const PORT = Number(process.env.PORT) || 8000;
const FRONTEND_DIST_DIR = path.resolve(__dirname, '../frontend/dist');

async function startServer() {
  try {
    await connectDatabase();
    await initSchema();

    const server = app.listen(PORT, '0.0.0.0', () => {
      console.log(`[SERVER] Listening on port ${PORT} (${process.env.NODE_ENV || 'development'})`);
      if (fs.existsSync(path.join(FRONTEND_DIST_DIR, 'index.html'))) {
        console.log(`[STATIC] Serving built frontend from ${FRONTEND_DIST_DIR}`);
      } else {
        console.warn(`[STATIC] Built frontend not found at ${FRONTEND_DIST_DIR}. Run "npm run build:all" to serve the UI from Express.`);
      }
      if (!process.env.JWT_SECRET) {
        console.warn('[WARN] JWT_SECRET is not set in config.env. Authentication tokens will fail until configured.');
      }
      if (!process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY || !process.env.VAPID_SUBJECT) {
        console.warn('[INFO] VAPID keys are not fully configured in config.env (Web Push notifications disabled until VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, and VAPID_SUBJECT are set).');
      } else {
        console.log('[INFO] Web Push VAPID configuration detected.');
      }
      if (!process.env.EMAIL_WEBHOOK_URL && !process.env.BREVO_API_KEY && !process.env.RESEND_API_KEY && !process.env.SMTP_USER) {
        console.warn('[INFO] Email OTP credentials are not configured in config.env (Email OTP disabled until set).');
      }
    });

    const shutdown = async (signal) => {
      console.log(`[SERVER] Received ${signal}. Shutting down gracefully...`);
      server.close(async () => {
        try {
          await pool.end();
        } catch (err) {
          console.error('[DB] Error closing pool:', err.message);
        }
        process.exit(0);
      });
    };

    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));
  } catch (err) {
    console.error('[SERVER] Failed to start:', err.message);
    process.exit(1);
  }
}

startServer();
