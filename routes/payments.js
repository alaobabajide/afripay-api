const router = require('express').Router();
const { v4: uuid } = require('uuid');
const pool = require('../db');
const auth = require('../middleware/auth');

function ref() {
  return 'APY-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7).toUpperCase();
}

// POST /api/payments/send
router.post('/send', auth, async (req, res) => {
  const { recipient_id, amount, note, conversation_id } = req.body;
  if (!recipient_id || !amount) return res.status(400).json({ error: 'recipient_id and amount required' });

  const amt = parseFloat(amount);
  if (isNaN(amt) || amt < 100) return res.status(400).json({ error: 'Minimum transfer is ₦100' });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows: [sender] } = await client.query(
      `SELECT id, balance FROM users WHERE id = $1 FOR UPDATE`, [req.user.id]
    );
    if (!sender) throw new Error('Sender not found');
    if (parseFloat(sender.balance) < amt) throw new Error('Insufficient balance');

    const { rows: [recipient] } = await client.query(
      `SELECT id, name FROM users WHERE id = $1`, [recipient_id]
    );
    if (!recipient) throw new Error('Recipient not found');

    await client.query(`UPDATE users SET balance = balance - $1 WHERE id = $2`, [amt, req.user.id]);
    await client.query(`UPDATE users SET balance = balance + $1 WHERE id = $2`, [amt, recipient_id]);

    const txRef = ref();
    const { rows: [tx] } = await client.query(
      `INSERT INTO transactions (id, reference, sender_id, recipient_id, amount, fee, type, status, note)
       VALUES ($1,$2,$3,$4,$5,0,'transfer','completed',$6) RETURNING *`,
      [uuid(), txRef, req.user.id, recipient_id, amt, note || null]
    );

    // Create a money message in conversation if provided
    if (conversation_id) {
      await client.query(
        `INSERT INTO messages (id, conversation_id, sender_id, type, content, amount)
         VALUES ($1,$2,$3,'money',$4,$5)`,
        [uuid(), conversation_id, req.user.id, note || `Sent ₦${amt.toLocaleString()}`, amt]
      );
    }

    // Create notifications for both parties
    await client.query(
      `INSERT INTO notifications (id, user_id, type, title, body)
       VALUES ($1,$2,'payment','Payment Sent','You sent ₦${amt.toLocaleString()} to ${recipient.name}')`,
      [uuid(), req.user.id]
    );
    await client.query(
      `INSERT INTO notifications (id, user_id, type, title, body)
       VALUES ($1,$2,'payment','Payment Received','You received ₦${amt.toLocaleString()}')`,
      [uuid(), recipient_id]
    );

    await client.query('COMMIT');
    res.json({ success: true, transaction: tx, reference: txRef });
  } catch (e) {
    await client.query('ROLLBACK');
    res.status(400).json({ error: e.message });
  } finally {
    client.release();
  }
});

// GET /api/payments/history
router.get('/history', auth, async (req, res) => {
  const { limit = 20, offset = 0 } = req.query;
  const { rows } = await pool.query(
    `SELECT t.*,
       s.name AS sender_name, s.username AS sender_username,
       r.name AS recipient_name, r.username AS recipient_username
     FROM transactions t
     LEFT JOIN users s ON s.id = t.sender_id
     LEFT JOIN users r ON r.id = t.recipient_id
     WHERE t.sender_id = $1 OR t.recipient_id = $1
     ORDER BY t.created_at DESC LIMIT $2 OFFSET $3`,
    [req.user.id, limit, offset]
  );
  res.json(rows);
});

// POST /api/payments/bill  — pay a bill
router.post('/bill', auth, async (req, res) => {
  const { type, provider, amount, account_number, note } = req.body;
  if (!type || !amount) return res.status(400).json({ error: 'type and amount required' });

  const amt = parseFloat(amount);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: [user] } = await client.query(
      `SELECT balance FROM users WHERE id = $1 FOR UPDATE`, [req.user.id]
    );
    if (parseFloat(user.balance) < amt) throw new Error('Insufficient balance');

    await client.query(`UPDATE users SET balance = balance - $1 WHERE id = $2`, [amt, req.user.id]);

    const { rows: [tx] } = await client.query(
      `INSERT INTO transactions (id, reference, sender_id, amount, fee, type, status, note, metadata)
       VALUES ($1,$2,$3,$4,0,'bill','completed',$5,$6) RETURNING *`,
      [uuid(), ref(), req.user.id, amt, note || `${type} payment`,
       JSON.stringify({ provider, account_number })]
    );

    await client.query(
      `INSERT INTO notifications (id, user_id, type, title, body)
       VALUES ($1,$2,'bill','Bill Paid','${type} ₦${amt.toLocaleString()} paid successfully')`,
      [uuid(), req.user.id]
    );

    await client.query('COMMIT');
    res.json({ success: true, transaction: tx });
  } catch (e) {
    await client.query('ROLLBACK');
    res.status(400).json({ error: e.message });
  } finally {
    client.release();
  }
});

module.exports = router;
