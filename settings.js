const db = require('./db');

const DEFAULTS = {
  hero_roles: 'Full-Stack Developer, Cybersecurity Specialist, IoT Solutions Architect, Software Engineer',
  hero_description: 'Results-driven IT professional skilled in full-stack application development, cybersecurity, and project management. I design, build, and secure end-to-end IT solutions.',
  contact_email: 'sanogervais@gmail.com',
  contact_phone: '0796414567',
  contact_location: 'Kigali, Rwanda',
  linkedin_url: 'https://www.linkedin.com/in/sano-gervais-a00830379/',
  github_url: 'https://github.com/sanogervais',
  accepting_messages: 'true',
  notify_email_enabled: 'true',
  notify_email_to: '',
  notify_telegram_enabled: 'true'
};
// Only these are ever sent to website visitors.
const PUBLIC_KEYS = ['hero_roles', 'hero_description', 'contact_email', 'contact_phone',
  'contact_location', 'linkedin_url', 'github_url', 'accepting_messages'];
const BOOL = ['accepting_messages', 'notify_email_enabled', 'notify_telegram_enabled'];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

async function getAll() {
  const r = await db.query('SELECT setting_key, setting_value FROM site_settings');
  const s = { ...DEFAULTS };
  r.rows.forEach(x => { if (x.SETTING_KEY in DEFAULTS) s[x.SETTING_KEY] = x.SETTING_VALUE ?? ''; });
  return s;
}
async function getPublic() {
  const s = await getAll();
  return Object.fromEntries(PUBLIC_KEYS.map(k => [k, s[k]]));
}
async function save(input) {
  const out = {};
  for (const k of Object.keys(DEFAULTS)) {
    if (!(k in input)) continue;
    let v = String(input[k] ?? '').trim().slice(0, 1000);
    if (BOOL.includes(k)) v = (v === 'true' || input[k] === true) ? 'true' : 'false';
    if ((k === 'contact_email' || k === 'notify_email_to') && v && !EMAIL.test(v)) return { error: 'Please enter a valid email address.' };
    if (k.endsWith('_url') && /^\s*(javascript|data|vbscript):/i.test(v)) return { error: 'That link is not allowed.' };
    out[k] = v;
  }
  for (const [k, v] of Object.entries(out)) {
    await db.query(
      `MERGE INTO site_settings s USING (SELECT :k AS k, :v AS v FROM dual) d ON (s.setting_key = d.k)
       WHEN MATCHED THEN UPDATE SET s.setting_value = d.v
       WHEN NOT MATCHED THEN INSERT (setting_key, setting_value) VALUES (d.k, d.v)`, { k, v });
  }
  return {};
}
module.exports = { getAll, getPublic, save };
