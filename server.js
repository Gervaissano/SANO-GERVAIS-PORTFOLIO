require('dotenv').config();
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const db = require('./db');
const auth = require('./auth');
const settings = require('./settings');
const { notifyAll } = require('./notify');

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  console.error('Set JWT_SECRET in .env (at least 32 random characters). See README.');
  process.exit(1);
}

const app = express();
const PORT = process.env.PORT || 3000;
app.set('trust proxy', 1);
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com', 'https://cdnjs.cloudflare.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com', 'https://cdnjs.cloudflare.com'],
      imgSrc: ["'self'", 'data:', 'https:'],
      mediaSrc: ["'self'"],
      connectSrc: ["'self'"],
      frameAncestors: ["'none'"]
    }
  }
}));
const extra = (process.env.CORS_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
app.use(cors({ origin: extra.length ? extra : false, credentials: false }));
app.use(express.json({ limit: '20kb' }));

const clean = (v, max) => String(v ?? '').trim().slice(0, max);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const contactLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many messages. Please try again in a few minutes.' }
});

// ===== Public API (what a website visitor can do) =====
app.get('/api/health', async (req, res) => {
  try { await db.query('SELECT 1 FROM dual'); res.json({ status: 'ok' }); }
  catch { res.status(503).json({ status: 'database unavailable' }); }
});
app.get('/api/public/settings', async (req, res, next) => { try { res.json(await settings.getPublic()); } catch (e) { next(e); } });

app.get('/api/projects', async (req, res, next) => {
  try {
    const r = await db.query(`SELECT id, title, description, image_url, link_url, tech FROM projects WHERE is_visible = 1 ORDER BY sort_order, id`);
    res.json(r.rows.map(p => ({ id: p.ID, title: p.TITLE, description: p.DESCRIPTION, imageUrl: p.IMAGE_URL, linkUrl: p.LINK_URL,
      tech: (p.TECH || '').split(',').map(t => t.trim()).filter(Boolean) })));
  } catch (e) { next(e); }
});
app.get('/api/skills', async (req, res, next) => {
  try {
    const r = await db.query('SELECT category, name, level_pct FROM skills ORDER BY sort_order, id');
    const g = {};
    r.rows.forEach(s => (g[s.CATEGORY] ||= []).push({ name: s.NAME, level: s.LEVEL_PCT }));
    res.json(g);
  } catch (e) { next(e); }
});

// Visitors can only do ONE write action: send a message.
app.post('/api/contact', contactLimiter, async (req, res, next) => {
  try {
    const { name, email, subject, message, website } = req.body || {};
    if (website) return res.status(201).json({ ok: true }); // honeypot
    const s = await settings.getAll();
    if (s.accepting_messages === 'false')
      return res.status(403).json({ error: `Messages are switched off right now. Please email ${s.contact_email} instead.` });
    const d = { n: clean(name, 100), e: clean(email, 150), s: clean(subject, 150), m: clean(message, 2000) };
    if (!d.n || !d.s || !d.m) return res.status(400).json({ error: 'Name, subject and message are required.' });
    if (!EMAIL_RE.test(d.e)) return res.status(400).json({ error: 'Please enter a valid email address.' });
    // 1) Save in Oracle (guaranteed copy, visible in the admin inbox)
    await db.query(`INSERT INTO contact_messages (full_name, email, subject, message, ip_address) VALUES (:n, :e, :s, :m, :ip)`,
      { ...d, ip: clean(req.ip, 64) });
    // 2) Alert the owner by email / Telegram (does not delay the visitor)
    notifyAll({ name: d.n, email: d.e, subject: d.s, message: d.m }, s);
    res.status(201).json({ ok: true });
  } catch (e) { next(e); }
});

// ===== Admin API (sign-in + role privileges enforced inside the router) =====
app.use('/api/admin', require('./routes/admin'));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// ===== Pages: /  (visitors)   /admin  (owner and staff) =====
app.get(['/admin', '/admin.html'], (req, res) => {
  res.set('X-Robots-Tag', 'noindex, nofollow');
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});
app.use(express.static(path.join(__dirname, 'public')));

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Something went wrong. Please try again later.' });
});

// Create the first owner account from .env if there are no admin users yet.
async function ensureOwner() {
  const n = (await db.query('SELECT COUNT(*) AS n FROM admin_users')).rows[0].N;
  if (n > 0) return;
  const { OWNER_USERNAME: u, OWNER_PASSWORD: p, OWNER_EMAIL: e } = process.env;
  if (!u || !p || p.length < 10) {
    console.warn('No admin users yet. Set OWNER_USERNAME and OWNER_PASSWORD (10+ chars) in .env and restart.');
    return;
  }
  await db.query(`INSERT INTO admin_users (username, display_name, email, password_hash, user_role)
                  VALUES (:u, :d, :e, :h, 'owner')`,
    { u: u.toLowerCase(), d: 'Owner', e: e || '', h: await auth.hashPassword(p) });
  console.log(`Owner account "${u.toLowerCase()}" created. You can now remove OWNER_PASSWORD from .env.`);
}

db.init()
  .then(ensureOwner)
  .then(() => {
    const server = app.listen(PORT, () => console.log(`Portfolio: http://localhost:${PORT}   Admin: http://localhost:${PORT}/admin`));
    const stop = async () => { server.close(); await db.close(); process.exit(0); };
    process.on('SIGINT', stop); process.on('SIGTERM', stop);
  })
  .catch(err => {
    console.error('Startup failed:', err.message);
    if (/ORA-00942/.test(err.message)) console.error('A table is missing. Run schema.sql, then schema_admin.sql.');
    process.exit(1);
  });
