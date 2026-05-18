const router = require('express').Router();
const { v4: uuid } = require('uuid');
const pool = require('../db');
const auth = require('../middleware/auth');
const adminAuth = require('../middleware/auth').admin;

// GET /api/programs  — list active mini programs
router.get('/', auth, async (req, res) => {
  const { category } = req.query;
  let query = `SELECT * FROM programs WHERE is_active = true`;
  const params = [];
  if (category) {
    query += ` AND category = $1`;
    params.push(category);
  }
  query += ` ORDER BY sort_order ASC, name ASC`;
  const { rows } = await pool.query(query, params);
  res.json(rows);
});

// GET /api/programs/:id
router.get('/:id', auth, async (req, res) => {
  const { rows } = await pool.query(
    `SELECT * FROM programs WHERE id = $1 AND is_active = true`,
    [req.params.id]
  );
  if (!rows.length) return res.status(404).json({ error: 'Program not found' });
  res.json(rows[0]);
});

// POST /api/programs  — admin only
router.post('/', adminAuth, async (req, res) => {
  const { name, description, category, icon_url, color, url, sort_order } = req.body;
  if (!name || !category) return res.status(400).json({ error: 'name and category required' });

  const { rows } = await pool.query(
    `INSERT INTO programs (id, name, description, category, icon_url, color, url, sort_order)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [uuid(), name, description || null, category, icon_url || null, color || '#5632F0',
     url || null, sort_order || 0]
  );
  res.json(rows[0]);
});

// PATCH /api/programs/:id  — admin only
router.patch('/:id', adminAuth, async (req, res) => {
  const allowed = ['name', 'description', 'category', 'icon_url', 'color', 'url', 'sort_order', 'is_active'];
  const fields = [];
  const vals = [];
  let i = 1;

  for (const key of allowed) {
    if (req.body[key] !== undefined) {
      fields.push(`${key} = $${i++}`);
      vals.push(req.body[key]);
    }
  }
  if (!fields.length) return res.status(400).json({ error: 'Nothing to update' });

  vals.push(req.params.id);
  const { rows } = await pool.query(
    `UPDATE programs SET ${fields.join(', ')}, updated_at = NOW() WHERE id = $${i} RETURNING *`,
    vals
  );
  if (!rows.length) return res.status(404).json({ error: 'Program not found' });
  res.json(rows[0]);
});

// DELETE /api/programs/:id  — admin only
router.delete('/:id', adminAuth, async (req, res) => {
  await pool.query(`UPDATE programs SET is_active = false WHERE id = $1`, [req.params.id]);
  res.json({ success: true });
});

module.exports = router;
