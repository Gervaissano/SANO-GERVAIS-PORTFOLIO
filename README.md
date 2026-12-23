# Sano Gervais Portfolio: Node.js + Oracle

Two separate pages, each one self-contained HTML file:

| Page | URL | Who |
|---|---|---|
| `public/index.html` | `/` | Visitors (public portfolio) |
| `public/admin.html` | `/admin` | You and staff you invite (sign-in required) |

## Who can do what
| Privilege | Visitor | Reader | Editor | Owner |
|---|:-:|:-:|:-:|:-:|
| View the portfolio, send a message | yes | | | |
| Read messages | | yes | yes | yes |
| Mark read / delete messages | | | yes | yes |
| Edit projects and skills | | | yes | yes |
| Settings and notifications | | | | yes |
| Manage users and roles | | | | yes |

Rules are enforced on the server for every request, not only hidden in the page.

## Setup
1. **Tables.** Connected as `my_portfolio`, run `schema.sql` and then `schema_admin.sql` (skip `schema.sql` if you already ran it).
2. **`.env`.** Add the new lines from `.env.example` to your `.env`: `JWT_SECRET`, `OWNER_USERNAME`, `OWNER_PASSWORD`, `OWNER_EMAIL`, and the email/Telegram section. Make a secret with:
   `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
3. **Files.** Copy `WEBS.mp4`, `sanoconventioncenter.png`, the favicon, `SANO GERVAIS CV.pdf` and `Library Database System.html` into `public/`.
4. **Run.** `npm install` then `npm start`.
   - Portfolio: http://localhost:3000
   - Admin: http://localhost:3000/admin (sign in with OWNER_USERNAME / OWNER_PASSWORD)
5. After the first start, delete `OWNER_PASSWORD` from `.env`. Add other people under **Users & privileges**.

## How a visitor's message reaches you
1. Visitor submits the form, and the server saves it in `contact_messages` (always).
2. The server alerts you by email and/or Telegram (Settings controls each one).
3. It appears in **Admin > Messages** with a Reply button.

Admin > Settings > **Send a test notification** checks that delivery works.
Email: turn on Gmail 2-Step Verification, create an App password at https://myaccount.google.com/apppasswords and put it in `SMTP_PASS`.
Telegram: create a bot with `@BotFather`, message it once, open `https://api.telegram.org/bot<TOKEN>/getUpdates` and copy the chat id.

## Security notes
- Passwords are stored as salted scrypt hashes. Sessions are 8-hour httpOnly cookies.
- 10 sign-in attempts per 15 minutes per IP. 5 contact messages per 15 minutes per IP.
- All SQL uses bind variables. Admin pages insert text, never raw HTML.
- Online, serve the site over HTTPS and set `NODE_ENV=production`.
- Never share or commit `.env`.
