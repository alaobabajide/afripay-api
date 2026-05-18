const router = require('express').Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { v4: uuid } = require('uuid');
const pool = require('../db');

function sign(payload) {
  return jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: '30d' });
}

function generateAccountNumber() {
  return '0' + Math.floor(Math.random() * 9000000000 + 1000000000).toString();
}

// POST /api/auth/send-otp
router.post('/send-otp', async (req, res) => {
  try {
    const { phone } = req.body;
    if (!phone) return res.status(400).json({ error: 'Phone number required' });

    const cleaned = phone.replace(/\D/g, '');
    const code = Math.floor(100000 + Math.random() * 900000).toString();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await pool.query(
      `INSERT INTO otp_codes (phone, code, expires_at)
       VALUES ($1, $2, $3)
       ON CONFLICT (phone) DO UPDATE SET code = $2, expires_at = $3, used = false`,
      [cleaned, code, expiresAt]
    );

    // In production this would send via Termii/Africa's Talking
    // Returning code in response for development/testing
    res.json({ message: 'OTP sent', otp: code, phone: cleaned });
  } catch (e) {
    console.error('/send-otp error:', e.message);
    res.status(500).json({ error: e.message });
  }
});

// POST /api/auth/verify-otp
router.post('/verify-otp', async (req, res) => {
  try {
    const { phone, code } = req.body;
    if (!phone || !code) return res.status(400).json({ error: 'Phone and code required' });

    const cleaned = phone.replace(/\D/g, '');
    const { rows } = await pool.query(
      `SELECT * FROM otp_codes WHERE phone = $1 AND code = $2 AND used = false AND expires_at > NOW()`,
      [cleaned, code]
    );

    if (!rows.length) return res.status(400).json({ error: 'Invalid or expired OTP' });

    await pool.query(`UPDATE otp_codes SET used = true WHERE phone = $1`, [cleaned]);

    const { rows: users } = await pool.query(`SELECT * FROM users WHERE phone = $1`, [cleaned]);
    const existing = users[0];

    if (existing) {
      return res.json({
        token: sign({ id: existing.id, phone: existing.phone }),
        user: sanitize(existing),
        isNewUser: false,
      });
    }

    res.json({ phone: cleaned, isNewUser: true, message: 'OTP verified — proceed to setup' });
  } catch (e) {
    console.error('/verify-otp error:', e.message);
    res.status(500).json({ error: e.message });
  }
});

// POST /api/auth/check-phone  — tells client whether account exists
router.post('/check-phone', async (req, res) => {
  try {
    const { phone } = req.body;
    if (!phone) return res.status(400).json({ error: 'Phone required' });
    const cleaned = phone.replace(/\D/g, '');
    const { rows } = await pool.query(`SELECT id FROM users WHERE phone = $1`, [cleaned]);
    res.json({ exists: rows.length > 0 });
  } catch (e) {
    console.error('/check-phone error:', e.message);
    res.status(500).json({ error: e.message });
  }
});

// POST /api/auth/setup
router.post('/setup', async (req, res) => {
  try {
    const { phone, name, username, pin } = req.body;
    if (!phone || !name || !username || !pin) {
      return res.status(400).json({ error: 'phone, name, username and pin are required' });
    }

    const cleaned = phone.replace(/\D/g, '');

    const { rows: existing } = await pool.query(
      `SELECT id FROM users WHERE username = $1`, [username.toLowerCase()]
    );
    if (existing.length) return res.status(400).json({ error: 'Username already taken' });

    const pinHash = await bcrypt.hash(pin, 10);
    const accountNumber = generateAccountNumber();

    const { rows } = await pool.query(
      `INSERT INTO users (id, phone, name, username, pin_hash, account_number, balance, kyc_tier)
       VALUES ($1, $2, $3, $4, $5, $6, 0, 'Tier 1')
       RETURNING *`,
      [uuid(), cleaned, name.trim(), username.toLowerCase().trim(), pinHash, accountNumber]
    );

    const user = rows[0];
    res.json({ token: sign({ id: user.id, phone: user.phone }), user: sanitize(user) });
  } catch (e) {
    console.error('/setup error:', e.message);
    res.status(500).json({ error: e.message });
  }
});

// POST /api/auth/login  (PIN login for returning users)
router.post('/login', async (req, res) => {
  try {
    const { phone, pin } = req.body;
    if (!phone || !pin) return res.status(400).json({ error: 'Phone and PIN required' });

    const { rows } = await pool.query(`SELECT * FROM users WHERE phone = $1`, [phone.replace(/\D/g, '')]);
    if (!rows.length) return res.status(404).json({ error: 'User not found' });

    const user = rows[0];
    if (!user.is_active) return res.status(403).json({ error: 'Account suspended' });

    const ok = await bcrypt.compare(pin, user.pin_hash);
    if (!ok) return res.status(401).json({ error: 'Incorrect PIN' });

    res.json({ token: sign({ id: user.id, phone: user.phone }), user: sanitize(user) });
  } catch (e) {
    console.error('/login error:', e.message);
    res.status(500).json({ error: e.message });
  }
});

// POST /api/auth/admin-login
router.post('/admin-login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ error: 'Email and password required' });

    const { rows } = await pool.query(`SELECT * FROM admin_users WHERE email = $1`, [email.toLowerCase()]);
    if (!rows.length) return res.status(401).json({ error: 'Invalid credentials' });

    const admin = rows[0];
    const ok = await bcrypt.compare(password, admin.password_hash);
    if (!ok) return res.status(401).json({ error: 'Invalid credentials' });

    res.json({
      token: sign({ id: admin.id, email: admin.email, isAdmin: true, role: admin.role }),
      admin: { id: admin.id, email: admin.email, full_name: admin.full_name, role: admin.role },
    });
  } catch (e) {
    console.error('/admin-login error:', e.message);
    res.status(500).json({ error: e.message });
  }
});

function sanitize(u) {
  const { pin_hash, ...rest } = u;
  return rest;
}

module.exports = router;
