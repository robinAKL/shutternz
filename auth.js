/* =========================================================================
   Sign-in by email code. No passwords and no user database:
   - a 6-digit code is emailed; pending codes are held in memory for 10 minutes
     (5 tries each), so a code dies if the server restarts;
   - once verified, the browser keeps a signed cookie (30 days) naming the email.
   An account is just an email address: a customer's orders are found in
   Stripe by that address.

   Environment
     AUTH_SECRET     long random string that signs the cookie (set it in production,
                     or everyone is signed out whenever the server restarts)
     ADMIN_EMAILS    comma-separated emails allowed into /admin
     RESEND_API_KEY  sends the code emails (without it, codes are printed to the log
                     outside production, and sign-in is off in production)
     MAIL_FROM       default "Shutter NZ <no-reply@shutternz.com>"
   ========================================================================= */
import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

const PROD = process.env.NODE_ENV === 'production';
const SECRET = process.env.AUTH_SECRET || randomBytes(32).toString('hex');
const ADMINS = new Set((process.env.ADMIN_EMAILS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean));
const MAIL_FROM = process.env.MAIL_FROM || 'Shutter NZ <no-reply@shutternz.com>';
// Replies to our emails reach a real inbox (forwarded by ImprovMX).
export const CONTACT_EMAIL = process.env.CONTACT_EMAIL || 'hello@shutternz.com';
const CODE_TTL = 10 * 60e3, SESSION_TTL = 30 * 864e5, TRIES = 5;
const COOKIE = 'snz_session', PENDING_COOKIE = 'snz_code';

let sendMail = defaultSendMail;
/* Tests swap in a stand-in mailer. */
export function useMailer(fn) { sendMail = fn; }
/* Send an email ({ to, subject, text, html }) with whatever mailer is set up. */
export const mail = m => sendMail(m);
export const canSendMail = () => !!process.env.RESEND_API_KEY || !PROD || sendMail !== defaultSendMail;

export const normEmail = e => (typeof e === 'string' ? e : '').trim().toLowerCase().slice(0, 120);
export const validEmail = e => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);
export const isAdmin = email => !!email && ADMINS.has(email);
export const adminEmails = () => [...ADMINS];

const sign = s => createHmac('sha256', SECRET).update(s).digest('base64url');
const same = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
function seal(obj) { const p = Buffer.from(JSON.stringify(obj)).toString('base64url'); return `${p}.${sign(p)}`; }
function unseal(v) {
  const [p, s] = String(v || '').split('.');
  if (!p || !s || !same(s, sign(p))) return null;
  try { const o = JSON.parse(Buffer.from(p, 'base64url').toString()); return o.exp > Date.now() ? o : null; } catch { return null; }
}
function cookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) { const i = part.indexOf('='); if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); }
  return out;
}
const cookieOpts = maxAge => ({ httpOnly: true, sameSite: 'lax', secure: PROD, path: '/', maxAge });

/* The signed-in email, or ''. */
export function currentEmail(req) { return unseal(cookies(req)[COOKIE])?.email || ''; }

/* ---------------------------- pending codes ---------------------------- */
const pending = new Map();           // id -> { email, hash, exp, tries }
const sent = new Map();              // email or ip -> [timestamps]
function sweep() { const now = Date.now(); for (const [k, v] of pending) if (v.exp < now) pending.delete(k); }
export function tooMany(key, perHour, gapMs) {
  const now = Date.now(), list = (sent.get(key) || []).filter(t => now - t < 3600e3);
  sent.set(key, list);
  if (list.length >= perHour || (list.length && now - list[list.length - 1] < gapMs)) return true;
  list.push(now); return false;
}

async function defaultSendMail({ to, subject, text, html, replyTo }) {
  if (!process.env.RESEND_API_KEY) {
    if (PROD) throw new Error('RESEND_API_KEY is not set');
    console.log(`[dev mail] to ${to}: ${text}`); return;
  }
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: MAIL_FROM, to: Array.isArray(to) ? to : [to], subject, text, html, reply_to: replyTo || CONTACT_EMAIL }),
  });
  if (!r.ok) throw new Error(`Resend ${r.status}: ${(await r.text()).slice(0, 200)}`);
}

/* ------------------------------- routes -------------------------------- */
export function mountAuth(app) {
  app.post('/api/auth/start', async (req, res) => {
    const email = normEmail(req.body?.email);
    if (!validEmail(email)) return res.status(400).json({ error: 'Please check your email address.' });
    if (!canSendMail()) return res.status(503).json({ error: 'Sign-in is not available yet.' });
    if (tooMany('e:' + email, 5, 30e3) || tooMany('i:' + req.ip, 20, 0))
      return res.status(429).json({ error: 'Please wait a moment before asking for another code.' });
    sweep();
    const id = randomBytes(16).toString('base64url'), code = String(randomInt(0, 1e6)).padStart(6, '0');
    pending.set(id, { email, hash: sign(`${id}:${code}`), exp: Date.now() + CODE_TTL, tries: 0 });
    try {
      await sendMail({
        to: email, subject: `Your Shutter NZ sign-in code: ${code}`,
        text: `Your Shutter NZ sign-in code is ${code}\n\nIt works for 10 minutes. If you did not ask for it, you can ignore this email.\n\nQuestions? ${CONTACT_EMAIL}`,
        html: `<div style="font-family:system-ui,sans-serif;font-size:16px;color:#222"><p>Your Shutter NZ sign-in code is</p><p style="font-size:32px;letter-spacing:6px;font-weight:600;margin:12px 0">${code}</p><p style="color:#666;font-size:14px">It works for 10 minutes. If you did not ask for it, you can ignore this email.</p></div>`,
      });
    } catch (e) {
      pending.delete(id); console.error('mail', e.message);
      return res.status(502).json({ error: 'We could not send the email. Please try again in a moment.' });
    }
    res.cookie(PENDING_COOKIE, id, cookieOpts(CODE_TTL)).json({ ok: true });
  });

  app.post('/api/auth/verify', (req, res) => {
    const id = cookies(req)[PENDING_COOKIE], p = id && pending.get(id);
    const code = String(req.body?.code || '').replace(/\D/g, '');
    if (!p || p.exp < Date.now()) return res.status(400).json({ error: 'That code has expired. Please ask for a new one.', expired: true });
    if (!same(sign(`${id}:${code}`), p.hash)) {
      if (++p.tries >= TRIES) { pending.delete(id); return res.status(400).json({ error: 'Too many tries. Please ask for a new code.', expired: true }); }
      return res.status(400).json({ error: 'That code is not right. Please check the email and try again.' });
    }
    pending.delete(id);
    res.clearCookie(PENDING_COOKIE, { path: '/' })
      .cookie(COOKIE, seal({ email: p.email, exp: Date.now() + SESSION_TTL }), cookieOpts(SESSION_TTL))
      .json({ email: p.email, admin: isAdmin(p.email) });
  });

  app.post('/api/auth/logout', (req, res) => res.clearCookie(COOKIE, { path: '/' }).json({ ok: true }));
  app.post('/signout', (req, res) => res.clearCookie(COOKIE, { path: '/' }).redirect(303, '/'));

  app.get('/api/me', (req, res) => {
    const email = currentEmail(req);
    res.set('Cache-Control', 'no-store').json(email ? { email, admin: isAdmin(email) } : { email: null });
  });
}

/* Admin pages: signed in with an admin email, or sent to the sign-in page. */
export function requireAdmin(req, res, next) {
  const email = currentEmail(req);
  if (isAdmin(email)) return next();
  if (email) return res.status(403).send('This account cannot open the admin pages. <a href="/account.html">Your account</a>');
  res.redirect(303, '/login.html?next=' + encodeURIComponent(req.originalUrl));
}
