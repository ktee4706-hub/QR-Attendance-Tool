const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '..', 'config.env') });

const { connectDatabase, initSchema, pool } = require('./index');

async function migrate() {
  try {
    await connectDatabase();
    await initSchema();
    console.log('[MIGRATE] Schema migration complete.');
  } catch (err) {
    console.error('[MIGRATE] Failed:', err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

migrate();
