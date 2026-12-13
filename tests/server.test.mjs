import assert from 'node:assert/strict';

process.env.ADMIN_EMAILS = 'Boss@Example.com, second@example.com';
process.env.AUTH_SECRET = 'test-secret';
delete process.env.STRIPE_SECRET_KEY;
const { app, buildOrder, useStripe, packWindow, unpackWindow } = await import('../server.js');
const { blankWindow, toOrderLine } = await import('../rules.js');
const { useMailer } = await import('../auth.js');
const mails = []; useMailer(async m => { mails.push(m); });

const server = app.listen(0); await new Promise(r => server.once('listening', r));
const base = `http://localhost:${server.address().port}`;
// a tiny cookie jar per "browser"
const jar = () => { const c = {}; return { c, h: () => Object.entries(c).map(([k, v]) => `${k}=${v}`).join('; '),
  take(r) { for (const sc of r.headers.getSetCookie()) { const [kv] = sc.split(';'); const i = kv.indexOf('='); const k = kv.slice(0, i), v = kv.slice(i + 1); if (!v || /Max-Age=0|Expires=Thu, 01 Jan 1970/i.test(sc)) delete c[k]; else c[k] = v; } return r; } }; };
const anon = jar();
const get = async (p, o = {}, j = anon) => j.take(await fetch(base + p, { ...o, headers: { ...(o.headers || {}), cookie: j.h() } }));
const post = async (p, body, j = anon) => j.take(await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie: j.h() }, body: JSON.stringify(body) }));
async function signIn(email) {
  const j = jar(); assert.equal((await post('/api/auth/start', { email }, j)).status, 200);
  const code = mails.at(-1).subject.match(/(\d{6})$/)[1];
  assert.equal(mails.at(-1).to, email.trim().toLowerCase());
  const r = await post('/api/auth/verify', { code }, j); assert.equal(r.status, 200); return { j, me: await r.json() };
}

const win = o => ({ ...blankWindow(), name: 'Lounge', widths: ['1620', '1622', '1621'], heights: ['1800', '1801', '1800'], diags: ['2421', '2423'], depth: '70', ...o });
const good = { windows: [win()], customer: { name: 'Test', email: 'test@example.com', phone: '000' }, delivery: { address: '1 Test St', region: 'Auckland' } };

try {
  // public pages only
  for (const [p, code] of [['/', 200], ['/design.html', 200], ['/rules.js', 200], ['/order.html', 200], ['/server.js', 404], ['/package.json', 404],
    ['/docs/ecommerce-design.md', 404], ['/node_modules/stripe/package.json', 404], ['/tests/server.test.mjs', 404], ['/..%2fserver.js', 404]])
    assert.equal((await get(p)).status, code, p);

  // search: guide pages at clean URLs, .html redirects there, crawl files served, a real 404
  for (const g of ['plantation-shutters-auckland', 'plantation-shutters-cost-nz', 'how-to-measure-for-shutters', 'shutters-faq', 'zh']) {
    const r = await get('/' + g); assert.equal(r.status, 200, g); const t = await r.text();
    assert.match(t, new RegExp(`<link rel="canonical" href="https://shutternz.com/${g}" />`));
    const rd = await get(`/${g}.html`, { redirect: 'manual' }); assert.equal(rd.status, 301); assert.equal(rd.headers.get('location'), '/' + g);
  }
  assert.equal((await get('/index.html', { redirect: 'manual' })).status, 301);
  for (const f of ['/robots.txt', '/sitemap.xml', '/llms.txt', '/favicon.svg', '/guide.css']) assert.equal((await get(f)).status, 200, f);
  assert.match(await (await get('/robots.txt')).text(), /Sitemap: https:\/\/shutternz.com\/sitemap.xml/);
  { const sm = await (await get('/sitemap.xml')).text();
    for (const u of sm.match(/<loc>[^<]+<\/loc>/g)) { const path = u.slice(5, -6).replace('https://shutternz.com', '') || '/'; assert.equal((await get(path)).status, 200, path); } }
  { const r = await get('/no-such-page'); assert.equal(r.status, 404); assert.match(await r.text(), /noindex/); }
  assert.equal((await get('/tools/build-guides.py')).status, 404);
  // payments off without a key
  assert.deepEqual(await (await get('/api/config')).json(), { payments: false });
  assert.equal((await post('/api/checkout', good)).status, 503);

  // pricing comes from the rules, not from the browser
  const { order } = buildOrder({ ...good, windows: [{ ...win(), exGst: 1, incGst: 1 }], totals: { total: 1 } });
  assert.equal(order.totals.goods_ex_gst, 1076.7);
  assert.equal(order.totals.freight_ex_gst, 50);
  assert.equal(order.totals.total, Math.round((1076.7 + 50) * 1.15 * 100) / 100);
  assert.match(buildOrder({ ...good, delivery: { address: 'x', region: 'Canterbury' } }).error, /do not deliver to Canterbury/);
  assert.equal(Math.round((order.totals.goods_inc_gst + order.totals.freight_inc_gst) * 100), Math.round(order.totals.total * 100));
  assert.match(buildOrder({ ...good, windows: [win({ widths: ['5000', '5000', '5000'] })] }).error, /cannot be ordered/);
  assert.match(buildOrder({ ...good, delivery: { address: 'x', region: 'Mars' } }).error, /region/);
  assert.match(buildOrder({ ...good, customer: { ...good.customer, email: 'nope' } }).error, /email/);
  assert.match(buildOrder({ ...good, windows: Array(31).fill(win()) }).error, /30 windows/);
    assert.equal(buildOrder({ ...good, install: true, delivery: { address: 'x', region: 'Auckland' } }).order.installation_requested, true);

  // pick-up: no address needed, no delivery charge, no installation, any region
  { const pu = buildOrder({ ...good, install: true, delivery: { method: 'pickup' } }).order;
    assert.equal(pu.delivery.method, 'pickup'); assert.match(pu.delivery.address, /Rosedale/); assert.equal(pu.totals.freight_ex_gst, 0);
    assert.equal(pu.installation_requested, false); assert.equal(pu.totals.total, Math.round(1076.7 * 1.15 * 100) / 100); }
  // T-post positions survive the trip through Stripe metadata
  { const { packWindow, unpackWindow } = await import('../server.js');
    const w = { ...good.windows[0], widths: ['2400', '2400', '2400'], diags: ['', ''], fit: 'inside', panels: 4, layout: 'L-DRTL-DR', posts: ['1150'] };
    assert.match(unpackWindow(packWindow(w)).options.vt_post, /^1148.5 mm/); }
  // a window survives the trip through Stripe metadata, and fits in 500 characters
  for (const w of [win(), win({ fit: 'outside', series: 'prime', colour: 'Golden Oak 61', heights: ['2300', '2300', '2301'], name: 'x'.repeat(40) })]) {
    const p = packWindow({ ...w, colour: w.colour }); assert.ok(p.length <= 500, `${p.length} chars`);
    const back = unpackWindow(p), line = toOrderLine(w);
    assert.equal(back.charged, undefined);
    assert.deepEqual({ ...back }, line);
  }
  // a changed rule after payment is flagged, not hidden
  { const p = JSON.parse(packWindow(win())); p.x[2] = 1; assert.equal(unpackWindow(JSON.stringify(p)).charged.ex_gst, 1); }
  assert.equal(unpackWindow('not json'), null);

  // full flow with a stand-in Stripe that keeps sessions like the real one
  const sessions = new Map(); let created;
  const fake = { checkout: { sessions: {
    create: async p => { created = p; const s = { id: 'cs_test_' + (sessions.size + 1), url: 'https://checkout.stripe.test/pay', created: 1765400000 + sessions.size,
      metadata: p.metadata, customer_email: p.customer_email, payment_status: 'unpaid', status: 'open', amount_total: p.line_items.reduce((t, l) => t + l.price_data.unit_amount * l.quantity, 0) };
      for (const [k, v] of Object.entries(p.metadata)) { assert.ok(k.length <= 40); assert.ok(String(v).length <= 500, k); }
      assert.ok(Object.keys(p.metadata).length <= 50); sessions.set(s.id, s); return s; },
    retrieve: async id => { if (!sessions.has(id)) throw new Error('No such session'); return sessions.get(id); },
    list: async () => ({ data: [...sessions.values()].reverse(), has_more: false }),
    update: async (id, p) => { const x = sessions.get(id); for (const [k, v] of Object.entries(p.metadata)) { assert.ok(String(v).length <= 500, k); if (v === '') delete x.metadata[k]; else x.metadata[k] = v; }
      assert.ok(Object.keys(x.metadata).length <= 50); return x; },
  } } };
  useStripe(fake);
  const r = await post('/api/checkout', { ...good, windows: [win(), win({ name: 'Bedroom' })] }); const j = await r.json();
  assert.equal(r.status, 200); assert.equal(j.url, 'https://checkout.stripe.test/pay');
  const sum = created.line_items.reduce((s, l) => s + l.price_data.unit_amount * l.quantity, 0);
  const two = buildOrder({ ...good, windows: [win(), win({ name: 'Bedroom' })] }).order;
  assert.equal(sum, Math.round(two.totals.total * 100));       // Stripe charges exactly the shown total
  assert.equal(created.line_items[1].price_data.unit_amount, 6693);   // 5.82 m² × $10 = $58.20, + GST
  assert.equal(created.metadata.order_id, j.id);
  // the biggest order still fits Stripe's metadata limits
  assert.equal((await post('/api/checkout', { ...good, windows: Array.from({ length: 30 }, (_, i) => win({ name: `Window number ${i + 1} ${'z'.repeat(20)}` })) })).status, 200);

  // not visible without the right session id
  assert.equal((await get(`/api/order?id=${j.id}`)).status, 404);
  assert.equal((await get(`/api/order?id=${j.id}&session_id=cs_wrong`)).status, 404);
  assert.equal((await get(`/api/order?id=SNZ-OTHER&session_id=cs_test_1`)).status, 404);
  assert.equal((await (await get(`/api/order?id=${j.id}&session_id=cs_test_1`)).json()).status, 'awaiting_payment');

  // paid in Stripe -> paid here
  Object.assign(sessions.get('cs_test_1'), { payment_status: 'paid', status: 'complete', payment_intent: 'pi_1', customer_details: { email: 'test@example.com' } });
  const paid = await (await get(`/api/order?id=${j.id}&session_id=cs_test_1`)).json();
  assert.equal(paid.status, 'paid'); assert.deepEqual(paid.windows.map(w => w.name), ['Lounge', 'Bedroom']);

  // sign-in by email code
  assert.equal((await post('/api/auth/start', { email: 'nope' })).status, 400);
  assert.deepEqual(await (await get('/api/me')).json(), { email: null });
  { const b = jar(); await post('/api/auth/start', { email: 'guess@example.com' }, b);
    const real = mails.at(-1).subject.match(/(\d{6})$/)[1], wrong = real === '000000' ? '111111' : '000000';
    for (let i = 0; i < 4; i++) assert.match((await (await post('/api/auth/verify', { code: wrong }, b)).json()).error, /not right/);
    assert.match((await (await post('/api/auth/verify', { code: wrong }, b)).json()).error, /Too many/);
    assert.equal((await post('/api/auth/verify', { code: real }, b)).status, 400);           // burned after 5 tries
    assert.equal((await post('/api/auth/start', { email: 'guess@example.com' }, b)).status, 429); // not again within 30 s
    const other = jar(); assert.equal((await post('/api/auth/verify', { code: real }, other)).status, 400); } // code is tied to the browser
  // a forged cookie is refused
  { const f = jar(); f.c.snz_session = Buffer.from(JSON.stringify({ email: 'boss@example.com', exp: Date.now() + 1e9 })).toString('base64url') + '.forged';
    assert.deepEqual(await (await get('/api/me', {}, f)).json(), { email: null }); }

  // admin: signed-out visitors are sent to sign in, customers are refused, admins get in
  const r1 = await get('/admin', { redirect: 'manual' }); assert.equal(r1.status, 303); assert.equal(r1.headers.get('location'), '/login.html?next=%2Fadmin');
  const cust = await signIn('test@example.com'); assert.equal(cust.me.admin, false);
  assert.equal((await get('/admin', { redirect: 'manual' }, cust.j)).status, 403);
  const boss = await signIn(' BOSS@example.com '); assert.deepEqual(boss.me, { email: 'boss@example.com', admin: true });
  const A = boss.j;
  const page = await (await get('/admin', {}, A)).text();
  assert.match(page, new RegExp(j.id)); assert.equal(page.match(/class="ad-row" href/g).length, 1); assert.match(page, /admin\.css/);
  { const up = await (await get('/admin?view=unpaid', {}, A)).text(); assert.equal(up.match(/class="ad-row" href/g).length, 1); assert.match(up, /Not paid/); }
  assert.equal((await get('/admin.css')).status, 200);
  const full = await (await get('/admin/orders/cs_test_1.json', {}, A)).json();
  assert.equal(full.payment.amount_paid, sum / 100); assert.equal(full.payment.amount_mismatch, undefined);
  assert.equal(full.windows[0].product, 'Shutters_PVC'); assert.equal(full.customer.phone, '000'); assert.equal(full.delivery.region, 'Auckland');
  // the $1 test payment is admin-only and shows as TEST
  assert.equal((await get('/admin/test-payment', { redirect: 'manual' })).status, 303);
  assert.equal((await get('/admin/test-payment', { redirect: 'manual' }, cust.j)).status, 403);
  const before = sessions.size, tp = await get('/admin/test-payment', { redirect: 'manual' }, A);
  assert.equal(tp.status, 303); assert.equal(tp.headers.get('location'), 'https://checkout.stripe.test/pay');
  assert.equal(created.line_items[0].price_data.unit_amount, 100); assert.equal(created.line_items[0].price_data.currency, 'nzd');
  const tid = created.metadata.order_id, tsid = [...sessions.keys()].pop();
  Object.assign(sessions.get(tsid), { payment_status: 'paid', status: 'complete' });
  const tpaid = await (await get(`/api/order?id=${tid}&session_id=${tsid}`)).json();
  assert.equal(tpaid.status, 'paid'); assert.equal(tpaid.test, true); assert.equal(tpaid.total, 1); assert.deepEqual(tpaid.windows, []);
  assert.match(await (await get('/admin', {}, A)).text(), /TEST/);

  // my orders: only the signed-in email's paid orders, never test payments
  assert.equal((await get('/api/my-orders')).status, 401);
  const mine = (await (await get('/api/my-orders', {}, cust.j)).json()).orders;
  assert.deepEqual(mine.map(o => o.id), [j.id]); assert.equal(mine[0].windows[0].name, 'Lounge');
  assert.deepEqual((await (await get('/api/my-orders', {}, A)).json()).orders, []);
  // signed in, the order always goes to the account's email
  await post('/api/checkout', { ...good, customer: { ...good.customer, email: 'someone@else.com' } }, cust.j);
  assert.equal(created.customer_email, 'test@example.com');
  // progress: starts at "Order received", admin moves it on, customer sees it and is emailed
  assert.equal(mine[0].progress.stage, 'paid');
  const form = (o, j) => fetch(`${base}/admin/orders/cs_test_1/progress`, { method: 'POST', redirect: 'manual',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', cookie: j.h() }, body: new URLSearchParams(o) });
  assert.equal((await form({ stage: 'checking' }, cust.j)).status, 403);
  const n0 = mails.length;
  let pr = await form({ stage: 'checking', note: 'Please confirm the bedroom height.', notify: '1' }, A);
  assert.equal(pr.status, 303); assert.match(pr.headers.get('location'), /done=mailed/);
  assert.equal(mails.length, n0 + 1); assert.equal(mails.at(-1).to, 'test@example.com'); assert.match(mails.at(-1).subject, /Checking your measurements/);
  assert.match(mails.at(-1).text, /confirm the bedroom height/);
  pr = await form({ stage: 'shipped', carrier: 'Mainfreight', number: 'MF123|x', url: 'javascript:alert(1)' }, A);
  assert.match(pr.headers.get('location'), /done=saved/); assert.equal(mails.length, n0 + 1);   // not ticked: no email
  let prog = (await (await get('/api/my-orders', {}, cust.j)).json()).orders[0].progress;
  assert.equal(prog.stage, 'shipped'); assert.deepEqual(prog.log.map(e => e.stage), ['paid', 'checking', 'shipped']);
  assert.deepEqual(prog.tracking, { carrier: 'Mainfreight', number: 'MF123 x', url: '' });   // separators and unsafe links dropped
  assert.equal(prog.note, '');
  await form({ stage: 'shipped', number: 'MF123', url: 'https://track.example/MF123' }, A);   // same stage: no new history line
  prog = (await (await get('/api/my-orders', {}, cust.j)).json()).orders[0].progress;
  assert.equal(prog.log.length, 3); assert.equal(prog.tracking.url, 'https://track.example/MF123');
  assert.equal((await (await get(`/api/order?id=${j.id}&session_id=cs_test_1`)).json()).progress.stage, 'shipped');
  const detail = await (await get('/admin/orders/cs_test_1', {}, A)).text();
  assert.match(detail, /Shipped/); assert.match(detail, /customer sees “On its way”/); assert.match(detail, /Lounge/);
  assert.match(await (await get('/admin?view=all', {}, A)).text(), /pill--shipped">Shipped/);
  // the timeline the customer sees
  const { timelineHtml } = await import('../stages.js');
  const tl = timelineHtml(prog, x => String(x));
  assert.match(tl, /track__step--done"><b>Order received/); assert.match(tl, /track__step--now"><b>On its way/); assert.match(tl, /track__step--todo"><b>Delivered/);
  assert.match(timelineHtml({ ...prog, stage: 'on_hold' }, String), /Waiting for you/);
  // enquiries from regions we do not deliver to yet go to the admins, reply-to the customer
  assert.equal((await post('/api/enquiry', { name: '', email: 'x' })).status, 400);
  const nq = mails.length;
  assert.equal((await post('/api/enquiry', { name: 'Kiri', email: 'Kiri@Example.com', region: 'Otago', message: 'Dunedin, 3 windows', windows: [win()] })).status, 200);
  assert.equal(mails.length, nq + 1); const q = mails.at(-1);
  assert.deepEqual(q.to, ['boss@example.com', 'second@example.com']); assert.equal(q.replyTo, 'kiri@example.com');
  assert.match(q.subject, /Kiri · Otago/); assert.match(q.text, /Dunedin, 3 windows/); assert.match(q.text, /Lounge: 1617 × 1797 mm/);
  assert.equal((await post('/api/enquiry', { name: 'Kiri', email: 'kiri@example.com' })).status, 429);   // no repeats within a minute
  // a pick-up order through Stripe: one line, labelled as pick-up for the customer and the admin
  { const r = await post('/api/checkout', { ...good, delivery: { method: 'pickup' } }); assert.equal(r.status, 200);
    assert.equal(created.line_items.length, 1); assert.equal(created.metadata.method, 'pickup');
    const sid = [...sessions.keys()].pop(); Object.assign(sessions.get(sid), { payment_status: 'paid', status: 'complete' });
    const o = await (await get(`/api/order?id=${created.metadata.order_id}&session_id=${sid}`)).json(); assert.equal(o.pickup, true);
    const n = mails.length;
    await fetch(`${base}/admin/orders/${sid}/progress`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded', cookie: A.h() }, body: new URLSearchParams({ stage: 'shipped', notify: '1' }) });
    assert.match(mails.at(-1).subject, /Ready to pick up/); assert.equal(mails.length, n + 1);
    const page = await (await get(`/admin/orders/${sid}`, {}, A)).text(); assert.match(page, /Ready for pick-up/); assert.match(page, /Pick-up/);
    const { timelineHtml } = await import('../stages.js');
    assert.match(timelineHtml({ stage: 'shipped', log: [{ stage: 'paid', at: new Date().toISOString() }], note: '', tracking: null }, String, true), /Ready to pick up/); }
  // order emails tell the customer where to write
  assert.match(mails.find(m => /Ready to pick up/.test(m.subject)).text, /hello@shutternz\.com/);
  // sign out
  await post('/api/auth/logout', {}, cust.j); assert.deepEqual(await (await get('/api/me', {}, cust.j)).json(), { email: null });
  // private files stay private
  assert.equal((await get('/auth.js')).status, 404);
  console.log('server: all checks passed');
} finally { server.close(); }
