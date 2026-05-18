const router = require('express').Router();
const pool = require('../db');
const adminAuth = require('../middleware/auth').admin;

// GET /api/admin/users
router.get('/users', adminAuth, async (req, res) => {
  const { limit = 50, offset = 0, search, kyc_tier, is_active } = req.query;
  let where = 'WHERE 1=1';
  const params = [];
  let i = 1;

  if (search) {
    where += ` AND (name ILIKE $${i} OR username ILIKE $${i} OR phone ILIKE $${i})`;
    params.push(`%${search}%`);
    i++;
  }
  if (kyc_tier) { where += ` AND kyc_tier = $${i++}`; params.push(kyc_tier); }
  if (is_active !== undefined) { where += ` AND is_active = $${i++}`; params.push(is_active === 'true'); }

  params.push(limit, offset);
  const { rows } = await pool.query(
    `SELECT id, phone, name, username, account_number, balance, kyc_tier, is_active, created_at
     FROM users ${where} ORDER BY created_at DESC LIMIT $${i} OFFSET $${i + 1}`,
    params
  );

  const { rows: [{ count }] } = await pool.query(
    `SELECT COUNT(*) FROM users ${where}`,
    params.slice(0, -2)
  );

  res.json({ users: rows, total: parseInt(count) });
});

// GET /api/admin/users/:id
router.get('/users/:id', adminAuth, async (req, res) => {
  const { rows } = await pool.query(
    `SELECT id, phone, name, username, account_number, balance, kyc_tier, is_active, created_at
     FROM users WHERE id = $1`,
    [req.params.id]
  );
  if (!rows.length) return res.status(404).json({ error: 'User not found' });
  res.json(rows[0]);
});

// PATCH /api/admin/users/:id/kyc
router.patch('/users/:id/kyc', adminAuth, async (req, res) => {
  const { kyc_tier } = req.body;
  if (!kyc_tier) return res.status(400).json({ error: 'kyc_tier required' });

  const { rows } = await pool.query(
    `UPDATE users SET kyc_tier = $1 WHERE id = $2
     RETURNING id, name, username, kyc_tier`,
    [kyc_tier, req.params.id]
  );
  if (!rows.length) return res.status(404).json({ error: 'User not found' });
  res.json(rows[0]);
});

// PATCH /api/admin/users/:id/suspend
router.patch('/users/:id/suspend', adminAuth, async (req, res) => {
  const { is_active } = req.body;
  const { rows } = await pool.query(
    `UPDATE users SET is_active = $1 WHERE id = $2
     RETURNING id, name, username, is_active`,
    [is_active !== false, req.params.id]
  );
  if (!rows.length) return res.status(404).json({ error: 'User not found' });
  res.json(rows[0]);
});

// GET /api/admin/transactions
router.get('/transactions', adminAuth, async (req, res) => {
  const { limit = 50, offset = 0, type, status } = req.query;
  let where = 'WHERE 1=1';
  const params = [];
  let i = 1;

  if (type) { where += ` AND t.type = $${i++}`; params.push(type); }
  if (status) { where += ` AND t.status = $${i++}`; params.push(status); }

  params.push(limit, offset);
  const { rows } = await pool.query(
    `SELECT t.*,
       s.name AS sender_name, s.username AS sender_username,
       r.name AS recipient_name, r.username AS recipient_username
     FROM transactions t
     LEFT JOIN users s ON s.id = t.sender_id
     LEFT JOIN users r ON r.id = t.recipient_id
     ${where} ORDER BY t.created_at DESC LIMIT $${i} OFFSET $${i + 1}`,
    params
  );

  const { rows: [{ count }] } = await pool.query(
    `SELECT COUNT(*) FROM transactions t ${where}`,
    params.slice(0, -2)
  );

  res.json({ transactions: rows, total: parseInt(count) });
});

// PATCH /api/admin/transactions/:id/status
router.patch('/transactions/:id/status', adminAuth, async (req, res) => {
  const { status } = req.body;
  if (!status) return res.status(400).json({ error: 'status required' });

  const { rows } = await pool.query(
    `UPDATE transactions SET status = $1 WHERE id = $2 RETURNING *`,
    [status, req.params.id]
  );
  if (!rows.length) return res.status(404).json({ error: 'Transaction not found' });
  res.json(rows[0]);
});

module.exports = router;
