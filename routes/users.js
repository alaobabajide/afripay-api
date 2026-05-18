const router = require('express').Router();
const { v4: uuid } = require('uuid');
const pool = require('../db');
const auth = require('../middleware/auth');

// GET /api/users/me
router.get('/me', auth, async (req, res) => {
  const { rows } = await pool.query(
    `SELECT id, phone, name, username, account_number, balance, kyc_tier, is_active, created_at
     FROM users WHERE id = $1`, [req.user.id]
  );
  if (!rows.length) return res.status(404).json({ error: 'User not found' });
  res.json(rows[0]);
});

// PATCH /api/users/me
router.patch('/me', auth, async (req, res) => {
  const { name, username } = req.body;
  const fields = [];
  const vals = [];
  let i = 1;
  if (name) { fields.push(`name = $${i++}`); vals.push(name.trim()); }
  if (username) { fields.push(`username = $${i++}`); vals.push(username.toLowerCase().trim()); }
  if (!fields.length) return res.status(400).json({ error: 'Nothing to update' });
  vals.push(req.user.id);
  const { rows } = await pool.query(
    `UPDATE users SET ${fields.join(', ')} WHERE id = $${i} RETURNING id, phone, name, username, account_number, balance, kyc_tier`,
    vals
  );
  res.json(rows[0]);
});

// GET /api/users/search?q=
router.get('/search', auth, async (req, res) => {
  const { q } = req.query;
  if (!q || q.length < 2) return res.json([]);
  const { rows } = await pool.query(
    `SELECT id, name, username, account_number FROM users
     WHERE (username ILIKE $1 OR name ILIKE $1 OR phone = $2) AND id != $3
     LIMIT 10`,
    [`%${q}%`, q.replace(/\D/g, ''), req.user.id]
  );
  res.json(rows);
});

// GET /api/users/contacts
router.get('/contacts', auth, async (req, res) => {
  const { rows } = await pool.query(
    `SELECT u.id, u.name, u.username, u.account_number
     FROM contacts c JOIN users u ON u.id = c.contact_id
     WHERE c.user_id = $1 ORDER BY u.name`,
    [req.user.id]
  );
  res.json(rows);
});

// POST /api/users/contacts
router.post('/contacts', auth, async (req, res) => {
  const { contact_id } = req.body;
  if (!contact_id) return res.status(400).json({ error: 'contact_id required' });
  if (contact_id === req.user.id) return res.status(400).json({ error: 'Cannot add yourself' });

  await pool.query(
    `INSERT INTO contacts (id, user_id, contact_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
    [uuid(), req.user.id, contact_id]
  );
  res.json({ success: true });
});

module.exports = router;
