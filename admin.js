const express = require('express');
const rateLimit = require('express-rate-limit');
const db = require('../db');
const auth = require('../auth');
const settings = require('../settings');
const { notifyAll, channelsConfigured } = require('../notify');

const router = express.Router();
const A = auth.authenticate;
const ah = fn => (req, res, next) => fn(req, res).catch(next);
const bad = (res, msg) => res.status(400).json({ error: msg });
const str = (v, max) => String(v ?? '').trim().slice(0, max);
const int = (v, d = 0) => { const n = Number.parseInt(v, 10); return Number.isFinite(n) ? n : d; };
const flag = v => (v === true || v === 'true' || v === 1 || v === '1') ? 1 : 0;
const badUrl = u => /^\s*(javascript|data|vbscript):/i.test(u);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// ---------- Sign in / out ----------
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many sign-in attempts. Try again in 15 minutes.' }
});
router.post('/login', loginLimiter, ah(async (req, res) => {
  const username = str(req.body?.username, 40).toLowerCase();
  const password = String(req.body?.password || '');
  const r = await db.query('SELECT id, password_hash, is_active FROM admin_users WHERE username = :u', { u: username });
  const row = r.rows[0];
  const ok = await auth.verifyPassword(password, row ? row.PASSWORD_HASH : await auth.dummyHash());
  if (!row || !ok || !row.IS_ACTIVE) return res.status(401).json({ error: 'Wrong username or password.' });
  await db.query('UPDATE admin_users SET last_login = SYSTIMESTAMP WHERE id = :id', { id: row.ID });
  auth.setSession(res, row.ID);
  res.json({ ok: true });
}));
router.post('/logout', (req, res) => { auth.clearSession(res); res.json({ ok: true }); });
router.get('/me', A(), (req, res) => res.json({ user: req.user }));

router.post('/password', A(), ah(async (req, res) => {
  const current = String(req.body?.current || ''), next = String(req.body?.next || '');
  if (next.length < 10) return bad(res, 'New password must be at least 10 characters.');
  const r = await db.query('SELECT password_hash FROM admin_users WHERE id = :id', { id: req.user.id });
  if (!(await auth.verifyPassword(current, r.rows[0].PASSWORD_HASH))) return bad(res, 'Current password is wrong.');
  await db.query('UPDATE admin_users SET password_hash = :h WHERE id = :id', { h: await auth.hashPassword(next), id: req.user.id });
  res.json({ ok: true });
}));

// ---------- Messages ----------
router.get('/messages', A('messages.read'), ah(async (req, res) => {
  const where = req.query.filter === 'unread' ? 'WHERE is_read = 0' : '';
  const r = await db.query(
    `SELECT id, full_name, email, subject, message, is_read, created_at FROM contact_messages
      ${where} ORDER BY created_at DESC FETCH FIRST 200 ROWS ONLY`);
  const u = await db.query('SELECT COUNT(*) AS n FROM contact_messages WHERE is_read = 0');
  res.json({
    unread: u.rows[0].N,
    messages: r.rows.map(m => ({ id: m.ID, name: m.FULL_NAME, email: m.EMAIL, subject: m.SUBJECT,
      message: m.MESSAGE, read: !!m.IS_READ, createdAt: m.CREATED_AT }))
  });
}));
router.patch('/messages/:id', A('messages.manage'), ah(async (req, res) => {
  const r = await db.query('UPDATE contact_messages SET is_read = :r WHERE id = :id', { r: flag(req.body?.read), id: int(req.params.id, -1) });
  r.rowsAffected ? res.json({ ok: true }) : res.status(404).json({ error: 'Not found' });
}));
router.delete('/messages/:id', A('messages.manage'), ah(async (req, res) => {
  const r = await db.query('DELETE FROM contact_messages WHERE id = :id', { id: int(req.params.id, -1) });
  r.rowsAffected ? res.json({ ok: true }) : res.status(404).json({ error: 'Not found' });
}));

// ---------- Projects & skills (same CRUD shape) ----------
function crud(name, spec) {
  const cols = spec.fields.map(f => f.col);
  const binds = body => Object.fromEntries(spec.fields.map(f => [f.col, f.parse(body[f.key])]));
  const base = `/${name}`;
  router.get(base, A('content.manage'), ah(async (req, res) => {
    const r = await db.query(`SELECT id, ${cols.join(', ')} FROM ${spec.table} ORDER BY ${spec.order}`);
    res.json(r.rows.map(spec.toJson));
  }));
  router.post(base, A('content.manage'), ah(async (req, res) => {
    const err = spec.validate(req.body || {}); if (err) return bad(res, err);
    await db.query(`INSERT INTO ${spec.table} (${cols.join(', ')}) VALUES (${cols.map(c => ':' + c).join(', ')})`, binds(req.body));
    res.status(201).json({ ok: true });
  }));
  router.put(base + '/:id', A('content.manage'), ah(async (req, res) => {
    const err = spec.validate(req.body || {}); if (err) return bad(res, err);
    const r = await db.query(`UPDATE ${spec.table} SET ${cols.map(c => `${c} = :${c}`).join(', ')} WHERE id = :id`,
      { ...binds(req.body), id: int(req.params.id, -1) });
    r.rowsAffected ? res.json({ ok: true }) : res.status(404).json({ error: 'Not found' });
  }));
  router.delete(base + '/:id', A('content.manage'), ah(async (req, res) => {
    const r = await db.query(`DELETE FROM ${spec.table} WHERE id = :id`, { id: int(req.params.id, -1) });
    r.rowsAffected ? res.json({ ok: true }) : res.status(404).json({ error: 'Not found' });
  }));
}
crud('projects', {
  table: 'projects', order: 'sort_order, id',
  fields: [
    { key: 'title', col: 'title', parse: v => str(v, 120) },
    { key: 'description', col: 'description', parse: v => str(v, 400) },
    { key: 'imageUrl', col: 'image_url', parse: v => str(v, 400) },
    { key: 'linkUrl', col: 'link_url', parse: v => str(v, 400) },
    { key: 'tech', col: 'tech', parse: v => str(v, 200) },
    { key: 'sortOrder', col: 'sort_order', parse: v => int(v) },
    { key: 'isVisible', col: 'is_visible', parse: flag }
  ],
  validate: b => !str(b.title, 120) ? 'Title is required.' : !str(b.description, 400) ? 'Description is required.'
    : (badUrl(b.imageUrl || '') || badUrl(b.linkUrl || '')) ? 'That link is not allowed.' : null,
  toJson: p => ({ id: p.ID, title: p.TITLE, description: p.DESCRIPTION, imageUrl: p.IMAGE_URL || '', linkUrl: p.LINK_URL || '',
    tech: p.TECH || '', sortOrder: p.SORT_ORDER, isVisible: !!p.IS_VISIBLE })
});
crud('skills', {
  table: 'skills', order: 'sort_order, id',
  fields: [
    { key: 'category', col: 'category', parse: v => str(v, 60) },
    { key: 'name', col: 'name', parse: v => str(v, 80) },
    { key: 'level', col: 'level_pct', parse: v => Math.min(100, Math.max(0, int(v))) },
    { key: 'sortOrder', col: 'sort_order', parse: v => int(v) }
  ],
  validate: b => !str(b.category, 60) ? 'Category is required.' : !str(b.name, 80) ? 'Skill name is required.' : null,
  toJson: s => ({ id: s.ID, category: s.CATEGORY, name: s.NAME, level: s.LEVEL_PCT, sortOrder: s.SORT_ORDER })
});

// ---------- Settings (owner only) ----------
router.get('/settings', A('settings.manage'), ah(async (req, res) =>
  res.json({ settings: await settings.getAll(), channels: channelsConfigured() })));
router.put('/settings', A('settings.manage'), ah(async (req, res) => {
  const r = await settings.save(req.body || {});
  r.error ? bad(res, r.error) : res.json({ ok: true });
}));
router.post('/settings/test', A('settings.manage'), ah(async (req, res) => {
  const results = await notifyAll({ name: req.user.displayName, email: req.user.email || process.env.SMTP_USER || 'test@example.com',
    subject: 'Test notification', message: 'If you can read this, your portfolio notifications work.' }, await settings.getAll());
  res.json({ results });
}));

// ---------- Users & privileges (owner only) ----------
const roleOk = r => Object.keys(auth.ROLES).includes(r);
router.get('/users', A('users.manage'), ah(async (req, res) => {
  const r = await db.query('SELECT id, username, display_name, email, user_role, is_active, last_login FROM admin_users ORDER BY id');
  res.json(r.rows.map(u => ({ id: u.ID, username: u.USERNAME, displayName: u.DISPLAY_NAME, email: u.EMAIL || '',
    role: u.USER_ROLE, isActive: !!u.IS_ACTIVE, lastLogin: u.LAST_LOGIN })));
}));
router.post('/users', A('users.manage'), ah(async (req, res) => {
  const b = req.body || {};
  const username = str(b.username, 40).toLowerCase(), email = str(b.email, 150), password = String(b.password || '');
  if (!/^[a-z0-9_.-]{3,40}$/.test(username)) return bad(res, 'Username: 3-40 letters, numbers, . _ -');
  if (!str(b.displayName, 80)) return bad(res, 'Display name is required.');
  if (email && !EMAIL.test(email)) return bad(res, 'Invalid email address.');
  if (!roleOk(b.role)) return bad(res, 'Choose a valid role.');
  if (password.length < 10) return bad(res, 'Password must be at least 10 characters.');
  const dup = await db.query('SELECT 1 FROM admin_users WHERE username = :u', { u: username });
  if (dup.rows.length) return bad(res, 'That username is taken.');
  await db.query(`INSERT INTO admin_users (username, display_name, email, password_hash, user_role, is_active)
                  VALUES (:u, :d, :e, :h, :r, :a)`,
    { u: username, d: str(b.displayName, 80), e: email, h: await auth.hashPassword(password), r: b.role, a: flag(b.isActive ?? true) });
  res.status(201).json({ ok: true });
}));
router.put('/users/:id', A('users.manage'), ah(async (req, res) => {
  const id = int(req.params.id, -1), b = req.body || {};
  if (id === req.user.id) return bad(res, 'You cannot change your own role or status. Use My account for your password.');
  const email = str(b.email, 150);
  if (!str(b.displayName, 80)) return bad(res, 'Display name is required.');
  if (email && !EMAIL.test(email)) return bad(res, 'Invalid email address.');
  if (!roleOk(b.role)) return bad(res, 'Choose a valid role.');
  const r = await db.query('UPDATE admin_users SET display_name = :d, email = :e, user_role = :r, is_active = :a WHERE id = :id',
    { d: str(b.displayName, 80), e: email, r: b.role, a: flag(b.isActive), id });
  if (!r.rowsAffected) return res.status(404).json({ error: 'Not found' });
  if (b.password) {
    if (String(b.password).length < 10) return bad(res, 'Password must be at least 10 characters.');
    await db.query('UPDATE admin_users SET password_hash = :h WHERE id = :id', { h: await auth.hashPassword(String(b.password)), id });
  }
  res.json({ ok: true });
}));
router.delete('/users/:id', A('users.manage'), ah(async (req, res) => {
  const id = int(req.params.id, -1);
  if (id === req.user.id) return bad(res, 'You cannot delete your own account.');
  const r = await db.query('DELETE FROM admin_users WHERE id = :id', { id });
  r.rowsAffected ? res.json({ ok: true }) : res.status(404).json({ error: 'Not found' });
}));

router.use((req, res) => res.status(404).json({ error: 'Not found' }));
module.exports = router;
