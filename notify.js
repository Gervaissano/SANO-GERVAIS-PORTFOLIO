const nodemailer = require('nodemailer');

const emailConfigured = () => !!(process.env.SMTP_USER && process.env.SMTP_PASS);
const telegramConfigured = () => !!(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID);
const channelsConfigured = () => ({ email: emailConfigured(), telegram: telegramConfigured() });

let transporter;
function getTransporter() {
  if (!transporter) {
    const port = Number(process.env.SMTP_PORT || 465);
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'smtp.gmail.com', port, secure: port === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
    });
  }
  return transporter;
}

async function sendEmail({ name, email, subject, message }, s) {
  await getTransporter().sendMail({
    from: `"Portfolio website" <${process.env.SMTP_USER}>`,
    to: s.notify_email_to || process.env.NOTIFY_EMAIL || process.env.SMTP_USER,
    replyTo: `"${name.replace(/"/g, '')}" <${email}>`,
    subject: `New message: ${subject}`,
    text: `From: ${name} <${email}>\nSubject: ${subject}\n\n${message}`
  });
}
async function sendTelegram({ name, email, subject, message }) {
  const res = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: process.env.TELEGRAM_CHAT_ID,
      text: `New portfolio message\nFrom: ${name} <${email}>\nSubject: ${subject}\n\n${message}`.slice(0, 4000)
    })
  });
  if (!res.ok) throw new Error(`Telegram responded ${res.status}`);
}

async function run(channel, enabled, configured, fn) {
  if (enabled === 'false') return { channel, ok: false, note: 'turned off in Settings' };
  if (!configured) return { channel, ok: false, note: 'not configured in .env' };
  try { await fn(); return { channel, ok: true }; }
  catch (e) { console.error(`Notification (${channel}) failed:`, e.message); return { channel, ok: false, note: e.message }; }
}

// Never throws. Returns one status per channel.
async function notifyAll(msg, s) {
  return Promise.all([
    run('email', s.notify_email_enabled, emailConfigured(), () => sendEmail(msg, s)),
    run('telegram', s.notify_telegram_enabled, telegramConfigured(), () => sendTelegram(msg))
  ]);
}
module.exports = { notifyAll, channelsConfigured };
