const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const db = require('./db');

const COOKIE = 'sg_admin';
const SESSION_HOURS = 8;

// Privileges per role. The server checks these on every request.
const ROLES = {
  owner:  ['messages.read', 'messages.manage', 'content.manage', 'settings.manage', 'users.manage'],
  editor: ['messages.read', 'messages.manage', 'content.manage'],
  reader: ['messages.read']
};

const scrypt = (pw, salt) => new Promise((res, rej) =>
  crypto.scrypt(pw, salt, 64, (e, k) => (e ? rej(e) : res(k))));

async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString('hex')}:${(await scrypt(pw, salt)).toString('hex')}`;
}
async function verifyPassword(pw, stored) {
  const [s, h] = String(stored).split(':');
  if (!s || !h) return false;
  const k = await scrypt(pw, Buffer.from(s, 'hex'));
  const hb = Buffer.from(h, 'hex');
  return hb.length === k.length && crypto.timingSafeEqual(hb, k);
}
let dummy;
const dummyHash = () => (dummy ||= hashPassword(crypto.randomBytes(8).toString('hex'))); // equalises timing for unknown users

function readCookie(req, name) {
  const m = (req.headers.cookie || '').split(';').map(c => c.trim()).find(c => c.startsWith(name + '='));
  return m ? decodeURIComponent(m.slice(name.length + 1)) : null;
}
function setSession(res, uid) {
  const token = jwt.sign({ uid }, process.env.JWT_SECRET, { expiresIn: `${SESSION_HOURS}h` });
  res.cookie(COOKIE, token, {
    httpOnly: true, sameSite: 'strict',
    secure: process.env.NODE_ENV === 'production',
    maxAge: SESSION_HOURS * 3600 * 1000, path: '/'
  });
}
const clearSession = res => res.clearCookie(COOKIE, { path: '/' });

async function loadUser(req) {
  const token = readCookie(req, COOKIE);
  if (!token) return null;
  let uid;
  try { uid = jwt.verify(token, process.env.JWT_SECRET).uid; } catch { return null; }
  // Re-read the user every request so role changes / deactivation apply immediately.
  const r = await db.query(
    'SELECT id, username, display_name, email, user_role, is_active FROM admin_users WHERE id = :id', { id: uid });
  const u = r.rows[0];
  if (!u || !u.IS_ACTIVE) return null;
  return {
    id: u.ID, username: u.USERNAME, displayName: u.DISPLAY_NAME, email: u.EMAIL,
    role: u.USER_ROLE, permissions: ROLES[u.USER_ROLE] || []
  };
}

// authenticate()            -> any signed-in admin user
// authenticate('perm.name') -> signed in AND role has that privilege
const authenticate = perm => async (req, res, next) => {
  try {
    const u = await loadUser(req);
    if (!u) return res.status(401).json({ error: 'Please sign in.' });
    if (perm && !u.permissions.includes(perm)) return res.status(403).json({ error: 'Your role does not allow this action.' });
    // CSRF defence on top of SameSite=Strict: state-changing calls must come from our own JS.
    if (!['GET', 'HEAD'].includes(req.method) && req.get('x-requested-with') !== 'fetch')
      return res.status(403).json({ error: 'Blocked request.' });
    req.user = u;
    next();
  } catch (e) { next(e); }
};

module.exports = { ROLES, hashPassword, verifyPassword, dummyHash, setSession, clearSession, authenticate };
