const router = require('express').Router();
const { v4: uuid } = require('uuid');
const pool = require('../db');
const auth = require('../middleware/auth');

// GET /api/notifications
router.get('/', auth, async (req, res) => {
  const { limit = 30, offset = 0 } = req.query;
  const { rows } = await pool.query(
    `SELECT * FROM notifications WHERE user_id = $1
     ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
    [req.user.id, limit, offset]
  );
  res.json(rows);
});

// GET /api/notifications/unread-count
router.get('/unread-count', auth, async (req, res) => {
  const { rows } = await pool.query(
    `SELECT COUNT(*) AS count FROM notifications WHERE user_id = $1 AND is_read = false`,
    [req.user.id]
  );
  res.json({ count: parseInt(rows[0].count) });
});

// PATCH /api/notifications/:id/read
router.patch('/:id/read', auth, async (req, res) => {
  await pool.query(
    `UPDATE notifications SET is_read = true WHERE id = $1 AND user_id = $2`,
    [req.params.id, req.user.id]
  );
  res.json({ success: true });
});

// PATCH /api/notifications/read-all
router.patch('/read-all', auth, async (req, res) => {
  await pool.query(
    `UPDATE notifications SET is_read = true WHERE user_id = $1 AND is_read = false`,
    [req.user.id]
  );
  res.json({ success: true });
});

// POST /api/notifications/broadcast  — admin only
const adminAuth = require('../middleware/auth').admin;
router.post('/broadcast', adminAuth, async (req, res) => {
  const { user_id, type, title, body } = req.body;
  if (!user_id || !title) return res.status(400).json({ error: 'user_id and title required' });

  const { rows } = await pool.query(
    `INSERT INTO notifications (id, user_id, type, title, body)
     VALUES ($1,$2,$3,$4,$5) RETURNING *`,
    [uuid(), user_id, type || 'info', title, body || null]
  );
  res.json(rows[0]);
});

module.exports = router;
