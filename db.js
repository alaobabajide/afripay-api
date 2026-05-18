require('dotenv').config();
const { Pool } = require('pg');

const sslMode = process.env.PGSSLMODE;
module.exports = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: sslMode === 'disable' ? false : { rejectUnauthorized: false },
});
