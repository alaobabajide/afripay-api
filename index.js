require('dotenv').config();
const express = require('express');
const cors = require('cors');
const pool = require('./db');

const app = express();
app.use(cors());
app.use(express.json());

// Routes
app.use('/api/auth', require('./routes/auth'));
app.use('/api/users', require('./routes/users'));
app.use('/api/chats', require('./routes/chats'));
app.use('/api/payments', require('./routes/payments'));
app.use('/api/notifications', require('./routes/notifications'));
app.use('/api/programs', require('./routes/programs'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api/dashboard', require('./routes/dashboard'));

app.get('/health', (req, res) => res.json({ status: 'ok', ts: new Date() }));

async function migrate() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id UUID PRIMARY KEY,
      phone VARCHAR(20) UNIQUE NOT NULL,
      name VARCHAR(100) NOT NULL,
      username VARCHAR(50) UNIQUE NOT NULL,
      pin_hash TEXT NOT NULL,
      account_number VARCHAR(20) UNIQUE NOT NULL,
      balance NUMERIC(15,2) DEFAULT 0,
      kyc_tier VARCHAR(20) DEFAULT 'Tier 1',
      is_active BOOLEAN DEFAULT true,
      avatar_url TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS admin_users (
      id UUID PRIMARY KEY,
      email VARCHAR(100) UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      full_name VARCHAR(100),
      role VARCHAR(20) DEFAULT 'support',
      is_active BOOLEAN DEFAULT true,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS otp_codes (
      phone VARCHAR(20) PRIMARY KEY,
      code VARCHAR(10) NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL,
      used BOOLEAN DEFAULT false
    );

    CREATE TABLE IF NOT EXISTS contacts (
      id UUID PRIMARY KEY,
      user_id UUID REFERENCES users(id) ON DELETE CASCADE,
      contact_id UUID REFERENCES users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(user_id, contact_id)
    );

    CREATE TABLE IF NOT EXISTS conversations (
      id UUID PRIMARY KEY,
      type VARCHAR(20) DEFAULT 'direct',
      name VARCHAR(100),
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS conversation_members (
      id UUID PRIMARY KEY,
      conversation_id UUID REFERENCES conversations(id) ON DELETE CASCADE,
      user_id UUID REFERENCES users(id) ON DELETE CASCADE,
      joined_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(conversation_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS messages (
      id UUID PRIMARY KEY,
      conversation_id UUID REFERENCES conversations(id) ON DELETE CASCADE,
      sender_id UUID REFERENCES users(id),
      type VARCHAR(20) DEFAULT 'text',
      content TEXT,
      amount NUMERIC(15,2),
      is_read BOOLEAN DEFAULT false,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id UUID PRIMARY KEY,
      reference VARCHAR(50) UNIQUE NOT NULL,
      sender_id UUID REFERENCES users(id),
      recipient_id UUID REFERENCES users(id),
      amount NUMERIC(15,2) NOT NULL,
      fee NUMERIC(15,2) DEFAULT 0,
      type VARCHAR(20) NOT NULL,
      status VARCHAR(20) DEFAULT 'pending',
      note TEXT,
      metadata JSONB,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id UUID PRIMARY KEY,
      user_id UUID REFERENCES users(id) ON DELETE CASCADE,
      type VARCHAR(30) NOT NULL,
      title VARCHAR(100) NOT NULL,
      body TEXT,
      is_read BOOLEAN DEFAULT false,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS programs (
      id UUID PRIMARY KEY,
      name VARCHAR(100) NOT NULL,
      description TEXT,
      category VARCHAR(50) NOT NULL,
      icon_url TEXT,
      color VARCHAR(20) DEFAULT '#5632F0',
      url TEXT,
      sort_order INT DEFAULT 0,
      is_active BOOLEAN DEFAULT true,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_transactions_sender ON transactions(sender_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_transactions_recipient ON transactions(recipient_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at DESC);
  `);

  // Seed default mini programs if none exist
  const { rows } = await pool.query(`SELECT COUNT(*) FROM programs`);
  if (rows[0].count === '0') {
    const { v4: uuid } = require('uuid');
    const programs = [
      { name: 'Pay Bills', category: 'utilities', color: '#F59E0B', sort_order: 1 },
      { name: 'Buy Airtime', category: 'utilities', color: '#10B981', sort_order: 2 },
      { name: 'Buy Data', category: 'utilities', color: '#3B82F6', sort_order: 3 },
      { name: 'Cable TV', category: 'utilities', color: '#8B5CF6', sort_order: 4 },
      { name: 'Electricity', category: 'utilities', color: '#EF4444', sort_order: 5 },
      { name: 'Send Money', category: 'finance', color: '#5632F0', sort_order: 6 },
      { name: 'Savings', category: 'finance', color: '#0FC071', sort_order: 7 },
      { name: 'Loans', category: 'finance', color: '#F53A3A', sort_order: 8 },
    ];
    for (const p of programs) {
      await pool.query(
        `INSERT INTO programs (id, name, category, color, sort_order) VALUES ($1,$2,$3,$4,$5)`,
        [uuid(), p.name, p.category, p.color, p.sort_order]
      );
    }
    console.log('Seeded default programs');
  }

  // Seed first admin user if ADMIN_EMAIL and ADMIN_PASSWORD are set
  if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
    const { v4: uuid } = require('uuid');
    const bcrypt = require('bcryptjs');
    const { rows: admins } = await pool.query(`SELECT COUNT(*) FROM admin_users`);
    if (admins[0].count === '0') {
      const hash = await bcrypt.hash(process.env.ADMIN_PASSWORD, 10);
      await pool.query(
        `INSERT INTO admin_users (id, email, full_name, password_hash, role)
         VALUES ($1, $2, $3, $4, $5)`,
        [uuid(), process.env.ADMIN_EMAIL.toLowerCase(), 'AfriPay Admin', hash, 'superadmin']
      );
      console.log('Seeded admin user:', process.env.ADMIN_EMAIL);
    }
  }

  console.log('Database migration complete');
}

app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  console.error(err.message || err);
  res.status(500).json({ error: err.message || 'Internal server error' });
});

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled rejection:', reason);
});

const PORT = process.env.PORT || 4000;
migrate()
  .then(() => app.listen(PORT, () => console.log(`AfriPay API running on port ${PORT}`)))
  .catch(err => { console.error('Migration failed:', err); process.exit(1); });
