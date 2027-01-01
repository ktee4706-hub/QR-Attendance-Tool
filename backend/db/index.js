const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

const connectionString = process.env.DATABASE_URL;

const shouldUseSsl = () => {
  if (process.env.DATABASE_SSL === 'true') return { rejectUnauthorized: false };
  if (process.env.DATABASE_SSL === 'false') return false;
  if (!connectionString) return false;
  const isLocal =
    connectionString.includes('localhost') ||
    connectionString.includes('127.0.0.1');
  if (!isLocal && process.env.NODE_ENV === 'production') {
    return { rejectUnauthorized: false };
  }
  return false;
};

const pool = new Pool({
  connectionString,
  ssl: shouldUseSsl(),
  max: 15,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
});

pool.on('error', (err) => {
  console.error('[DB] Unexpected pool error:', err.message);
});

async function connectDatabase() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not set in config.env. Please configure your PostgreSQL connection string.');
  }
  const client = await pool.connect();
  try {
    await client.query('SELECT 1');
    console.log('[DB] Connected to PostgreSQL successfully.');
  } finally {
    client.release();
  }
}

async function initSchema() {
  const schemaPath = path.resolve(__dirname, 'schema.sql');
  const sql = fs.readFileSync(schemaPath, 'utf8');
  await pool.query(sql);
  console.log('[DB] Database schema verified (no seed/dummy data inserted).');
}

module.exports = {
  pool,
  connectDatabase,
  initSchema,
};
