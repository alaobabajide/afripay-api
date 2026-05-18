const router = require('express').Router();
const pool = require('../db');
const adminAuth = require('../middleware/auth').admin;

// GET /api/dashboard/stats
router.get('/stats', adminAuth, async (req, res) => {
  const [users, txStats, billStats, activeToday] = await Promise.all([
    pool.query(`SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE is_active) AS active FROM users`),
    pool.query(
      `SELECT COUNT(*) AS count, COALESCE(SUM(amount),0) AS volume
       FROM transactions WHERE type = 'transfer' AND status = 'completed'`
    ),
    pool.query(
      `SELECT COUNT(*) AS count, COALESCE(SUM(amount),0) AS volume
       FROM transactions WHERE type = 'bill' AND status = 'completed'`
    ),
    pool.query(
      `SELECT COUNT(DISTINCT sender_id) AS count FROM transactions
       WHERE created_at >= NOW() - INTERVAL '24 hours'`
    ),
  ]);

  res.json({
    total_users: parseInt(users.rows[0].total),
    active_users: parseInt(users.rows[0].active),
    active_today: parseInt(activeToday.rows[0].count),
    total_transfers: parseInt(txStats.rows[0].count),
    transfer_volume: parseFloat(txStats.rows[0].volume),
    total_bills: parseInt(billStats.rows[0].count),
    bill_volume: parseFloat(billStats.rows[0].volume),
  });
});

// GET /api/dashboard/chart  — daily volumes for the last 30 days
router.get('/chart', adminAuth, async (req, res) => {
  const { rows } = await pool.query(
    `SELECT DATE(created_at) AS date,
       COUNT(*) AS tx_count,
       COALESCE(SUM(amount), 0) AS volume
     FROM transactions
     WHERE created_at >= NOW() - INTERVAL '30 days' AND status = 'completed'
     GROUP BY DATE(created_at)
     ORDER BY date ASC`
  );
  res.json(rows);
});

// GET /api/dashboard/recent-transactions
router.get('/recent-transactions', adminAuth, async (req, res) => {
  const { rows } = await pool.query(
    `SELECT t.*,
       s.name AS sender_name,
       r.name AS recipient_name
     FROM transactions t
     LEFT JOIN users s ON s.id = t.sender_id
     LEFT JOIN users r ON r.id = t.recipient_id
     ORDER BY t.created_at DESC LIMIT 10`
  );
  res.json(rows);
});

// GET /api/dashboard/recent-users
router.get('/recent-users', adminAuth, async (req, res) => {
  const { rows } = await pool.query(
    `SELECT id, name, username, phone, kyc_tier, balance, created_at
     FROM users ORDER BY created_at DESC LIMIT 10`
  );
  res.json(rows);
});

module.exports = router;
