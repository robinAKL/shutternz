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
import { mountAuth, requireAdmin, currentEmail, mail } from './auth.js';
import { STAGES, ALL_STAGES, stageInfo } from './stages.js';
import { cleanWindow, derive, orderable, cartTotals, toOrderLine, REGIONS, PROVISIONAL } from './rules.js';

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
  c: 'colour', p: 'panels', y: 'layout', mo: 'midrailOpt', mp: 'midrailPos', fr: 'frame', r: 'rod', h: 'hinge',
  wt: 'wet', hd: 'handle', hm: 'handleMm' };
export function packWindow(w) {
  const d = derive(w), o = {};
  for (const [k, f] of Object.entries(KEYS)) if (w[f] !== null && w[f] !== '' && w[f] !== false && w[f] !== undefined) o[k] = w[f];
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
  const delivery = { address: s(del.address, 200), region: s(del.region, 40) };
  if (!customer.name || !customer.phone || !delivery.address) return { error: 'Please fill in your name, phone and delivery address.' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email)) return { error: 'Please check your email address.' };
  if (!REGIONS.some(r => r[0] === delivery.region)) return { error: 'Please choose a region.' };
  const packed = windows.map(packWindow);
  if (packed.some(p => p.length > 500)) return { error: 'One of your windows has too much text in it. Please shorten its name.' };
  const t = cartTotals(windows, delivery.region);
  return {
    order: {
      id: newId(), customer, delivery, packed,
      installation_requested: delivery.region === 'Auckland' && b.install === true,
      windows: windows.map(toOrderLine),
      totals: { area_sqm: t.area, minimum_order_top_up: t.topUp, goods_ex_gst: t.goodsEx, freight_ex_gst: t.freight,
        ex_gst: t.exGst, gst: t.gst, total: t.total, goods_inc_gst: t.goodsIncGst, freight_inc_gst: t.freightIncGst, currency: 'NZD' },
    },
  };
}

function toMetadata(o) {
  const t = o.totals, m = {
    order_id: o.id, name: o.customer.name, phone: o.customer.phone,
    address: o.delivery.address, region: o.delivery.region, install: o.installation_requested ? 'yes' : 'no',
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
    delivery: { address: m.address, region: m.region },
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
    id: o.id, test: o.test, status: o.status, email: o.customer.email, region: o.delivery.region,
    installation_requested: o.installation_requested, total: o.totals.total, progress: o.progress,
    windows: o.windows.map(w => ({ name: w.window_name, width_mm: w.charged?.width_mm ?? w.width_mm, height_mm: w.charged?.height_mm ?? w.height_mm, review: w.needs_review.length > 0 })),
  });
});

/* A signed-in customer's paid orders, found in Stripe by their email. */
app.get('/api/my-orders', async (req, res) => {
  const email = currentEmail(req);
  if (!email) return res.status(401).json({ error: 'Please sign in.' });
  if (!stripe) return res.json({ orders: [] });
  try {
    const orders = (await listOrders(false, email)).filter(o => !o.test);
    res.set('Cache-Control', 'no-store').json({ orders: orders.map(o => ({
      id: o.id, created: o.created, status: o.status, total: o.totals.total, region: o.delivery.region,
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
app.get('/admin', requireAdmin, async (req, res) => {
  if (!stripe) return res.status(503).send('Stripe is not set up.');
  const all = req.query.all === '1';
  let orders;
  try { orders = await listOrders(all); } catch (e) { console.error('admin', e.message); return res.status(502).send('Could not read orders from Stripe.'); }
  res.set('Cache-Control', 'no-store').send(`<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><title>Orders</title>
<style>body{font:15px system-ui;margin:24px;color:#222}table{border-collapse:collapse;width:100%}td,th{padding:8px;border-bottom:1px solid #ddd;text-align:left;vertical-align:top}.paid{color:#1f6b46;font-weight:600}.warn{color:#a4471b}.n{text-align:right}</style>
<p style="float:right">${h(currentEmail(req))} · <a href="/account.html">Account</a></p><h1>${all ? 'All checkouts' : 'Paid orders'} (${orders.length})</h1>
<p>${all ? '<a href="/admin">Show paid orders only</a>' : '<a href="/admin?all=1">Include unpaid and expired checkouts</a>'} · <a href="/admin/test-payment">Make a $1 test payment</a></p>
<table><tr><th>Order</th><th>Date</th><th>Status</th><th>Customer</th><th>Delivery</th><th>Windows</th><th class="n">Total</th></tr>
${orders.map(o => `<tr><td><a href="/admin/orders/${h(o.payment.stripe_session)}">${h(o.id)}</a></td><td>${h(o.created.slice(0, 16).replace('T', ' '))}</td>
<td class="${o.status === 'paid' ? 'paid' : ''}">${o.test ? '<b class="warn">TEST</b> ' : ''}${h(o.progress ? stageInfo(o.progress.stage).label : o.status)}${o.windows.some(w => w.needs_review.length) ? '<br><span class="warn">needs review</span>' : ''}${o.installation_requested ? '<br>install quote' : ''}${o.payment.amount_mismatch ? '<br><span class="warn">amount mismatch</span>' : ''}</td>
<td>${h(o.customer.name)}<br>${h(o.customer.email)}<br>${h(o.customer.phone)}</td><td>${h(o.delivery.address)}<br>${h(o.delivery.region)}</td>
<td>${o.windows.map(w => `${h(w.window_name)} ${h(w.charged?.width_mm ?? w.width_mm)}×${h(w.charged?.height_mm ?? w.height_mm)}${w.charged ? ' <span class="warn">*</span>' : ''}`).join('<br>')}</td><td class="n">$${h((o.totals.total || 0).toFixed(2))}</td></tr>`).join('')}</table>`);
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
const nzDate = iso => new Date(iso).toLocaleString('en-NZ', { timeZone: 'Pacific/Auckland', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

app.get('/admin/orders/:sid.json', requireAdmin, async (req, res) => {
  const o = stripe && await loadOrder(req.params.sid);
  if (!o) return res.status(404).send('Not found');
  res.set('Cache-Control', 'no-store').json(o);
});

app.get('/admin/orders/:sid', requireAdmin, async (req, res) => {
  const o = stripe && await loadOrder(req.params.sid);
  if (!o) return res.status(404).send('Not found');
  const p = o.progress, msg = { saved: 'Saved.', mailed: 'Saved, and the customer has been emailed.', mailfail: 'Saved, but the email to the customer failed. Please contact them yourself.' }[req.query.done];
  const opt = (id, label) => `<option value="${id}"${p?.stage === id ? ' selected' : ''}>${h(label)}</option>`;
  res.set('Cache-Control', 'no-store').send(`<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><title>${h(o.id)}</title>
<style>body{font:15px system-ui;margin:24px;color:#222;max-width:1000px}table{border-collapse:collapse;width:100%;margin:8px 0 20px}td,th{padding:6px 8px;border-bottom:1px solid #ddd;text-align:left;vertical-align:top}
fieldset{border:1px solid #ccc;border-radius:8px;padding:14px 16px;margin:16px 0}label{display:block;margin:8px 0}input[type=text],input[type=url],select,textarea{width:100%;max-width:560px;padding:7px;font:inherit}
button{padding:9px 18px;font:inherit;background:#2f3e4b;color:#fff;border:0;border-radius:6px}.ok{background:#eef6f0;color:#1f5a41;padding:8px 12px;border-radius:6px}.warn{color:#a4471b}.muted{color:#777;font-size:13px}</style>
<p><a href="/admin">← All orders</a></p>
<h1>${o.test ? '<span class="warn">TEST</span> ' : ''}${h(o.id)}</h1>
${msg ? `<p class="ok">${h(msg)}</p>` : ''}
<p>${h(o.customer.name)} · ${h(o.customer.email)} · ${h(o.customer.phone)}<br>${h(o.delivery.address)}, ${h(o.delivery.region)}${o.installation_requested ? '<br><b>Installation quote requested</b>' : ''}</p>
<p>Placed ${h(nzDate(o.created))} · Paid $${h(o.payment.amount_paid.toFixed(2))} · <span class="muted">Stripe ${h(o.payment.stripe_session)}</span>${o.payment.amount_mismatch ? ' · <b class="warn">amount mismatch</b>' : ''}</p>
${p ? `<form method="post" action="/admin/orders/${h(o.payment.stripe_session)}/progress"><fieldset><legend><b>Progress</b> · now: ${h(stageInfo(p.stage).label)}</legend>
<label>Stage<select name="stage">${STAGES.map(st => opt(st.id, st.label)).join('')}<option disabled>──</option>${opt('on_hold', 'Waiting for the customer')}${opt('cancelled', 'Cancelled')}</select></label>
<label>Note to the customer <span class="muted">(shown in their account and in the email; leave empty for none)</span><textarea name="note" rows="3" maxlength="450">${h(p.note)}</textarea></label>
<label>Carrier <input type="text" name="carrier" maxlength="40" value="${h(p.tracking?.carrier)}" placeholder="e.g. Mainfreight"></label>
<label>Tracking number <input type="text" name="number" maxlength="60" value="${h(p.tracking?.number)}"></label>
<label>Tracking link <input type="url" name="url" maxlength="300" value="${h(p.tracking?.url)}" placeholder="https://…"></label>
<label><input type="checkbox" name="notify" value="1"${o.test ? '' : ' checked'}> Email the customer about this update</label>
<button>Save</button></fieldset></form>
<h3>History</h3><table>${p.log.map(e => `<tr><td>${h(nzDate(e.at))}</td><td>${h(stageInfo(e.stage).label)}</td></tr>`).join('')}</table>` : `<p class="warn">Not paid (${h(o.status)}).</p>`}
<h3>Windows</h3><table><tr><th>Window</th><th>Product</th><th>Size (mm)</th><th>Panels</th><th>Options</th><th>Measured</th></tr>
${o.windows.map(w => `<tr><td>${h(w.window_name)}${w.needs_review.length ? `<br><span class="warn">${w.needs_review.map(h).join('<br>')}</span>` : ''}</td><td>${h(w.product)}</td>
<td>${h(w.width_mm)} × ${h(w.height_mm)}${w.charged ? `<br><span class="warn">charged for ${h(w.charged.width_mm)} × ${h(w.charged.height_mm)}</span>` : ''}</td><td>${h(w.panel_count)}</td>
<td>${Object.entries(w.options).filter(([, v]) => v && v !== 'no').map(([k, v]) => `${h(k)}: ${h(v)}`).join('<br>')}</td>
<td class="muted">W ${h(w.measured.widths_mm.join(' / '))}<br>H ${h(w.measured.heights_mm.join(' / '))}<br>Diag ${h(w.measured.diagonals_mm.join(' / '))}<br>Depth ${h(w.measured.recess_depth_mm)}</td></tr>`).join('')}</table>
<p>Total $${h(o.totals.total.toFixed(2))} incl. GST · delivery $${h((o.totals.freight_ex_gst || 0).toFixed(2))} ex GST · <a href="/admin/orders/${h(o.payment.stripe_session)}.json">JSON</a></p>`);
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
    const st = stageInfo(stage), link = `${PUBLIC_URL}/account.html`;
    const track = tracking[1] || tracking[2] ? `${tracking[0] || 'Tracking'}${tracking[1] ? ' ' + tracking[1] : ''}${url ? ` — ${url}` : ''}` : '';
    try {
      await mail({ to: o.customer.email, subject: `Your Shutter NZ order ${o.id}: ${st.label}`,
        text: `Hi ${o.customer.name},\n\nYour order ${o.id} is now: ${st.label}.\n${st.text}\n${note ? `\nA note from us:\n${note}\n` : ''}${track ? `\n${track}\n` : ''}\nSee your order at any time: ${link}\n(sign in with ${o.customer.email})\n\nShutter NZ`,
        html: `<div style="font-family:system-ui,sans-serif;font-size:15px;color:#222;max-width:560px"><p>Hi ${h(o.customer.name)},</p>
<p>Your order <b>${h(o.id)}</b> is now:</p><p style="font-size:20px;margin:8px 0"><b>${h(st.label)}</b></p><p>${h(st.text)}</p>
${note ? `<p style="background:#f6f3ec;padding:10px 12px;border-radius:6px"><b>A note from us</b><br>${h(note).replace(/\n/g, '<br>')}</p>` : ''}
${track ? `<p>${h(tracking[0] || 'Tracking')}${tracking[1] ? ' ' + h(tracking[1]) : ''}${url ? ` · <a href="${h(url)}">Track your delivery</a>` : ''}</p>` : ''}
<p><a href="${h(link)}">See your order</a> (sign in with ${h(o.customer.email)})</p><p>Shutter NZ</p></div>` });
      done = 'mailed';
    } catch (e) { console.error('progress mail', e.message); done = 'mailfail'; }
  }
  res.redirect(303, `/admin/orders/${o.payment.stripe_session}?done=${done}`);
});

/* ------------------------------- static ------------------------------- */
// Only top-level page files are public; source, tests and docs never are.
const PUBLIC = /^\/[\w-]+\.(html|js|css)$/;
const PRIVATE = new Set(['/server.js', '/auth.js']);
app.get('/', (req, res) => res.set('Cache-Control', 'no-cache').sendFile(path.join(ROOT, 'index.html')));
app.get(PUBLIC, (req, res, next) => {
  if (PRIVATE.has(req.path)) return next();
  res.set('Cache-Control', 'no-cache');   // revalidated by ETag, so a deploy is picked up at once
  res.sendFile(path.join(ROOT, req.path), err => err && next());
});
app.use((req, res) => res.status(404).send('Not found'));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const key = process.env.STRIPE_SECRET_KEY || '';
  app.listen(PORT, () => console.log(`Shutter NZ on ${PUBLIC_URL} · payments ${!stripe ? 'off' : /_live_/.test(key) ? 'LIVE' : 'test mode'}`));
}
export { app };
