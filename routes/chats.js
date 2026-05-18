const router = require('express').Router();
const { v4: uuid } = require('uuid');
const pool = require('../db');
const auth = require('../middleware/auth');

// GET /api/chats  — list conversations for current user
router.get('/', auth, async (req, res) => {
  const { rows } = await pool.query(
    `SELECT
       c.id, c.type, c.name,
       m.content AS last_message, m.type AS last_message_type, m.amount AS last_amount,
       m.created_at AS last_message_at,
       (SELECT COUNT(*) FROM messages msg
        WHERE msg.conversation_id = c.id AND msg.sender_id != $1 AND msg.is_read = false) AS unread_count,
       CASE WHEN c.type = 'direct' THEN
         (SELECT u.name FROM conversation_members cm2
          JOIN users u ON u.id = cm2.user_id
          WHERE cm2.conversation_id = c.id AND cm2.user_id != $1 LIMIT 1)
       ELSE c.name END AS display_name,
       CASE WHEN c.type = 'direct' THEN
         (SELECT u.username FROM conversation_members cm2
          JOIN users u ON u.id = cm2.user_id
          WHERE cm2.conversation_id = c.id AND cm2.user_id != $1 LIMIT 1)
       ELSE NULL END AS other_username
     FROM conversations c
     JOIN conversation_members cm ON cm.conversation_id = c.id AND cm.user_id = $1
     LEFT JOIN LATERAL (
       SELECT content, type, amount, created_at FROM messages
       WHERE conversation_id = c.id ORDER BY created_at DESC LIMIT 1
     ) m ON true
     ORDER BY COALESCE(m.created_at, c.created_at) DESC`,
    [req.user.id]
  );
  res.json(rows);
});

// POST /api/chats/direct  — start or find a direct conversation
router.post('/direct', auth, async (req, res) => {
  const { user_id } = req.body;
  if (!user_id) return res.status(400).json({ error: 'user_id required' });

  const { rows: existing } = await pool.query(
    `SELECT c.id FROM conversations c
     JOIN conversation_members cm1 ON cm1.conversation_id = c.id AND cm1.user_id = $1
     JOIN conversation_members cm2 ON cm2.conversation_id = c.id AND cm2.user_id = $2
     WHERE c.type = 'direct' LIMIT 1`,
    [req.user.id, user_id]
  );

  if (existing.length) return res.json({ id: existing[0].id });

  const convId = uuid();
  await pool.query(`INSERT INTO conversations (id, type) VALUES ($1, 'direct')`, [convId]);
  await pool.query(
    `INSERT INTO conversation_members (id, conversation_id, user_id) VALUES ($1,$2,$3),($4,$2,$5)`,
    [uuid(), convId, req.user.id, uuid(), user_id]
  );
  res.json({ id: convId });
});

// POST /api/chats/group
router.post('/group', auth, async (req, res) => {
  const { name, member_ids } = req.body;
  if (!name || !member_ids?.length) return res.status(400).json({ error: 'name and member_ids required' });

  const convId = uuid();
  await pool.query(`INSERT INTO conversations (id, type, name) VALUES ($1,'group',$2)`, [convId, name]);

  const allMembers = [...new Set([req.user.id, ...member_ids])];
  for (const uid of allMembers) {
    await pool.query(
      `INSERT INTO conversation_members (id, conversation_id, user_id) VALUES ($1,$2,$3)`,
      [uuid(), convId, uid]
    );
  }
  res.json({ id: convId });
});

// GET /api/chats/:id/messages
router.get('/:id/messages', auth, async (req, res) => {
  const member = await pool.query(
    `SELECT 1 FROM conversation_members WHERE conversation_id=$1 AND user_id=$2`,
    [req.params.id, req.user.id]
  );
  if (!member.rows.length) return res.status(403).json({ error: 'Not a member' });

  const { rows } = await pool.query(
    `SELECT m.*, u.name AS sender_name, u.username AS sender_username
     FROM messages m JOIN users u ON u.id = m.sender_id
     WHERE m.conversation_id = $1 ORDER BY m.created_at ASC LIMIT 100`,
    [req.params.id]
  );

  await pool.query(
    `UPDATE messages SET is_read = true
     WHERE conversation_id = $1 AND sender_id != $2 AND is_read = false`,
    [req.params.id, req.user.id]
  );

  res.json(rows);
});

// POST /api/chats/:id/messages
router.post('/:id/messages', auth, async (req, res) => {
  const { type = 'text', content, amount } = req.body;
  const member = await pool.query(
    `SELECT 1 FROM conversation_members WHERE conversation_id=$1 AND user_id=$2`,
    [req.params.id, req.user.id]
  );
  if (!member.rows.length) return res.status(403).json({ error: 'Not a member' });
  if (type === 'text' && !content) return res.status(400).json({ error: 'content required' });

  const { rows } = await pool.query(
    `INSERT INTO messages (id, conversation_id, sender_id, type, content, amount)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [uuid(), req.params.id, req.user.id, type, content || null, amount || null]
  );
  res.json(rows[0]);
});

module.exports = router;
