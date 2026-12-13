/* =========================================================================
   Shutter NZ server: serves the site and takes payment with Stripe Checkout.

   Orders live in Stripe, not on this server: each Checkout Session carries
   the whole order in its metadata (the customer's own measurements and
   choices, plus a snapshot of the size and price we charged for). The thank-
   you page and /admin read them back from Stripe, so there is no database,
   no disk and no webhook to set up.

   Environment
     STRIPE_SECRET_KEY  sk_… or a restricted rk_… key with Checkout Sessions: Write
                        (checkout is off without it)
     PUBLIC_URL         e.g. https://shutternz.com  (where Stripe sends people back)
     PORT               default 8080
   Sign-in (email codes, admin access) is set up in auth.js.
   ========================================================================= */
import express from 'express';
import Stripe from 'stripe';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mountAuth, requireAdmin, currentEmail, mail, adminEmails, tooMany, validEmail, normEmail, CONTACT_EMAIL } from './auth.js';
import { STAGES, ALL_STAGES, stageInfo } from './stages.js';
import { cleanWindow, derive, orderable, cartTotals, toOrderLine, REGIONS, PROVISIONAL, deliversTo, PICKUP } from './rules.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = +process.env.PORT || 8080;
const PUBLIC_URL = (process.env.PUBLIC_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
let stripe = process.env.STRIPE_SECRET_KEY ? new Stripe(process.env.STRIPE_SECRET_KEY) : null;
/* Tests swap in a stand-in Stripe client. */
export function useStripe(client) { stripe = client; }

const MAX_WINDOWS = 30;   // Stripe allows 50 metadata keys; 30 windows + 10 order keys fit
const cents = v => Math.round(v * 100);
const newId = () => 'SNZ-' + [...randomBytes(8)].map(b => '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'[b % 32]).join('');

/* ------------------------- order <-> metadata ------------------------- */
// One window in a compact form (Stripe allows 500 characters per value).
// x is what we charged for: finished width, height and ex-GST price.
const KEYS = { n: 'name', W: 'widths', H: 'heights', D: 'diags', d: 'depth', f: 'fit', o: 'overlap', s: 'series', l: 'louvre',
  c: 'colour', p: 'panels', y: 'layout', sw: 'swing', ps: 'posts', mo: 'midrailOpt', mp: 'midrailPos', fr: 'frame', r: 'rod', h: 'hinge',
  wt: 'wet', hd: 'handle', hm: 'handleMm' };
export function packWindow(w) {
  const d = derive(w), o = {};
  for (const [k, f] of Object.entries(KEYS)) if (w[f] !== null && w[f] !== '' && w[f] !== false && w[f] !== undefined && !(Array.isArray(w[f]) && !w[f].some(Boolean))) o[k] = w[f];
  o.x = [d.finished.w, d.finished.h, d.exGst];
  return JSON.stringify(o);
}
export function unpackWindow(s) {
  let o; try { o = JSON.parse(s); } catch { return null; }
  if (!o || typeof o !== 'object') return null;
  const raw = {};
  for (const [k, f] of Object.entries(KEYS)) if (k in o) raw[f] = o[k];
  const w = cleanWindow(raw), line = toOrderLine(w);
  const [cw, ch, cex] = Array.isArray(o.x) ? o.x : [];
  // The rules may have changed since the order was placed: say so rather than hide it.
  if (cw !== line.width_mm || ch !== line.height_mm || cex !== line.price.ex_gst)
    line.charged = { width_mm: cw, height_mm: ch, ex_gst: cex, note: 'Size or price differs from today’s rules. The customer paid for this.' };
  return line;
}

/* Rebuild and price an order from what the browser sent. Nothing the browser
   says about price is used. Returns { error } or { order }. */
export function buildOrder(body) {
  const b = body && typeof body === 'object' ? body : {};
  const raw = Array.isArray(b.windows) ? b.windows : [];
  if (!raw.length) return { error: 'Your cart is empty.' };
  if (raw.length > MAX_WINDOWS) return { error: `Please split orders of more than ${MAX_WINDOWS} windows.` };
  const windows = raw.map(cleanWindow);
  for (const w of windows) {
    const d = derive(w);
    if (!orderable(d)) return { error: `“${w.name || 'A window'}” cannot be ordered yet: ${d.issues.find(i => i.level !== 'review').msg}` };
  }
  const c = b.customer || {}, del = b.delivery || {};
  const s = (v, n) => (typeof v === 'string' ? v : '').trim().slice(0, n);
  const customer = { name: s(c.name, 80), email: s(c.email, 120), phone: s(c.phone, 30) };
  const pickup = del.method === 'pickup';
  const delivery = pickup ? { method: 'pickup', address: PICKUP.address, region: 'Auckland' }
    : { method: 'delivery', address: s(del.address, 200), region: s(del.region, 40) };
  if (!customer.name || !customer.phone || !delivery.address) return { error: 'Please fill in your name, phone and delivery address.' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email)) return { error: 'Please check your email address.' };
  if (!REGIONS.some(r => r[0] === delivery.region)) return { error: 'Please choose a region.' };
  if (!deliversTo(delivery.region)) return { error: `We do not deliver to ${delivery.region} online yet. Please send us an enquiry and we will be in touch.` };
  const packed = windows.map(packWindow);
  if (packed.some(p => p.length > 500)) return { error: 'One of your windows has too much text in it. Please shorten its name.' };
  const t = cartTotals(windows, delivery.region, delivery.method);
  return {
    order: {
      id: newId(), customer, delivery, packed,
      installation_requested: !pickup && delivery.region === 'Auckland' && b.install === true,
      windows: windows.map(toOrderLine),
      totals: { area_sqm: t.area, minimum_order_top_up: t.topUp, goods_ex_gst: t.goodsEx, freight_ex_gst: t.freight,
        ex_gst: t.exGst, gst: t.gst, total: t.total, goods_inc_gst: t.goodsIncGst, freight_inc_gst: t.freightIncGst, currency: 'NZD' },
    },
  };
}

function toMetadata(o) {
  const t = o.totals, m = {
    order_id: o.id, name: o.customer.name, phone: o.customer.phone,
    address: o.delivery.address, region: o.delivery.region, method: o.delivery.method, install: o.installation_requested ? 'yes' : 'no',
    totals: [t.area_sqm, t.minimum_order_top_up, t.goods_ex_gst, t.freight_ex_gst, t.gst, t.total].join('|'),
    rules: PROVISIONAL ? 'provisional' : 'final', windows: String(o.packed.length),
  };
  o.packed.forEach((p, i) => { m[`w${i + 1}`] = p; });
  return m;
}

/* A Checkout Session read back as an order. */
export function fromSession(s) {
  const m = s?.metadata || {};
  if (!m.order_id) return null;
  const [area, topUp, goodsEx, freightEx, gst, total] = String(m.totals || '').split('|').map(Number);
  const windows = Array.from({ length: Math.min(+m.windows || 0, MAX_WINDOWS) }, (_, i) => unpackWindow(m[`w${i + 1}`])).filter(Boolean);
  const status = s.payment_status === 'paid' ? 'paid' : s.status === 'expired' ? 'expired' : 'awaiting_payment';
  const [carrier = '', number = '', url = ''] = String(m.tracking || '').split('|');
  const progress = status !== 'paid' ? null : {
    stage: ALL_STAGES.includes(m.stage) ? m.stage : 'paid',
    log: [{ stage: 'paid', at: new Date(s.created * 1000).toISOString() },
      ...String(m.stage_log || '').split(',').filter(Boolean).map(e => { const [st, t] = e.split('@'); return { stage: st, at: new Date(parseInt(t, 36) * 1000).toISOString() }; })
        .filter(e => ALL_STAGES.includes(e.stage) && !isNaN(Date.parse(e.at)))],
    note: m.note || '',
    tracking: number || url ? { carrier, number, url: /^https:\/\//.test(url) ? url : '' } : null,
  };
  return {
    id: m.order_id, test: m.test === 'yes', created: new Date(s.created * 1000).toISOString(), status, provisional_rules: m.rules !== 'final',
    customer: { name: m.name, email: s.customer_details?.email || s.customer_email || '', phone: m.phone },
    delivery: { address: m.address, region: m.region, method: m.method === 'pickup' ? 'pickup' : 'delivery' },
    installation_requested: m.install === 'yes',
    windows, progress,
    totals: { area_sqm: area, minimum_order_top_up: topUp, goods_ex_gst: goodsEx, freight_ex_gst: freightEx, gst, total, currency: 'NZD' },
    payment: { stripe_session: s.id, stripe_payment_intent: s.payment_intent || null,
      amount_paid: status === 'paid' ? s.amount_total / 100 : 0,
      ...(status === 'paid' && s.amount_total !== cents(total) ? { amount_mismatch: true } : {}) },
  };
}

/* -------------------------------- app --------------------------------- */
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);
const CANONICAL_HOST = new URL(PUBLIC_URL).host;
app.use((req, res, next) => {
  if (process.env.NODE_ENV === 'production' && req.hostname !== CANONICAL_HOST && (req.method === 'GET' || req.method === 'HEAD'))
    return res.redirect(301, PUBLIC_URL + req.originalUrl);
  next();
});
app.use(express.json({ limit: '200kb' }));

app.get('/api/config', (req, res) => res.json({ payments: !!stripe }));
mountAuth(app);

app.post('/api/checkout', async (req, res) => {
  if (!stripe) return res.status(503).json({ error: 'Online payment is not switched on yet. Please contact us to order.' });
  const signedIn = currentEmail(req);
  const { error, order } = buildOrder(signedIn ? { ...req.body, customer: { ...(req.body?.customer || {}), email: signedIn } } : req.body);
  if (error) return res.status(400).json({ error });
  try {
    const n = order.windows.length, t = order.totals;
    const line_items = [{
      quantity: 1,
      price_data: { currency: 'nzd', unit_amount: cents(t.goods_inc_gst),
        product_data: { name: `Made-to-measure plantation shutters · ${n} window${n === 1 ? '' : 's'}`,
          description: order.windows.map(w => `${w.window_name} ${w.width_mm}×${w.height_mm}`).join(', ').slice(0, 480) } },
    }];
    if (t.freight_inc_gst) line_items.push({ quantity: 1, price_data: { currency: 'nzd', unit_amount: cents(t.freight_inc_gst),
      product_data: { name: `Delivery · ${order.delivery.region}` } } });
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      line_items,
      customer_email: order.customer.email,
      client_reference_id: order.id,
      metadata: toMetadata(order),
      payment_intent_data: { metadata: { order_id: order.id }, description: `Shutter NZ order ${order.id}` },
      success_url: `${PUBLIC_URL}/order.html?id=${order.id}&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${PUBLIC_URL}/design.html?cancelled=1`,
    });
    res.json({ url: session.url, id: order.id });
  } catch (e) {
    console.error('checkout', e.message);
    res.status(502).json({ error: 'We could not start the payment. Please try again in a moment.' });
  }
});

// The thank-you page. The session id in the link proves it is the customer's own order.
app.get('/api/order', async (req, res) => {
  const id = String(req.query.id || ''), sid = String(req.query.session_id || '');
  if (!stripe || !/^cs_\w+$/.test(sid)) return res.status(404).json({ error: 'Order not found.' });
  let o = null;
  try { o = fromSession(await stripe.checkout.sessions.retrieve(sid)); } catch (e) { console.error('order lookup', e.message); }
  if (!o || o.id !== id) return res.status(404).json({ error: 'Order not found.' });
  res.json({
    id: o.id, test: o.test, status: o.status, email: o.customer.email, region: o.delivery.region, pickup: o.delivery.method === 'pickup',
    installation_requested: o.installation_requested, total: o.totals.total, progress: o.progress,
    windows: o.windows.map(w => ({ name: w.window_name, width_mm: w.charged?.width_mm ?? w.width_mm, height_mm: w.charged?.height_mm ?? w.height_mm, review: w.needs_review.length > 0 })),
  });
});

/* "Contact us" from the checkout, for regions we do not deliver to yet.
   Emailed to the admins with Reply-To set to the customer. */
app.post('/api/enquiry', async (req, res) => {
  const b = req.body || {}, s = (v, n) => (typeof v === 'string' ? v : '').trim().slice(0, n);
  const name = s(b.name, 80), phone = s(b.phone, 30), email = normEmail(b.email), region = s(b.region, 40), address = s(b.address, 200), message = s(b.message, 1500);
  if (!name || !validEmail(email)) return res.status(400).json({ error: 'Please give your name and email so we can reply.' });
  if (!adminEmails().length) return res.status(503).json({ error: 'Enquiries are not available yet.' });
  if (tooMany('q:' + email, 3, 60e3) || tooMany('qi:' + req.ip, 10, 0)) return res.status(429).json({ error: 'Thanks, we already have your message. We will be in touch soon.' });
  const windows = (Array.isArray(b.windows) ? b.windows : []).slice(0, 30).map(cleanWindow).map(w => {
    const d = derive(w); return `${w.name || 'Window'}: ${d.measured ? `${d.finished.w} × ${d.finished.h} mm, ${d.series.name}, ${d.colour}, ${d.area} m²` : 'not measured yet'}`; });
  const lines = [`Name: ${name}`, `Email: ${email}`, `Phone: ${phone || '—'}`, `Region: ${region || '—'}`, `Address: ${address || '—'}`,
    '', message || '(no message)', ...(windows.length ? ['', 'Cart:', ...windows] : [])];
  try {
    await mail({ to: adminEmails(), replyTo: email, subject: `Delivery enquiry: ${name}${region ? ' · ' + region : ''}`,
      text: lines.join('\n') + '\n\nReply to this email to answer the customer.',
      html: `<div style="font-family:system-ui,sans-serif;font-size:15px;color:#222;white-space:pre-wrap">${lines.map(h).join('<br>')}<br><br><span style="color:#777">Reply to this email to answer the customer.</span></div>` });
  } catch (e) { console.error('enquiry', e.message); return res.status(502).json({ error: 'We could not send your message. Please try again in a moment.' }); }
  res.json({ ok: true });
});

/* A signed-in customer's paid orders, found in Stripe by their email. */
app.get('/api/my-orders', async (req, res) => {
  const email = currentEmail(req);
  if (!email) return res.status(401).json({ error: 'Please sign in.' });
  if (!stripe) return res.json({ orders: [] });
  try {
    const orders = (await listOrders(false, email)).filter(o => !o.test);
    res.set('Cache-Control', 'no-store').json({ orders: orders.map(o => ({
      id: o.id, created: o.created, status: o.status, total: o.totals.total, region: o.delivery.region, pickup: o.delivery.method === 'pickup',
      installation_requested: o.installation_requested, progress: o.progress,
      windows: o.windows.map(w => ({ name: w.window_name, width_mm: w.charged?.width_mm ?? w.width_mm, height_mm: w.charged?.height_mm ?? w.height_mm,
        series: w.product, colour: w.options.colour })),
    })) });
  } catch (e) { console.error('my orders', e.message); res.status(502).json({ error: 'We could not load your orders. Please try again.' }); }
});

/* ------------------------------- admin -------------------------------- */
async function listOrders(all, email = '') {
  const out = [];
  let starting_after;
  for (let page = 0; page < 5; page++) {      // the latest 500 checkouts
    const r = await stripe.checkout.sessions.list({ limit: 100, ...(email ? { customer_details: { email } } : {}), ...(starting_after ? { starting_after } : {}) });
    for (const s of r.data) {
      const o = fromSession(s);
      if (o && (all || o.status === 'paid') && (!email || o.customer.email.toLowerCase() === email)) out.push(o);
    }
    if (!r.has_more || !r.data.length) break;
    starting_after = r.data[r.data.length - 1].id;
  }
  return out;
}
const h = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nzDate = iso => new Date(iso).toLocaleString('en-NZ', { timeZone: 'Pacific/Auckland', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const nzDay = iso => new Date(iso).toLocaleDateString('en-NZ', { timeZone: 'Pacific/Auckland', day: 'numeric', month: 'short', year: 'numeric' });
const money = v => '$' + (+v || 0).toLocaleString('en-NZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// Admin wording for the stages (the customer sees the friendlier labels in stages.js).
const ADMIN_LABEL = { paid: 'New order', checking: 'Checking measurements', production: 'In production', shipped: 'Shipped', delivered: 'Delivered', on_hold: 'Waiting for customer', cancelled: 'Cancelled' };
const PICKUP_ADMIN_LABEL = { shipped: 'Ready for pick-up', delivered: 'Picked up' };
const adminLabel = (id, o) => (o?.delivery.method === 'pickup' && PICKUP_ADMIN_LABEL[id]) || ADMIN_LABEL[id];
const stageOf = o => o.progress ? o.progress.stage : o.status;
const pill = o => `<span class="pill pill--${h(stageOf(o))}">${h(o.progress ? adminLabel(o.progress.stage, o) : { awaiting_payment: 'Not paid', expired: 'Expired' }[o.status] || o.status)}</span>`;
const flags = o => [o.test && '<span class="tag tag--test">TEST</span>', o.windows.some(w => w.needs_review.length) && '<span class="tag tag--warn">Check sizes</span>',
  o.installation_requested && '<span class="tag">Install quote</span>', o.payment.amount_mismatch && '<span class="tag tag--warn">Amount mismatch</span>',
  o.windows.some(w => w.charged) && '<span class="tag tag--warn">Rules changed</span>'].filter(Boolean).join('');
function adminPage(req, title, body) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>${h(title)} — Shutter NZ admin</title><link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Marcellus&family=Jost:wght@400;500;600&display=swap" rel="stylesheet"><link rel="stylesheet" href="/admin.css"></head><body>
<header class="ad-top"><a class="ad-brand" href="/admin">Shutter<em>NZ</em><small>Admin</small></a>
<div class="ad-user"><span>${h(currentEmail(req))}</span><a href="/">Shop</a><form method="post" action="/signout"><button>Sign out</button></form></div></header>
<main class="ad-main">${body}</main></body></html>`;
}

const VIEWS = { active: 'In progress', all: 'All paid', unpaid: 'Unpaid & expired' };
app.get('/admin', requireAdmin, async (req, res) => {
  if (!stripe) return res.status(503).send(adminPage(req, 'Orders', '<p>Stripe is not set up.</p>'));
  const view = VIEWS[req.query.view] ? req.query.view : 'active', stage = ALL_STAGES.includes(req.query.stage) ? req.query.stage : '';
  let all;
  try { all = await listOrders(true); } catch (e) { console.error('admin', e.message); return res.status(502).send(adminPage(req, 'Orders', '<p>Could not read orders from Stripe. Please reload.</p>')); }
  const paid = all.filter(o => o.progress);
  const count = id => paid.filter(o => o.progress.stage === id).length;
  const shown = stage ? paid.filter(o => o.progress.stage === stage)
    : view === 'unpaid' ? all.filter(o => !o.progress)
    : view === 'all' ? paid : paid.filter(o => !['delivered', 'cancelled'].includes(o.progress.stage));
  const stats = ['paid', 'checking', 'on_hold', 'production', 'shipped']
    .map(id => `<a class="ad-stat${stage === id ? ' is-on' : ''}" href="/admin?stage=${id}"><b>${count(id)}</b><span>${h(ADMIN_LABEL[id])}</span></a>`).join('');
  const rows = shown.map(o => `<a class="ad-row" href="/admin/orders/${h(o.payment.stripe_session)}">
  <div><div class="ad-id">${h(o.id)}</div><div class="ad-sub">${h(nzDate(o.created))}</div>${flags(o)}</div>
  <div><div>${h(o.customer.name)}</div><div class="ad-sub">${h(o.customer.email)}${o.customer.phone && o.customer.phone !== '-' ? ' · ' + h(o.customer.phone) : ''}</div></div>
  <div><div>${o.delivery.method === 'pickup' ? 'Pick-up' : h(o.delivery.region)}</div><div class="ad-sub">${o.windows.length} window${o.windows.length === 1 ? '' : 's'}${o.totals.area_sqm ? ` · ${h(o.totals.area_sqm)} m²` : ''}</div></div>
  <div>${pill(o)}${o.progress && o.progress.log.length > 1 ? `<div class="ad-sub">since ${h(nzDay(o.progress.log.at(-1).at))}</div>` : ''}</div>
  <div class="ad-total">${money(o.totals.total)}</div></a>`).join('');
  res.set('Cache-Control', 'no-store').send(adminPage(req, 'Orders', `
<div class="ad-head"><div><p class="ad-kicker">Orders</p><h1 class="ad-h">${stage ? h(ADMIN_LABEL[stage]) : h(VIEWS[view])}</h1></div>
<a class="ad-btn ad-btn--line" href="/admin/test-payment">Make a $1 test payment</a></div>
<div class="ad-stats">${stats}</div>
<nav class="ad-tabs">${Object.entries(VIEWS).map(([k, v]) => `<a href="/admin?view=${k}"${!stage && view === k ? ' class="is-on"' : ''}>${h(v)}</a>`).join('')}</nav>
<div class="ad-list"><div class="ad-row ad-row--head"><div>Order</div><div>Customer</div><div>Delivery</div><div>Status</div><div class="ad-total">Total</div></div>
${rows || '<div class="ad-empty">No orders here.</div>'}</div>`));
});

/* A $1 payment through the real checkout, to check money arrives in Stripe.
   Shows in /admin as a TEST order; refund it from the Stripe dashboard. */
app.get('/admin/test-payment', requireAdmin, async (req, res) => {
  if (!stripe) return res.status(503).send('Stripe is not set up.');
  const id = newId();
  try {
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      line_items: [{ quantity: 1, price_data: { currency: 'nzd', unit_amount: 100, product_data: { name: 'Shutter NZ test payment' } } }],
      client_reference_id: id,
      metadata: { order_id: id, test: 'yes', name: 'TEST payment', phone: '-', address: '-', region: '-', install: 'no',
        totals: '0|0|0.87|0|0.13|1', rules: 'final', windows: '0' },
      payment_intent_data: { metadata: { order_id: id, test: 'yes' }, description: `Shutter NZ TEST payment ${id}` },
      success_url: `${PUBLIC_URL}/order.html?id=${id}&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${PUBLIC_URL}/admin`,
    });
    res.redirect(303, session.url);
  } catch (e) { console.error('test payment', e.message); res.status(502).send('Could not start the test payment: ' + h(e.message)); }
});
const loadOrder = async sid => /^cs_\w+$/.test(sid) ? fromSession(await stripe.checkout.sessions.retrieve(sid).catch(() => null)) : null;
app.get('/admin/orders/:sid.json', requireAdmin, async (req, res) => {
  const o = stripe && await loadOrder(req.params.sid);
  if (!o) return res.status(404).send('Not found');
  res.set('Cache-Control', 'no-store').json(o);
});

const OPTION_LABELS = { opening_style: 'Opening', fitting: 'Fit', layout_code: 'Layout code', layout: 'Layout', bifold: 'Bi-fold', vt_post: 'T-post', midrail: 'Midrail', frame: 'Frame',
  louver_size: 'Louvre', colour: 'Colour', control_rod: 'Tilt rod', stained_colour: 'Stained', stainless_hinges: 'Stainless hinges',
  hidden_hinges: 'Hidden hinges', hidden_tilt_rod: 'Hidden tilt rod' };
app.get('/admin/orders/:sid', requireAdmin, async (req, res) => {
  const o = stripe && await loadOrder(req.params.sid);
  if (!o) return res.status(404).send(adminPage(req, 'Not found', '<p>Order not found. <a href="/admin">Back to orders</a></p>'));
  const p = o.progress, t = o.totals, sid = h(o.payment.stripe_session);
  const flash = { saved: ['Saved.', ''], mailed: ['Saved, and the customer has been emailed.', ''], mailfail: ['Saved, but the email to the customer failed. Please contact them yourself.', ' ad-flash--bad'] }[req.query.done];
  const opt = (id, label) => `<option value="${id}"${p?.stage === id ? ' selected' : ''}>${h(label)}</option>`;
  const win = w => `<div class="ad-win"><h3>${h(w.window_name)}<span>${h(w.charged?.width_mm ?? w.width_mm)} × ${h(w.charged?.height_mm ?? w.height_mm)} mm</span></h3>
  <div class="ad-chips"><span><b>${h(w.product)}</b></span><span>${h(w.panel_count)} panel${w.panel_count === 1 ? '' : 's'}</span>${Object.entries(w.options)
    .filter(([k, v]) => v && v !== 'no' && k !== 'opening_style').map(([k, v]) => `<span>${h(OPTION_LABELS[k] || k)}: <b>${h(v === 'yes' ? 'Yes' : v)}</b></span>`).join('')}</div>
  <div class="ad-measured">Measured · W ${h(w.measured.widths_mm.join(' / '))} · H ${h(w.measured.heights_mm.join(' / '))} · Diag ${h(w.measured.diagonals_mm.join(' / '))}${w.measured.recess_depth_mm ? ` · Depth ${h(w.measured.recess_depth_mm)}` : ''}${w.measured.wet_room ? ' · Wet room' : ''}</div>
  ${w.needs_review.map(r => `<div class="ad-review">⚠ ${h(r)}</div>`).join('')}
  ${w.charged ? `<div class="ad-review">Charged for ${h(w.charged.width_mm)} × ${h(w.charged.height_mm)} mm at ${money(w.charged.ex_gst)} ex GST. Today's rules give ${h(w.width_mm)} × ${h(w.height_mm)} mm.</div>` : ''}</div>`;
  res.set('Cache-Control', 'no-store').send(adminPage(req, o.id, `
<p style="margin-bottom:14px"><a href="/admin">← All orders</a></p>
${flash ? `<div class="ad-flash${flash[1]}">${h(flash[0])}</div>` : ''}
<div class="ad-head"><div><p class="ad-kicker">Order · ${h(nzDate(o.created))}</p><h1 class="ad-h">${h(o.id)}</h1></div><div>${pill(o)} ${flags(o)}</div></div>
<div class="ad-grid"><div>
<section class="ad-card"><h2>Customer</h2><dl class="ad-dl">
  <dt>Name</dt><dd>${h(o.customer.name)}</dd><dt>Email</dt><dd><a href="mailto:${h(o.customer.email)}">${h(o.customer.email)}</a></dd>
  <dt>Phone</dt><dd>${o.customer.phone && o.customer.phone !== '-' ? `<a href="tel:${h(o.customer.phone)}">${h(o.customer.phone)}</a>` : '—'}</dd>
  ${o.delivery.method === 'pickup' ? '<dt>Collecting</dt><dd><b>Pick-up</b> from our Rosedale warehouse</dd>' : `<dt>Deliver to</dt><dd>${h(o.delivery.address)}<br>${h(o.delivery.region)}</dd>`}
  <dt>Installation</dt><dd>${o.installation_requested ? 'Quote requested' : 'Fitting it themselves'}</dd></dl></section>
<section class="ad-card"><h2>Windows (${o.windows.length})</h2>${o.windows.map(win).join('') || '<p class="ad-sub">No windows (test payment).</p>'}</section>
<section class="ad-card"><h2>Payment</h2><table class="ad-sums">
  <tr><td>Shutters${t.area_sqm ? `, ${h(t.area_sqm)} m²` : ''}</td><td>${money(t.goods_ex_gst)}</td></tr>
  ${t.minimum_order_top_up ? `<tr><td>Includes minimum-order top-up</td><td>${money(t.minimum_order_top_up)}</td></tr>` : ''}
  <tr><td>${o.delivery.method === 'pickup' ? 'Pick-up' : 'Delivery'}</td><td>${o.delivery.method === 'pickup' ? 'Free' : money(t.freight_ex_gst)}</td></tr><tr><td>GST</td><td>${money(t.gst)}</td></tr>
  <tr><td>Total ${o.status === 'paid' ? 'paid' : ''}</td><td>${money(t.total)}</td></tr></table>
  <p class="ad-sub" style="margin-top:10px">Stripe ${sid}${o.payment.stripe_payment_intent ? ` · ${h(o.payment.stripe_payment_intent)}` : ''} · <a href="/admin/orders/${sid}.json">JSON</a></p></section>
</div><div>
${p ? `<section class="ad-card"><h2>Update progress</h2><form class="ad-form" method="post" action="/admin/orders/${sid}/progress">
  <label>Stage <span class="ad-sub">(the customer sees “${h(stageInfo(p.stage, o.delivery.method === 'pickup').label)}”)</span><select class="ad-field" name="stage">${STAGES.map(st => opt(st.id, adminLabel(st.id, o))).join('')}<option disabled>──────────</option>${opt('on_hold', 'Waiting for the customer')}${opt('cancelled', 'Cancelled')}</select></label>
  <label>Note to the customer<textarea class="ad-field" name="note" maxlength="450" placeholder="Shown in their account and in the email. Optional.">${h(p.note)}</textarea></label>
  <label>Carrier<input class="ad-field" type="text" name="carrier" maxlength="40" value="${h(p.tracking?.carrier)}" placeholder="e.g. Mainfreight"></label>
  <label>Tracking number<input class="ad-field" type="text" name="number" maxlength="60" value="${h(p.tracking?.number)}"></label>
  <label>Tracking link<input class="ad-field" type="url" name="url" maxlength="300" value="${h(p.tracking?.url)}" placeholder="https://…"></label>
  <label class="ad-check"><input type="checkbox" name="notify" value="1"${o.test ? '' : ' checked'}> Email the customer about this update</label>
  <div><button class="ad-btn">Save</button></div></form></section>
<section class="ad-card"><h2>History</h2><ul class="ad-hist">${[...p.log].reverse().map(e => `<li>${h(adminLabel(e.stage, o))}<span>${h(nzDate(e.at))}</span></li>`).join('')}</ul></section>`
  : `<section class="ad-card"><h2>Not paid</h2><p class="ad-sub">This checkout was ${o.status === 'expired' ? 'never paid and has expired' : 'opened but not paid yet'}.</p></section>`}
</div></div>`));
});

/* Move an order along. Saved in the Checkout Session's metadata, and the
   customer is emailed unless the box is unticked. */
app.post('/admin/orders/:sid/progress', requireAdmin, express.urlencoded({ extended: false, limit: '20kb' }), async (req, res) => {
  const o = stripe && await loadOrder(req.params.sid);
  if (!o || !o.progress) return res.status(404).send('Not found');
  const b = req.body || {}, s = (v, n) => (typeof v === 'string' ? v : '').replace(/[|,@]/g, ' ').trim().slice(0, n);
  const stage = ALL_STAGES.includes(b.stage) ? b.stage : o.progress.stage;
  const note = (typeof b.note === 'string' ? b.note : '').trim().slice(0, 450);
  const url = /^https:\/\/\S+$/.test((b.url || '').trim()) ? b.url.trim().slice(0, 300) : '';
  const tracking = [s(b.carrier, 40), s(b.number, 60), url];
  const log = o.progress.log.slice(1).map(e => `${e.stage}@${Math.floor(Date.parse(e.at) / 1000).toString(36)}`);
  if (stage !== o.progress.stage) log.push(`${stage}@${Math.floor(Date.now() / 1000).toString(36)}`);
  while (log.join(',').length > 480) log.shift();
  try {
    await stripe.checkout.sessions.update(o.payment.stripe_session, { metadata: {
      stage, stage_log: log.join(','), note, tracking: tracking[1] || tracking[2] ? tracking.join('|') : '' } });
  } catch (e) { console.error('progress', e.message); return res.status(502).send('Could not save to Stripe: ' + h(e.message)); }
  let done = 'saved';
  if (b.notify === '1' && o.customer.email) {
    const st = stageInfo(stage, o.delivery.method === 'pickup'), link = `${PUBLIC_URL}/account.html`;
    const track = tracking[1] || tracking[2] ? `${tracking[0] || 'Tracking'}${tracking[1] ? ' ' + tracking[1] : ''}${url ? ` — ${url}` : ''}` : '';
    try {
      await mail({ to: o.customer.email, subject: `Your Shutter NZ order ${o.id}: ${st.label}`,
        text: `Hi ${o.customer.name},\n\nYour order ${o.id} is now: ${st.label}.\n${st.text}\n${note ? `\nA note from us:\n${note}\n` : ''}${track ? `\n${track}\n` : ''}\nSee your order at any time: ${link}\n(sign in with ${o.customer.email})\n\nQuestions? Just reply to this email, or write to ${CONTACT_EMAIL}.\n\nShutter NZ`,
        html: `<div style="font-family:system-ui,sans-serif;font-size:15px;color:#222;max-width:560px"><p>Hi ${h(o.customer.name)},</p>
<p>Your order <b>${h(o.id)}</b> is now:</p><p style="font-size:20px;margin:8px 0"><b>${h(st.label)}</b></p><p>${h(st.text)}</p>
${note ? `<p style="background:#f6f3ec;padding:10px 12px;border-radius:6px"><b>A note from us</b><br>${h(note).replace(/\n/g, '<br>')}</p>` : ''}
${track ? `<p>${h(tracking[0] || 'Tracking')}${tracking[1] ? ' ' + h(tracking[1]) : ''}${url ? ` · <a href="${h(url)}">Track your delivery</a>` : ''}</p>` : ''}
<p><a href="${h(link)}">See your order</a> (sign in with ${h(o.customer.email)})</p><p style="color:#666;font-size:14px">Questions? Just reply to this email, or write to <a href="mailto:${h(CONTACT_EMAIL)}">${h(CONTACT_EMAIL)}</a>.</p><p>Shutter NZ</p></div>` });
      done = 'mailed';
    } catch (e) { console.error('progress mail', e.message); done = 'mailfail'; }
  }
  res.redirect(303, `/admin/orders/${o.payment.stripe_session}?done=${done}`);
});

/* ------------------------------- static ------------------------------- */
// Only top-level page files are public; source, tests and docs never are.
const PUBLIC = /^\/[\w-]+\.(html|js|css|txt|xml|svg|png)$/;
const PRIVATE = new Set(['/server.js', '/auth.js']);
// Guide pages live at clean URLs (/plantation-shutters-auckland); their .html address redirects there.
export const GUIDES = new Set(['plantation-shutters-auckland', 'plantation-shutters-cost-nz', 'how-to-measure-for-shutters', 'shutters-faq', 'zh']);
const send = (res, file, next) => res.set('Cache-Control', 'no-cache').sendFile(path.join(ROOT, file), err => err && next());
app.get('/', (req, res, next) => send(res, 'index.html', next));
app.get('/index.html', (req, res) => res.redirect(301, '/'));
app.get(/^\/([\w-]+)$/, (req, res, next) => GUIDES.has(req.params[0]) ? send(res, req.params[0] + '.html', next) : next());
app.get(PUBLIC, (req, res, next) => {
  if (PRIVATE.has(req.path)) return next();
  const guide = req.path.match(/^\/([\w-]+)\.html$/);
  if (guide && GUIDES.has(guide[1])) return res.redirect(301, '/' + guide[1]);
  send(res, req.path, next);
});
app.use((req, res) => res.status(404).send(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Page not found — Shutter NZ</title>
<link rel="stylesheet" href="/design.css"><body class="page"><main class="doc"><p class="kicker">404</p><h1 class="h">This page <em>is not here.</em></h1>
<p class="lede">Try <a href="/">the home page</a>, <a href="/plantation-shutters-auckland">plantation shutters in Auckland</a> or <a href="/design.html">design your shutters</a>.</p></main></body></html>`));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const key = process.env.STRIPE_SECRET_KEY || '';
  app.listen(PORT, () => console.log(`Shutter NZ on ${PUBLIC_URL} · payments ${!stripe ? 'off' : /_live_/.test(key) ? 'LIVE' : 'test mode'}`));
}
export { app };
